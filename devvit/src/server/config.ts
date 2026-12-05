import type {T3} from '@devvit/web/shared'

/**
 * The megathreads a new installation reads until a moderator changes the list
 * from the mod menu ("Megathreads", or "Read this megathread" on a post; the
 * list then lives in Redis, sync.ts threads()). Only the current ones are
 * worth reading: the post's numbers use approvals from the last 60 days. The
 * website's notice names them by hand (APP_THREAD_IDS in
 * dashboard/src/components/archive-notice.tsx).
 */
export const DEFAULT_THREADS: readonly {postId: T3; subreddit: string}[] = [
  {postId: 't3_1r6p9k0', subreddit: 'f1visa'}, // Spring/Summer 2026
  {postId: 't3_1qz1n7j', subreddit: 'USCIS'}, // 2026
]

/** At most this many megathreads at once, so a daily read stays well under a day. */
export const MAX_THREADS = 6

/**
 * Threads the app used to read before the list moved to the mod menu. The next
 * read deletes what it kept from them (sync.ts startCycle) unless a moderator
 * has added one back; a thread removed from the mod menu is deleted at once.
 */
export const RETIRED_THREADS: readonly T3[] = [
  't3_1i6230k', // r/USCIS 2025
  't3_1m84yfm', // r/USCIS 2025 (continued)
  't3_1of7n45', // r/f1visa Fall 2025
]

/**
 * Devvit documents a 30 s limit per request (in practice requests were killed
 * at ~90 s, without an error and often before `finally` runs). A run stops
 * itself well inside the documented limit and saves its progress as it goes;
 * the scheduler runs one every 5 minutes, so a full read takes about an hour.
 */
export const RUN_BUDGET_MS = 22_000

/** Start a fresh read of every thread this long after the last one started. */
export const CYCLE_INTERVAL_MS = 20 * 3600_000

/**
 * Reddit's "load more" leaves out some comments on any one pass; most of what
 * is still missing after this many passes is deleted, and the rest is looked up
 * one by one.
 */
export const READ_PASSES = 3

/**
 * A comment confirmed deleted (or not found) is skipped by later reads for this
 * long instead of being looked up again every day; after that it's checked
 * once more, which catches the rare comment a moderator restores. Only its id
 * is kept.
 */
export const GONE_RECHECK_DAYS = 30

/** Leftover comments looked up at once (see sync.ts lookupLeftovers). */
export const LOOKUP_CONCURRENCY = 8

/** Redis copies of a thread's records expire if the sync stops refreshing them. */
export const REDIS_TTL_SECONDS = 14 * 86_400

/**
 * Reddit tells apps only *whether* a comment was edited, not when. With no
 * better information, an edit is assumed to fall within this many days of
 * posting (see records.ts lastSeenFor).
 */
export const UNKNOWN_EDIT_WINDOW_DAYS = 180
