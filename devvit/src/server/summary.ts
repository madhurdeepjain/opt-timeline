// The in-Reddit post's numbers from a set of records (pure; see stats.ts).

import type {Pace, StatsRsp, WaitGroup} from '../shared/api.ts'
import {
  addDaysIso,
  MIN_N,
  processingKind,
  recentApprovals,
  sortedOwnClockWaits,
  type WaitRecord,
} from '../shared/wait-stats.ts'

export type SummaryRow = WaitRecord & {
  normalized_type: string | null
  date_applied: string | null
}

/** The dashboard's default window (DEFAULT_WAIT_WINDOW in dashboard/src/lib/types.ts). */
export const WAIT_WINDOW_DAYS = 60

/**
 * The pace counts standard approvals from at least this many days back, and
 * further back (within the wait window) until there are MIN_N of them. About
 * one standard approval a day is reported, so a fixed short window would
 * rarely have enough; the post says which dates it covered.
 */
export const PACE_MIN_DAYS = 14

/**
 * Median filing date of the most recent standard approvals of one type:
 * roughly how far standard processing has got. Null below MIN_N cases.
 */
export function pace(
  recent: SummaryRow[],
  type: Pace['type'],
  asOf: string,
): Pace | null {
  const approvals = recent
    .filter(
      r =>
        r.normalized_type === type &&
        processingKind(r) === 'standard' &&
        !!r.date_applied,
    )
    .map(r => ({
      applied: r.date_applied as string,
      approved: r.date_approved as string,
    }))
    .sort((a, b) => b.approved.localeCompare(a.approved))
  const nth = approvals[MIN_N - 1]
  if (!nth) return null
  // the earlier of the two (ISO dates sort as strings)
  const since = [
    nth.approved,
    addDaysIso(asOf, -PACE_MIN_DAYS),
  ].sort()[0] as string
  const filed = approvals
    .filter(a => a.approved >= since)
    .map(a => a.applied)
    .sort()
  // type-1 median, as quantileCI uses: the smallest date covering half of them
  const filedAround = filed[Math.ceil(filed.length / 2) - 1] as string
  return {type, filedAround, since, n: filed.length}
}
export function summarize(rows: SummaryRow[], readAt: string | null): StatsRsp {
  const asOf = (readAt ?? new Date().toISOString()).slice(0, 10)
  const recent = recentApprovals(rows, WAIT_WINDOW_DAYS, asOf)
  const groups: WaitGroup[] = []
  for (const type of ['OPT', 'STEM'] as const)
    for (const kind of ['standard', 'premium', 'upgraded'] as const)
      groups.push({
        type,
        kind,
        waits: sortedOwnClockWaits(
          recent.filter(
            r => r.normalized_type === type && processingKind(r) === kind,
          ),
        ),
      })
  const paces = (['OPT', 'STEM'] as const)
    .map(type => pace(recent, type, asOf))
    .filter(p => p !== null)
  return {
    readAt,
    windowDays: WAIT_WINDOW_DAYS,
    recent: recent.length,
    groups,
    pace: paces,
  }
}
