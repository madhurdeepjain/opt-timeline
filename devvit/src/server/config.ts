import type {T3} from '@devvit/web/shared'

/**
 * The megathreads the app reads: only the current ones, where new timelines
 * are posted (the post's numbers use approvals from the last 60 days). To
 * change them, see "Adding a new Reddit thread" in CLAUDE.md; the website's
 * notice lists them too (APP_THREAD_IDS in dashboard/src/components/archive-notice.tsx).
 */
export const THREADS: readonly {postId: T3; subreddit: string}[] = [
  {postId: 't3_1r6p9k0', subreddit: 'f1visa'}, // Spring/Summer 2026
  {postId: 't3_1qz1n7j', subreddit: 'USCIS'}, // 2026
]

/**
 * Threads the app used to read. The next read deletes what it kept from them
 * (sync.ts startCycle), so nothing lingers until it would expire.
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
