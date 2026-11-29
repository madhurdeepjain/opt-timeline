// The in-Reddit post's numbers from a set of records (pure; see stats.ts).

import type {StatsRsp, WaitGroup} from '../shared/api.ts'
import {
  processingKind,
  recentApprovals,
  sortedWaits,
  type WaitRecord,
} from '../shared/wait-stats.ts'

export type SummaryRow = WaitRecord & {normalized_type: string | null}

/** The dashboard's default window (DEFAULT_WAIT_WINDOW in dashboard/src/lib/types.ts). */
export const WAIT_WINDOW_DAYS = 60
export function summarize(rows: SummaryRow[], readAt: string | null): StatsRsp {
  const asOf = (readAt ?? new Date().toISOString()).slice(0, 10)
  const recent = recentApprovals(rows, WAIT_WINDOW_DAYS, asOf)
  const groups: WaitGroup[] = []
  for (const type of ['OPT', 'STEM'] as const)
    for (const kind of ['standard', 'premium', 'upgraded'] as const)
      groups.push({
        type,
        kind,
        waits: sortedWaits(
          recent.filter(
            r => r.normalized_type === type && processingKind(r) === kind,
          ),
        ),
      })
  return {readAt, windowDays: WAIT_WINDOW_DAYS, recent: recent.length, groups}
}
