import type {T3} from '@devvit/web/shared'

/**
 * The megathreads the app reads. To add one, append it here and add a matching
 * entry to THREAD_OPTIONS in dashboard/src/lib/types.ts.
 */
export const THREADS: readonly {postId: T3; subreddit: string}[] = [
  {postId: 't3_1r6p9k0', subreddit: 'f1visa'}, // 2026 OPT and STEM OPT Processing Timeline
  {postId: 't3_1qz1n7j', subreddit: 'USCIS'},
  {postId: 't3_1i6230k', subreddit: 'USCIS'},
  {postId: 't3_1m84yfm', subreddit: 'USCIS'},
  {postId: 't3_1of7n45', subreddit: 'f1visa'},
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
