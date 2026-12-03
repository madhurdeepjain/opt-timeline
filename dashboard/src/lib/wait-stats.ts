// Wait-time statistics shared by the dashboard (via data.ts) and the Reddit
// app's in-Reddit post (devvit/src/server/stats.ts and src/client/). Keep this
// file free of imports so both can use it.
//
// Wait times are only observed for cases that report an approval, so every wait
// statistic describes *completed* cases, and by default only those approved
// recently (the same convention USCIS uses for its processing times). Pending
// cases can't simply be added in: people tend to come back and post when
// they're approved, so silence after a "pending" post isn't evidence of still
// waiting, and survival-style corrections end up biased too.

/** Smallest sample a quantile is shown for. */
export const MIN_N = 20
/** A quantile also needs this many observations on each side (p90 → n ≥ 50). */
const MIN_TAIL = 5
/** The parser already drops waits outside 0–730 days. */
export const MAX_WAIT_DAYS = 730

export interface QuantileEstimate {
  value: number
  /** 95% confidence interval bounds */
  lo: number
  hi: number
  n: number
}

/** The record fields wait statistics need. */
export interface WaitRecord {
  premium_processing: boolean | null
  pp_upgraded: boolean | null
  pp_upgrade_date: string | null
  date_approved: string | null
  days_to_approval: number | null
}

export function isWait(d: number | null | undefined): d is number {
  return typeof d === 'number' && d >= 0 && d <= MAX_WAIT_DAYS
}

/**
 * Quantile q of an ascending-sorted sample (smallest value covering ≥ q of it,
 * so it matches the wait curve), with a distribution-free 95% confidence
 * interval from order statistics. Null when the sample is too small to say.
 */
export function quantileCI(sorted: number[], q: number): QuantileEstimate | null {
  const n = sorted.length
  if (n < MIN_N || n * Math.min(q, 1 - q) < MIN_TAIL - 1e-9) return null
  const h = 1.96 * Math.sqrt(n * q * (1 - q))
  const lo = Math.max(1, Math.floor(n * q - h))
  const hi = Math.min(n, Math.ceil(n * q + h))
  const at = (i: number): number => sorted[i - 1] as number
  return { value: at(Math.ceil(n * q - 1e-9)), lo: at(lo), hi: at(hi), n }
}

/** ISO date `days` after (or before, if negative) an ISO date. */
export function addDaysIso(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/**
 * Cases with a usable wait time, approved within `windowDays` of `asOf`
 * (the scrape date). `windowDays = null` keeps every approval.
 */
export function recentApprovals<T extends WaitRecord>(records: T[], windowDays: number | null, asOf: string): T[] {
  const since = windowDays === null ? null : addDaysIso(asOf, -windowDays)
  return records.filter(
    (r) => isWait(r.days_to_approval) && !!r.date_approved && (since === null || r.date_approved > since),
  )
}

export function sortedWaits(records: WaitRecord[]): number[] {
  return records
    .map((r) => r.days_to_approval)
    .filter(isWait)
    .sort((a, b) => a - b)
}

export type ProcessingKind = 'premium' | 'upgraded' | 'standard' | 'unknown'

/**
 * Days from the start of a case's own clock to approval: from filing, except a
 * case upgraded to premium later, which counts from the upgrade (what someone
 * deciding whether to upgrade needs; from filing it mostly measures when people
 * chose to upgrade). Null when an upgraded case doesn't say when it upgraded.
 * Use it where processing kinds are shown apart; pooled views count from filing.
 */
export function ownClockWait(r: WaitRecord): number | null {
  if (processingKind(r) !== 'upgraded') return isWait(r.days_to_approval) ? r.days_to_approval : null
  if (!r.pp_upgrade_date || !r.date_approved) return null
  const days = Math.round((Date.parse(r.date_approved + 'T12:00:00Z') - Date.parse(r.pp_upgrade_date + 'T12:00:00Z')) / 86_400_000)
  return isWait(days) ? days : null
}

/** ownClockWait of each record that has one, ascending. */
export function sortedOwnClockWaits(records: WaitRecord[]): number[] {
  return records
    .map(ownClockWait)
    .filter(isWait)
    .sort((a, b) => a - b)
}

/** Premium from the start vs upgraded later vs standard: three different clocks. */
export function processingKind(r: Pick<WaitRecord, 'premium_processing' | 'pp_upgraded'>): ProcessingKind {
  if (r.pp_upgraded === true) return 'upgraded'
  if (r.premium_processing === true) return 'premium'
  if (r.premium_processing === false) return 'standard'
  return 'unknown'
}

/** Share (0–100, rounded) of a sorted sample that is ≤ `days`. */
export function pctWithin(sorted: number[], days: number): number {
  return sorted.length ? Math.round((sorted.filter((d) => d <= days).length / sorted.length) * 100) : 0
}
