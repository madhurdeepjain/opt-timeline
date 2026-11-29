// From Reddit comments to timeline records: one record per timeline comment
// (`PostRecord`, kept in the app's Redis), then one per application after an
// author's posts are merged (`AppRecord`, what Supabase stores).

import {createHash} from 'node:crypto'
import {UNKNOWN_EDIT_WINDOW_DAYS} from './config.ts'
import {
  computeDerived,
  type Derived,
  hasTemplateData,
  type ParsedFields,
  parseComment,
  validateDates,
} from './parser.ts'

/** The parts of a Devvit Comment the pipeline uses. */
export type CommentLike = {
  id: string // "t1_abc123"
  authorId?: string | undefined
  authorName: string
  body: string
  createdAt: Date
  edited: boolean
  removed: boolean
  permalink: string
}

type Meta = {
  /** Bare id36, e.g. "abc123" (the Supabase primary key). */
  comment_id: string
  created_utc: string
  /** Last time the comment's text is known to have changed (see lastSeenFor). */
  last_seen_utc: string
  subreddit: string
  permalink: string
}

/** One timeline comment. Stays inside the app (Redis): never sent to Supabase. */
export type PostRecord = ParsedFields &
  Derived &
  Meta & {
    /** Reddit account id ("t2_…"), used only to merge an author's posts. */
    author_id: string
    /** MD5 of the comment body, to notice edits. */
    body_hash: string
  }

/** One application: the row stored in Supabase. */
export type AppRecord = ParsedFields & Derived & Meta

const SKIP_AUTHORS = new Set(['automoderator', '[deleted]', 'opttracker_bot'])

export const bareId = (id: string): string => id.replace(/^t1_/, '')

/** Deleted by its author, its author's account deleted, or removed by a moderator. */
export function isGone(
  c: Pick<CommentLike, 'authorName' | 'body' | 'removed'>,
): boolean {
  return (
    c.authorName === '[deleted]' ||
    c.body === '[deleted]' ||
    c.body === '[removed]' ||
    c.removed
  )
}

export const bodyHash = (body: string): string =>
  createHash('md5').update(body, 'utf8').digest('hex')

const unescapeHtml = (s: string): string =>
  s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')

/**
 * Does `body` still have the text `known` was recorded for? The seed hashed the
 * scraper's copy (Reddit JSON with raw_json=1, entities decoded); Devvit may
 * hand over the same text HTML-escaped, so both forms count.
 */
function sameText(body: string, hash: string, known: Known): boolean {
  return (
    known.body_hash === hash ||
    (known.seed === true && known.body_hash === bodyHash(unescapeHtml(body)))
  )
}

/** What the app remembered about a comment: from its own earlier read, or the scraper-era seed. */
export type Known = {body_hash: string; last_seen_utc: string; seed?: boolean}

/**
 * When the comment's current text was written. Reddit gives apps only an
 * `edited` flag, so:
 * - unedited: its creation time;
 * - text unchanged since an earlier read (or the scraper-era seed): the time
 *   recorded then;
 * - text changed since an earlier read: now (reads are daily, so this is within
 *   a day of the edit);
 * - edited, never seen before: assume the edit was within
 *   UNKNOWN_EDIT_WINDOW_DAYS of posting, so old yearless dates can't jump a year.
 */
export function lastSeenFor(
  c: CommentLike,
  hash: string,
  known: Known | undefined,
  now: Date,
): Date {
  if (!c.edited) return c.createdAt
  if (known)
    return sameText(c.body, hash, known) ? new Date(known.last_seen_utc) : now
  const cap = c.createdAt.getTime() + UNKNOWN_EDIT_WINDOW_DAYS * 86_400_000
  return new Date(Math.min(now.getTime(), cap))
}

/** A timeline record for a top-level comment, or null if it isn't one. */
export function buildRecord(
  c: CommentLike,
  subreddit: string,
  known: Known | undefined,
  now: Date,
): PostRecord | null {
  if (
    !c.body ||
    isGone(c) ||
    SKIP_AUTHORS.has(c.authorName.toLowerCase()) ||
    !c.authorId
  )
    return null
  const hash = bodyHash(c.body)
  const asOf = lastSeenFor(c, hash, known, now)
  const parsed = parseComment(c.body, asOf)
  if (!hasTemplateData(parsed)) return null
  const valid = validateDates(parsed, asOf)
  if (!valid) return null
  return {
    ...valid,
    comment_id: bareId(c.id),
    created_utc: c.createdAt.toISOString(),
    last_seen_utc: asOf.toISOString(),
    subreddit,
    permalink: c.permalink.startsWith('/')
      ? `https://www.reddit.com${c.permalink}`
      : c.permalink,
    author_id: c.authorId,
    body_hash: hash,
  }
}

// ── Merging an author's posts ─────────────────────────────────────────────────
// People post status updates as new comments ("approved today!") and repost
// across threads, so one application can span several comments. Two posts by
// one author describe the same application unless they contradict.

/** Dates this far apart are different events, not a receipt-vs-filing gap or typo. */
const SAME_DATE_TOLERANCE_DAYS = 7
/** An application doesn't stay open this long; posts further apart are separate. */
const MAX_SPAN_DAYS = 300

const daysApart = (a: string, b: string): number =>
  Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000

const touched = (r: Meta): string => r.last_seen_utc || r.created_utc

function compatible(app: PostRecord, r: PostRecord): boolean {
  if (
    app.normalized_type &&
    r.normalized_type &&
    app.normalized_type !== r.normalized_type
  )
    return false
  for (const f of ['date_applied', 'date_approved'] as const) {
    const a = app[f]
    const b = r[f]
    if (a && b && daysApart(a, b) > SAME_DATE_TOLERANCE_DAYS) return false
  }
  return daysApart(touched(app), r.created_utc || touched(app)) <= MAX_SPAN_DAYS
}

const empty = (v: unknown): boolean => v === null || v === undefined || v === ''

/** The most recently touched post wins on each field and fills gaps from the others. */
function combine(posts: PostRecord[]): PostRecord {
  const ordered = [...posts].sort((a, b) =>
    touched(a) < touched(b) ? -1 : touched(a) > touched(b) ? 1 : 0,
  )
  const merged = {...(ordered.at(-1) as PostRecord)} as Record<string, unknown>
  for (const earlier of ordered.slice(0, -1).reverse())
    for (const [k, v] of Object.entries(earlier))
      if (empty(merged[k]) && !empty(v)) merged[k] = v
  const seen = posts.map(p => p.last_seen_utc).filter(Boolean)
  // ISO strings sort chronologically.
  merged.last_seen_utc = seen.sort().at(-1) ?? null
  return computeDerived(merged as PostRecord)
}

/**
 * Collapse each author's posts about the same application into one record.
 * Each post joins the author's most recently touched application it doesn't
 * contradict; otherwise it starts a new one. The merged record takes its
 * comment id and link from the most recently touched post.
 */
export function mergeByAuthor(records: PostRecord[]): AppRecord[] {
  const byAuthor = new Map<string, PostRecord[]>()
  for (const r of records) {
    const list = byAuthor.get(r.author_id)
    if (list) list.push(r)
    else byAuthor.set(r.author_id, [r])
  }
  const out: AppRecord[] = []
  for (const posts of byAuthor.values()) {
    const apps: PostRecord[][] = []
    const views: PostRecord[] = []
    const byCreated = [...posts].sort((a, b) =>
      a.created_utc < b.created_utc
        ? -1
        : a.created_utc > b.created_utc
          ? 1
          : 0,
    )
    for (const r of byCreated) {
      let best = -1
      views.forEach((v, i) => {
        if (
          compatible(v, r) &&
          (best === -1 || touched(v) > touched(views[best] as PostRecord))
        )
          best = i
      })
      if (best === -1) {
        apps.push([r])
        views.push({...r})
      } else {
        ;(apps[best] as PostRecord[]).push(r)
        views[best] = combine(apps[best] as PostRecord[])
      }
    }
    apps.forEach((app, i) => {
      let view: PostRecord | null = views[i] as PostRecord
      if (app.length > 1)
        view = validateDates(view, new Date(view.last_seen_utc))
      if (view) out.push(toApp(view))
    })
  }
  return out
}

/**
 * What leaves Reddit: drop the fields that stay inside the app (author id, text
 * fingerprint) and the two free-text snippets the parser copies verbatim from a
 * comment (the "Type:" line and the biometrics location), so no comment text
 * reaches the database. The application type still goes out as normalized_type.
 */
export function toApp(r: PostRecord): AppRecord {
  const {author_id: _a, body_hash: _b, ...app} = r
  return {...app, type: null, biometrics_location: null}
}
