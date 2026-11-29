// The read → merge → push cycle, driven by a scheduled job every few minutes.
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
//   done
//   push       once every thread is done, posts are merged per author and the
//              result replaces the Supabase table.
//
// Every step saves as it goes, so a killed run loses at most one batch.

import {context, reddit, redis, settings} from '@devvit/web/server'
import type {T1, T3} from '@devvit/web/shared'
import {
  CYCLE_INTERVAL_MS,
  READ_PASSES,
  REDIS_TTL_SECONDS,
  RUN_BUDGET_MS,
  THREADS,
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
import {countRows, fetchSeed, pushRecords} from './supabase.ts'

// ── Redis layout ──────────────────────────────────────────────────────────────
const K = {
  lock: 'lock',
  /** hash: startedAt, readAt (all threads done), pushedAt, pushed, force, note */
  cycle: 'cycle',
  /** row count of the last successful push (the shrink check's baseline) */
  pushed: 'pushed',
  /** "<ISO time> <message>" of the last failed run; cleared by a successful one */
  lastError: 'last-error',
  /** when the last complete read finished (survives the next cycle's start) */
  lastReadAt: 'last-read-at',
  /** hash: bare id → "md5|lastSeenISO|seed", the scraper-era edit times (see fetchSeed) */
  seed: 'seed',
  seeded: 'seeded',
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
}

const LOCK_TTL_MS = 100_000 // > the ~90 s request limit, so a killed run can't block for long
const BATCH = 100
/** A thread whose read finds fewer than this share of last cycle's records keeps last cycle's. */
const THREAD_KEEP_RATIO = 0.5
/** A push that would shrink the table below this share of the last one is held. */
const TABLE_KEEP_RATIO = 0.7

const packKnown = (k: Known): string =>
  `${k.body_hash}|${k.last_seen_utc}${k.seed ? '|seed' : ''}`
function unpackKnown(s: string | undefined): Known | undefined {
  if (!s) return undefined
  const [body_hash = '', last_seen_utc = '', source] = s.split('|')
  return {body_hash, last_seen_utc, seed: source === 'seed'}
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
 * Only one installation may write to the database: each installation has its
 * own Redis and scheduler, and a push replaces the whole table. The
 * `homeSubreddit` setting names the one that does.
 */
export async function notHome(): Promise<string | undefined> {
  const home = (await settings.get<string>('homeSubreddit'))
    ?.replace(/^r\//i, '')
    .toLowerCase()
  if (!home)
    return 'The homeSubreddit setting is not set; nothing runs until it is.'
  if (context.subredditName.toLowerCase() !== home)
    return `This installation (r/${context.subredditName}) isn't the home subreddit (r/${home}); it does nothing.`
  return undefined
}

// ── Reading one thread ────────────────────────────────────────────────────────

/** Buffers one thread's results and writes them to Redis in batches. */
class ThreadWriter {
  #records: Record<string, string> = {}
  #known: Record<string, string> = {}
  #seen: {member: string; score: number}[] = []
  #ids: {member: string; score: number}[] = []
  read = 0
  /** Edited comments whose text did / didn't match the scraper-era seed. */
  seedMatched = 0
  seedChanged = 0
  readonly thread: T3
  readonly subreddit: string
  /** bare id → packed Known (last cycle + seed) */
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
   * Record one top-level comment. `c` null means it's gone (deleted, or Reddit
   * says not found); `keep` carries last cycle's record when a lookup failed
   * for another reason.
   */
  async add(id: string, c: CommentLike | null, keep?: string): Promise<void> {
    const bare = bareId(id)
    this.read++
    this.#seen.push({member: bare, score: Date.now()})
    this.#ids.push({member: bare, score: -1})
    if (this.excluded.has(bare)) {
      // Its author asked to be left out: resolved, but nothing kept.
    } else if (c && !isGone(c)) {
      const known = unpackKnown(this.prior[bare])
      const hash = bodyHash(c.body)
      const lastSeen = lastSeenFor(c, hash, known, this.now)
      // Remember every comment's text fingerprint, not just timeline ones: a
      // comment edited later to add its timeline needs to know when it changed.
      this.#known[bare] = packKnown({
        body_hash: hash,
        last_seen_utc: lastSeen.toISOString(),
      })
      if (known?.seed && c.edited) {
        if (lastSeen.getTime() === Date.parse(known.last_seen_utc))
          this.seedMatched++
        else this.seedChanged++
      }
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
    if (this.#seen.length) await redis.zAdd(K.seen(t), ...this.#seen)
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
  // Last cycle's fingerprints, falling back to the scraper-era seed.
  const prior = {...(await allHash(K.seed)), ...(await allHash(K.known(t)))}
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
        `[sync] r/${subreddit} ${t}: read complete (${w.read} this run; seed ${w.seedMatched} matched, ${w.seedChanged} changed since)`,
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

/** Fetch ids "load more" never returned, one at a time. Returns true when none are left. */
async function lookupLeftovers(
  t: T3,
  w: ThreadWriter,
  deadline: number,
): Promise<boolean> {
  const previous = await allHash(K.posts(t))
  for (const id of await remaining(t)) {
    if (Date.now() > deadline) return false
    try {
      await w.add(id, await reddit.getCommentById(`t1_${id}` as T1))
    } catch (err) {
      const msg = errText(err)
      // Devvit throws "not found" when Reddit has no such comment any more.
      if (/not found/i.test(msg)) {
        await w.add(id, null)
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
        `[sync] ${note}. If the drop is real, use "Accept big drop" and "Restart read".`,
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

async function startCycle(now: Date): Promise<void> {
  for (const {postId} of THREADS) {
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
  await redis.hSet(K.cycle, {startedAt: now.toISOString()})
  console.log(`[sync] cycle started ${now.toISOString()}`)
}

/**
 * Load the scraper-era edit times once (see supabase.ts fetchSeed). Returns
 * false if the table isn't there yet, so nothing is read before it is.
 */
async function ensureSeed(): Promise<boolean> {
  if ((await redis.get(K.seeded)) !== undefined) return true
  const seed = await fetchSeed()
  if (!seed) return false
  const entries = [...seed.entries()]
  for (let i = 0; i < entries.length; i += 500)
    await redis.hSet(
      K.seed,
      Object.fromEntries(
        entries
          .slice(i, i + 500)
          .map(([id, k]) => [id, packKnown({...k, seed: true})]),
      ),
    )
  await redis.set(K.seeded, String(entries.length))
  console.log(`[sync] loaded ${entries.length} scraper-era edit times`)
  return true
}

/**
 * After a full cycle every comment's fingerprint lives in its thread's `known`
 * hash, so the seed is no longer needed: drop it (and say so in the status, so
 * the Supabase table can be dropped too).
 */
async function dropSeedAfterFullCycle(): Promise<void> {
  if (await redis.exists(K.seed)) {
    await redis.del(K.seed)
    console.log('[sync] scraper-era seed no longer needed; dropped from Redis')
  }
}

/** When the last complete read finished, if there has been one. */
export async function lastReadAt(): Promise<string | undefined> {
  return redis.get(K.lastReadAt)
}

/** All threads' records, merged per author. */
export async function mergedRecords(): Promise<AppRecord[]> {
  const posts: PostRecord[] = []
  for (const {postId} of THREADS)
    for (const json of Object.values(await allHash(K.posts(postId))))
      posts.push(JSON.parse(json))
  return mergeByAuthor(posts)
}

async function push(cycle: Record<string, string>): Promise<void> {
  const records = await mergedRecords()
  const force = cycle.force === '1'
  const last = Number((await redis.get(K.pushed)) ?? 0) || (await countRows())
  let held: string | undefined
  if (records.length === 0) held = 'held: the read produced no records'
  else if (!force && last && records.length < last * TABLE_KEEP_RATIO)
    held = `held: ${records.length} records vs ${last} in the table`
  if (held) {
    console.error(
      `[sync] push ${held}; nothing written. If the drop is real, use "Accept big drop".`,
    )
    await redis.hSet(K.cycle, {pushedAt: new Date().toISOString(), note: held})
    return
  }
  await pushRecords(records, new Date(cycle.readAt ?? Date.now()))
  await redis.set(K.pushed, String(records.length))
  await redis.del('stats-cache') // the post shows the new numbers right away
  await redis.hSet(K.cycle, {
    pushedAt: new Date().toISOString(),
    pushed: String(records.length),
    note: '',
  })
  console.log(`[sync] pushed ${records.length} records`)
}

/** Accept a big drop for this cycle: skip the shrink checks, and push now if the read is finished. */
export function acceptDrop(): Promise<string> {
  return withLock(async () => {
    const off = await notHome()
    if (off) return off
    await redis.hSet(K.cycle, {force: '1'})
    const cycle = await redis.hGetAll(K.cycle)
    if (!cycle.readAt)
      return 'Shrink checks are off until this read finishes; it will push then.'
    await push(cycle)
    return status()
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
  if (!(await ensureSeed()))
    return 'Waiting for the database migration: the last_seen_seed table is missing. Run `supabase db push`.'
  let cycle = await redis.hGetAll(K.cycle)
  const due =
    !cycle.startedAt ||
    (cycle.pushedAt &&
      now.getTime() - Date.parse(cycle.startedAt) >= CYCLE_INTERVAL_MS)
  if (due) {
    await startCycle(now)
    cycle = await redis.hGetAll(K.cycle)
  }
  if (!cycle.readAt) {
    for (const {postId, subreddit} of THREADS)
      if (!(await stepThread(postId, subreddit, deadline, now))) return status()
    const readAt = new Date().toISOString()
    await redis.hSet(K.cycle, {readAt})
    await redis.set(K.lastReadAt, readAt)
    await dropSeedAfterFullCycle()
    cycle = await redis.hGetAll(K.cycle)
  }
  if (!cycle.pushedAt) await push(cycle)
  return status()
}

export async function status(): Promise<string> {
  const off = await notHome()
  if (off) return off
  const cycle = await redis.hGetAll(K.cycle)
  const parts: string[] = []
  for (const {postId, subreddit} of THREADS) {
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
  const pushed = cycle.pushedAt
    ? `last push ${cycle.pushedAt} (${cycle.pushed ?? 0} rows)`
    : 'not pushed yet'
  const seeded = await redis.get(K.seeded)
  const seed =
    seeded === undefined
      ? 'Seed not loaded yet.'
      : (await redis.exists(K.seed))
        ? `Seed loaded (${seeded} edit times).`
        : 'Seed no longer needed: the last_seen_seed table can be dropped.'
  const last = await redis.get(K.lastError)
  const error = last
    ? ` LAST RUN FAILED ${last}${/is not allowed/.test(last) ? " (the fetch domain is waiting for Reddit's approval)" : ''}.`
    : ''
  const read = cycle.startedAt
    ? `Read started ${cycle.startedAt}`
    : 'No read started yet'
  return `${read}; ${pushed}${cycle.note ? `; ${cycle.note}` : ''}. ${seed}${error} ${parts.join(' · ')}`
}
