// The read → merge cycle, driven by a scheduled job every few minutes. Every
// record stays in this installation's Redis; nothing leaves Reddit.
//
// Reddit ends any request at ~90 s (without an error, often before `finally`
// runs), and reading a big megathread takes several minutes, so the work is a
// resumable state machine kept in Redis:
//
//   cycle      every CYCLE_INTERVAL_MS, each thread is read again from scratch;
//   read       getComments() over the thread's top-level comments. The first
//              pass saves the full list of top-level ids (handed out by the
//              patched Devvit client via `onMore`); later passes and interrupted
//              runs resume from the ids not resolved yet (Listing.setMore);
//   lookup     after READ_PASSES passes, ids Reddit still hasn't returned are
//              fetched one by one (nearly all turn out deleted);
//   finishing  the thread's records replace the previous cycle's (idempotent,
//              so a run killed half-way through just finishes it next time);
//   done       once every thread is done, the read is complete: the dashboard
//              post (stats.ts) merges the records per author and shows them.
//
// Every step saves as it goes, so a killed run loses at most one batch.

import {context, reddit, redis, settings} from '@devvit/web/server'
import type {T1, T3} from '@devvit/web/shared'
import {
  CYCLE_INTERVAL_MS,
  DEFAULT_THREADS,
  GONE_RECHECK_DAYS,
  LOOKUP_CONCURRENCY,
  READ_PASSES,
  REDIS_TTL_SECONDS,
  RETIRED_THREADS,
  RUN_BUDGET_MS,
} from './config.ts'
import {
  type AppRecord,
  bareId,
  bodyHash,
  buildRecord,
  type CommentLike,
  isGone,
  type Known,
  lastSeenFor,
  mergeByAuthor,
  type PostRecord,
} from './records.ts'

// ── Redis layout ──────────────────────────────────────────────────────────────
export const K = {
  lock: 'lock',
  /** JSON Thread[]: the megathreads moderators chose; unset = DEFAULT_THREADS */
  threads: 'threads',
  /** hash: post id → title, for the mod menu and the post's Info page */
  titles: 'thread-titles',
  /** JSON Info: the moderators' announcement and links (mod-tools.ts) */
  info: 'info',
  /** hash: startedAt, readAt (all threads done), records, force, note */
  cycle: 'cycle',
  /** "<ISO time> <message>" of the last failed run; cleared by a successful one */
  lastError: 'last-error',
  /** when the last complete read finished (survives the next cycle's start) */
  lastReadAt: 'last-read-at',
  /** hash: phase (read | lookup | finishing | done), passes, queued, count */
  thread: (t: T3) => `thread:${t}`,
  /** zset: every top-level id in the thread this cycle */
  ids: (t: T3) => `thread:${t}:ids`,
  /** zset: ids resolved this cycle (read, looked up, or skipped) */
  seen: (t: T3) => `thread:${t}:seen`,
  /** hash: bare id → PostRecord JSON, built this cycle / last complete cycle */
  next: (t: T3) => `thread:${t}:next`,
  posts: (t: T3) => `thread:${t}:posts`,
  /** hash: bare id → "md5|lastSeenISO" for every comment read, this cycle / last */
  knownNext: (t: T3) => `thread:${t}:known-next`,
  known: (t: T3) => `thread:${t}:known`,
  /** zset: bare id → when it was confirmed deleted / not found (see GONE_RECHECK_DAYS) */
  gone: (t: T3) => `thread:${t}:gone`,
}

const DAY_MS = 86_400_000

const LOCK_TTL_MS = 100_000 // > the ~90 s request limit, so a killed run can't block for long
const BATCH = 100
/** A thread whose read finds fewer than this share of last cycle's records keeps last cycle's. */
const THREAD_KEEP_RATIO = 0.5
/** The dashboard post's cached numbers (stats.ts); cleared when a read finishes. */
export const STATS_CACHE_KEY = 'stats-cache'

const packKnown = (k: Known): string => `${k.body_hash}|${k.last_seen_utc}`
function unpackKnown(s: string | undefined): Known | undefined {
  if (!s) return undefined
  const [body_hash = '', last_seen_utc = ''] = s.split('|')
  return {body_hash, last_seen_utc}
}

async function allMembers(key: string): Promise<string[]> {
  return (await redis.zRange(key, 0, -1, {by: 'rank'})).map(m => m.member)
}

async function allHash(key: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  let cursor = 0
  do {
    const page = await redis.hScan(key, cursor, undefined, 500)
    for (const {field, value} of page.fieldValues) out[field] = value
    cursor = page.cursor
  } while (cursor !== 0)
  return out
}

const errText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err)

// ── Lock and single writer ────────────────────────────────────────────────────

/** Run `fn` holding the lock, or return `busy` if another run holds it. */
async function withLock(fn: () => Promise<string>): Promise<string> {
  const token = `${Date.now()}:${Math.random()}`
  await redis.set(K.lock, token, {
    nx: true,
    expiration: new Date(Date.now() + LOCK_TTL_MS),
  })
  if ((await redis.get(K.lock)) !== token)
    return 'Another run is in progress; try again in a minute.'
  try {
    return await fn()
  } finally {
    if ((await redis.get(K.lock)) === token) await redis.del(K.lock)
  }
}

/**
 * Which installations read the megathreads. Each installation has its own
 * Redis and scheduler, so every one that reads does the whole daily read for
 * itself, and its dashboard post shows its own numbers. The optional
 * `limitReadingTo` setting (one subreddit name or a comma-separated list)
 * limits reading to those, in case the app is ever installed so widely that
 * repeating the read everywhere would be wasteful. Unset, empty, `*` or `all`
 * means every installation reads (the CLI can't store an empty value, so `*`
 * is how to lift a limit). An empty list here means "no limit".
 */
export async function homeSubreddits(): Promise<string[]> {
  const raw = (await settings.get<string>('limitReadingTo')) ?? ''
  const names = raw
    .split(/[\s,]+/)
    .map(name => name.replace(/^\/?r\//i, '').toLowerCase())
    .filter(Boolean)
  return names.some(n => n === '*' || n === 'all') ? [] : names
}

/** The first listed home subreddit, where other installations point people. */
export async function homeSubreddit(): Promise<string | undefined> {
  return (await homeSubreddits())[0]
}

/** Why this installation doesn't read, or undefined if it does. */
export async function notHome(): Promise<string | undefined> {
  const homes = await homeSubreddits()
  if (!homes.length || homes.includes(context.subredditName.toLowerCase()))
    return undefined
  return `This installation (r/${context.subredditName}) isn't listed in the limitReadingTo setting (${homes.map(h => `r/${h}`).join(', ')}); it doesn't read.`
}

// ── Which threads ─────────────────────────────────────────────────────────────

export type Thread = {postId: T3; subreddit: string}

/** The megathreads this installation reads, in the order moderators added them. */
export async function threads(): Promise<Thread[]> {
  const json = await redis.get(K.threads)
  return json ? (JSON.parse(json) as Thread[]) : [...DEFAULT_THREADS]
}

export const threadUrl = (t: Thread): string =>
  `https://www.reddit.com/r/${t.subreddit}/comments/${t.postId.slice(3)}/`

/** The thread's title, fetched once and kept (a fallback if Reddit can't say). */
export async function threadTitle(t: Thread): Promise<string> {
  const kept = await redis.hGet(K.titles, t.postId)
  if (kept) return kept
  try {
    const {title} = await reddit.getPostById(t.postId)
    await redis.hSet(K.titles, {[t.postId]: title})
    return title
  } catch {
    return `r/${t.subreddit} megathread`
  }
}

/** Everything kept for a thread: records, edit fingerprints, deleted ids, read progress. */
async function dropThread(t: T3): Promise<void> {
  await redis.del(
    K.thread(t),
    K.ids(t),
    K.seen(t),
    K.next(t),
    K.posts(t),
    K.knownNext(t),
    K.known(t),
    K.gone(t),
  )
  await redis.hDel(K.titles, [t])
}

/**
 * Replace the list of megathreads (mod tools). What the app kept from a removed
 * thread is deleted at once and the post's numbers drop it; an added thread is
 * read by the next scheduled runs, without waiting for the next daily read.
 */
export function setThreads(next: Thread[]): Promise<string> {
  return withLock(async () => {
    const off = await notHome()
    if (off) return off
    const before = await threads()
    const has = (list: Thread[], t: Thread): boolean =>
      list.some(x => x.postId === t.postId)
    const removed = before.filter(t => !has(next, t))
    const added = next.filter(t => !has(before, t))
    await redis.set(K.threads, JSON.stringify(next))
    for (const t of removed) await dropThread(t.postId)
    // A finished read is reopened, so advance() reads just the new threads.
    if (added.length) await redis.hDel(K.cycle, ['readAt'])
    if (removed.length) await redis.del(STATS_CACHE_KEY)
    return [
      `Saved: the app reads ${next.length} megathread${next.length === 1 ? '' : 's'}.`,
      added.length
        ? 'New ones are read over the next few scheduled runs (every 5 minutes).'
        : '',
      removed.length
        ? 'Everything kept from removed ones is deleted, and the post no longer counts them.'
        : '',
    ]
      .filter(Boolean)
      .join(' ')
  })
}

// ── Reading one thread ────────────────────────────────────────────────────────

/** Buffers one thread's results and writes them to Redis in batches. */
class ThreadWriter {
  #records: Record<string, string> = {}
  #known: Record<string, string> = {}
  #seen: {member: string; score: number}[] = []
  #ids: {member: string; score: number}[] = []
  #gone: {member: string; score: number}[] = []
  read = 0
  readonly thread: T3
  readonly subreddit: string
  /** bare id → packed Known (last cycle's fingerprints) */
  readonly prior: Record<string, string>
  readonly now: Date
  readonly excluded: ReadonlySet<string>

  constructor(
    thread: T3,
    subreddit: string,
    prior: Record<string, string>,
    now: Date,
    excluded: ReadonlySet<string>,
  ) {
    this.thread = thread
    this.subreddit = subreddit
    this.prior = prior
    this.now = now
    this.excluded = excluded
  }

  /**
   * Record one top-level comment. `c` null means there's no comment to read:
   * `notFound` when Reddit says it doesn't exist, otherwise a lookup failed and
   * `keep` carries last cycle's record, if any.
   */
  async add(
    id: string,
    c: CommentLike | null,
    keep?: string,
    notFound = false,
  ): Promise<void> {
    const bare = bareId(id)
    this.read++
    this.#seen.push({member: bare, score: Date.now()})
    this.#ids.push({member: bare, score: -1})
    if (this.excluded.has(bare)) {
      // Its author asked to be left out: resolved, but nothing kept.
    } else if ((c && isGone(c)) || notFound) {
      // Deleted, removed or not found: nothing kept but the id, so later reads
      // can skip it (see GONE_RECHECK_DAYS).
      this.#gone.push({member: bare, score: Date.now()})
    } else if (c) {
      const known = unpackKnown(this.prior[bare])
      const hash = bodyHash(c.body)
      const lastSeen = lastSeenFor(c, hash, known, this.now)
      // Remember every comment's text fingerprint, not just timeline ones: a
      // comment edited later to add its timeline needs to know when it changed.
      this.#known[bare] = packKnown({
        body_hash: hash,
        last_seen_utc: lastSeen.toISOString(),
      })
      try {
        const rec = buildRecord(c, this.subreddit, known, this.now)
        if (rec) this.#records[bare] = JSON.stringify(rec)
      } catch (err) {
        // One odd comment mustn't stop the read at the same place every run.
        console.error(`[sync] parsing t1_${bare} failed: ${errText(err)}`)
      }
    } else if (keep) {
      this.#records[bare] = keep
      const rec = JSON.parse(keep) as PostRecord
      this.#known[bare] = packKnown(rec)
    }
    if (this.#seen.length >= BATCH) await this.flush()
  }

  /** Records before `seen`, so a kill between the two only re-reads a batch. */
  async flush(): Promise<void> {
    const t = this.thread
    if (Object.keys(this.#records).length) {
      await redis.hSet(K.next(t), this.#records)
      await redis.expire(K.next(t), REDIS_TTL_SECONDS)
    }
    if (Object.keys(this.#known).length) {
      await redis.hSet(K.knownNext(t), this.#known)
      await redis.expire(K.knownNext(t), REDIS_TTL_SECONDS)
    }
    // ids also gets the first page's ids, which aren't in the "load more" queue.
    // (Re-scoring ids already read doesn't matter: only unread ids are queued.)
    if (this.#ids.length) await redis.zAdd(K.ids(t), ...this.#ids)
    if (this.#gone.length) {
      await redis.zAdd(K.gone(t), ...this.#gone)
      await redis.expire(K.gone(t), (GONE_RECHECK_DAYS + 14) * 86_400)
    }
    if (this.#seen.length) await redis.zAdd(K.seen(t), ...this.#seen)
    this.#gone = []
    this.#records = {}
    this.#known = {}
    this.#ids = []
    this.#seen = []
  }
}

/** Work on one thread until it's done or the deadline passes. Returns true when done. */
async function stepThread(
  t: T3,
  subreddit: string,
  deadline: number,
  now: Date,
): Promise<boolean> {
  let state = await redis.hGetAll(K.thread(t))
  if (state.phase === 'done') return true
  if (state.phase === 'finishing') {
    await finishThread(t, subreddit)
    return true
  }
  // Last cycle's fingerprints: when each comment's current text was first seen.
  const prior = await allHash(K.known(t))
  const w = new ThreadWriter(t, subreddit, prior, now, await excludedIds())
  try {
    while (Date.now() < deadline) {
      if ((state.phase ?? 'read') === 'read') {
        if (!(await readPass(t, w, deadline, state.queued === '1')))
          return false
        await w.flush()
        const passes = Number(state.passes ?? 0) + 1
        const left = (await remaining(t)).length
        console.log(
          `[sync] r/${subreddit} ${t}: pass ${passes} done, ${left} ids left`,
        )
        if (left) {
          await redis.hSet(K.thread(t), {
            passes: String(passes),
            phase: passes >= READ_PASSES ? 'lookup' : 'read',
          })
          state = await redis.hGetAll(K.thread(t))
          continue
        }
      } else if (!(await lookupLeftovers(t, w, deadline))) {
        return false
      }
      await w.flush()
      console.log(
        `[sync] r/${subreddit} ${t}: read complete (${w.read} comments this run)`,
      )
      await finishThread(t, subreddit)
      return true
    }
    return false
  } finally {
    await w.flush()
  }
}

/** Comments left out on request (the `excludedComments` setting: ids or links). */
async function excludedIds(): Promise<Set<string>> {
  const setting = (await settings.get<string>('excludedComments')) ?? ''
  const ids = setting
    .split(/[\s,]+/)
    .map(s => s.replace(/\/+$/, '').split('/').at(-1) ?? '')
    .map(bareId)
  return new Set(ids.filter(Boolean))
}

async function remaining(t: T3): Promise<string[]> {
  const seen = new Set(await allMembers(K.seen(t)))
  return (await allMembers(K.ids(t))).filter(id => !seen.has(id))
}

/**
 * One read pass, or the rest of one. The first pass reads the thread from the
 * top and saves its full id queue; once saved, later runs resume from the ids
 * not resolved yet. Returns true if it reached the end of the listing.
 */
async function readPass(
  t: T3,
  w: ThreadWriter,
  deadline: number,
  queued: boolean,
): Promise<boolean> {
  let queue: string[] | undefined
  const saveQueue = async (): Promise<void> => {
    if (!queue || queued) return
    await redis.zAdd(
      K.ids(t),
      ...queue.map((member, i) => ({member, score: i})),
    )
    await skipKnownGone(t, queue)
    await redis.hSet(K.thread(t), {queued: '1'})
    queued = true
  }
  const listing = reddit.getComments({
    postId: t,
    depth: 1,
    limit: 100_000,
    pageSize: 100,
    // Both options are read by the patched Devvit client (patches/): `onMore`
    // gets the live "load more" queue (bare ids); past `deadline` it stops
    // fetching and leaves the queue for the next run.
    onMore: (more: {children: string[]}) => {
      queue ??= [...more.children]
    },
    deadline,
  } as Parameters<typeof reddit.getComments>[0])
  if (queued) {
    const left = await remaining(t)
    if (!left.length) return true
    listing.setMore({parentId: t, children: left as T1[], depth: 0})
    listing.preventInitialFetch()
  }
  for await (const c of listing) {
    if (!c.parentId.startsWith('t3_')) continue
    await w.add(c.id, c)
    await saveQueue()
    if (Date.now() > deadline) return !listing.hasMore
  }
  await saveQueue()
  return !listing.hasMore
}

/**
 * Mark the queue's recently confirmed-deleted comments as resolved, so this
 * read neither requests them again nor looks them up one by one. Entries older
 * than GONE_RECHECK_DAYS are dropped first, so those get checked again.
 */
async function skipKnownGone(t: T3, queue: string[]): Promise<void> {
  await redis.zRemRangeByScore(
    K.gone(t),
    0,
    Date.now() - GONE_RECHECK_DAYS * DAY_MS,
  )
  const gone = new Set(await allMembers(K.gone(t)))
  const skip = queue.filter(id => gone.has(id))
  for (let i = 0; i < skip.length; i += 500)
    await redis.zAdd(
      K.seen(t),
      ...skip.slice(i, i + 500).map(member => ({member, score: 0})),
    )
  if (skip.length)
    console.log(
      `[sync] ${t}: skipping ${skip.length} comments already known to be deleted`,
    )
}

/**
 * Look up the ids "load more" never returned, LOOKUP_CONCURRENCY at a time
 * (nearly all turn out deleted). Returns true when none are left. A sign of
 * rate limiting ends the run without resolving those ids, so the next run
 * retries them instead of treating them as checked.
 */
async function lookupLeftovers(
  t: T3,
  w: ThreadWriter,
  deadline: number,
): Promise<boolean> {
  const previous = await allHash(K.posts(t))
  const left = await remaining(t)
  for (let i = 0; i < left.length; i += LOOKUP_CONCURRENCY) {
    if (Date.now() > deadline) return false
    const chunk = left.slice(i, i + LOOKUP_CONCURRENCY)
    const results = await Promise.allSettled(
      chunk.map(id => reddit.getCommentById(`t1_${id}` as T1)),
    )
    for (const [j, res] of results.entries()) {
      const id = chunk[j] as string
      if (res.status === 'fulfilled') {
        await w.add(id, res.value)
        continue
      }
      const msg = errText(res.reason)
      if (/not found/i.test(msg)) {
        // Devvit throws "not found" when Reddit has no such comment any more.
        await w.add(id, null, undefined, true)
      } else if (/\b429\b|RESOURCE_EXHAUSTED|rate.?limit/i.test(msg)) {
        console.warn(`[sync] lookups rate-limited; continuing next run: ${msg}`)
        return false
      } else {
        console.warn(
          `[sync] lookup t1_${id} failed, keeping last cycle's record: ${msg}`,
        )
        await w.add(id, null, previous[id])
      }
    }
  }
  return true
}

/**
 * This cycle's records replace the last cycle's, so comments no longer seen
 * drop out. Safe to re-run after a kill at any point: the decision and the
 * record count are saved first, and each step checks before acting.
 */
async function finishThread(t: T3, subreddit: string): Promise<void> {
  const state = await redis.hGetAll(K.thread(t))
  if (state.phase !== 'finishing') {
    const count = await redis.hLen(K.next(t))
    const before = await redis.hLen(K.posts(t))
    const force = (await redis.hGet(K.cycle, 'force')) === '1'
    if (!force && before >= 50 && count < before * THREAD_KEEP_RATIO) {
      // Far fewer records than last time: more likely a broken read than mass
      // deletion. Keep last cycle's and flag it.
      const note = `r/${subreddit} ${t}: read ${count} records vs ${before}, kept the previous ones`
      console.error(
        `[sync] ${note}. If the drop is real, use "Accept big drop".`,
      )
      await redis.hSet(K.cycle, {note})
      await redis.del(K.next(t), K.knownNext(t), K.ids(t), K.seen(t))
      await redis.hSet(K.thread(t), {phase: 'done'})
      return
    }
    await redis.hSet(K.thread(t), {phase: 'finishing', count: String(count)})
  }
  const count = Number((await redis.hGet(K.thread(t), 'count')) ?? 0)
  if (await redis.exists(K.next(t))) await redis.rename(K.next(t), K.posts(t))
  else if (count === 0) await redis.del(K.posts(t)) // nothing left in the thread
  // (next missing with count > 0: renamed before a kill; nothing to do)
  if (await redis.exists(K.knownNext(t)))
    await redis.rename(K.knownNext(t), K.known(t))
  // If the sync ever stops, these copies don't outlive the deletion promise.
  for (const key of [K.posts(t), K.known(t)])
    if (await redis.exists(key)) await redis.expire(key, REDIS_TTL_SECONDS)
  await redis.del(K.ids(t), K.seen(t))
  await redis.hSet(K.thread(t), {phase: 'done'})
}

// ── The cycle ─────────────────────────────────────────────────────────────────

async function startCycle(now: Date, force = false): Promise<void> {
  const list = await threads()
  // Threads no longer read (unless a moderator added one back): drop
  // everything kept for them.
  for (const t of RETIRED_THREADS)
    if (!list.some(x => x.postId === t)) await dropThread(t)
  for (const {postId} of list) {
    await redis.del(
      K.thread(postId),
      K.ids(postId),
      K.seen(postId),
      K.next(postId),
      K.knownNext(postId),
    )
    await redis.hSet(K.thread(postId), {phase: 'read', passes: '0'})
  }
  await redis.del(K.cycle)
  await redis.hSet(K.cycle, {
    startedAt: now.toISOString(),
    ...(force ? {force: '1'} : {}),
  })
  console.log(
    `[sync] cycle started ${now.toISOString()}${force ? ' (shrink check off)' : ''}`,
  )
}

/** When the last complete read finished, if there has been one. */
export async function lastReadAt(): Promise<string | undefined> {
  return redis.get(K.lastReadAt)
}

/** All threads' records, merged per author. */
export async function mergedRecords(): Promise<AppRecord[]> {
  const posts: PostRecord[] = []
  for (const {postId} of await threads())
    for (const json of Object.values(await allHash(K.posts(postId))))
      posts.push(JSON.parse(json))
  return mergeByAuthor(posts)
}

/**
 * A thread whose read came back far smaller than last time keeps last time's
 * records. When the drop is real (mass deletion), this re-reads every thread
 * with that check off.
 */
export function acceptDrop(): Promise<string> {
  return withLock(async () => {
    const off = await notHome()
    if (off) return off
    await startCycle(new Date(), true)
    return 'Started a new read of every thread with the shrink check off.'
  })
}

export function restartCycle(): Promise<string> {
  return withLock(async () => {
    const off = await notHome()
    if (off) return off
    await startCycle(new Date())
    return 'Started a new read of every thread.'
  })
}

/** One scheduled run: advance the cycle as far as the time budget allows. */
export function tick(): Promise<string> {
  return withLock(async () => {
    const off = await notHome()
    if (off) return off
    try {
      const result = await advance()
      await redis.del(K.lastError)
      return result
    } catch (err) {
      // Keep it for the status menu item, then fail the run as usual.
      await redis.set(
        K.lastError,
        `${new Date().toISOString()} ${errText(err).slice(0, 300)}`,
      )
      throw err
    }
  })
}

async function advance(): Promise<string> {
  const now = new Date()
  const deadline = now.getTime() + RUN_BUDGET_MS
  let cycle = await redis.hGetAll(K.cycle)
  const due =
    !cycle.startedAt ||
    (cycle.readAt &&
      now.getTime() - Date.parse(cycle.startedAt) >= CYCLE_INTERVAL_MS)
  if (due) {
    await startCycle(now)
    cycle = await redis.hGetAll(K.cycle)
  }
  if (cycle.readAt) return status() // nothing to do until the next read is due
  for (const {postId, subreddit} of await threads())
    if (!(await stepThread(postId, subreddit, deadline, now))) return status()
  const readAt = new Date().toISOString()
  const records = (await mergedRecords()).length
  await redis.hSet(K.cycle, {readAt, records: String(records)})
  await redis.set(K.lastReadAt, readAt)
  await redis.del(STATS_CACHE_KEY) // the post shows the new numbers right away
  console.log(`[sync] read complete: ${records} applications`)
  return status()
}

export async function status(): Promise<string> {
  const off = await notHome()
  if (off) return off
  const cycle = await redis.hGetAll(K.cycle)
  const parts: string[] = []
  for (const {postId, subreddit} of await threads()) {
    const s = await redis.hGetAll(K.thread(postId))
    const left =
      s.phase === 'done'
        ? 0
        : (await redis.zCard(K.ids(postId))) -
          (await redis.zCard(K.seen(postId)))
    parts.push(
      `r/${subreddit} ${postId.slice(3)}: ${s.phase ?? 'not started'}${s.phase === 'done' ? '' : ` (pass ${s.passes ?? 0}, ${Math.max(left, 0)} left)`}`,
    )
  }
  const read = cycle.startedAt
    ? `Read started ${cycle.startedAt}${cycle.readAt ? `, finished ${cycle.readAt} (${cycle.records ?? 0} applications)` : ', in progress'}`
    : 'No read started yet'
  const lastDone = await redis.get(K.lastReadAt)
  const previous =
    !cycle.readAt && lastDone
      ? `; the post shows the read finished ${lastDone}`
      : ''
  const last = await redis.get(K.lastError)
  const error = last ? ` LAST RUN FAILED ${last}.` : ''
  return `${read}${previous}${cycle.note ? `; ${cycle.note}` : ''}.${error} ${parts.join(' · ')}`
}
