/** Generic error detail for all responses. */
export type ErrorRsp = {error: string; status: number}

/** Recent wait times for one application type and processing kind. */
export type WaitGroup = {
  type: 'OPT' | 'STEM'
  kind: 'standard' | 'premium' | 'upgraded'
  /**
   * days to approval of cases approved in the window, ascending: from filing,
   * but for upgraded cases from the upgrade (wait-stats ownClockWait)
   */
  waits: number[]
}

/**
 * Roughly which filing dates standard processing has reached: the median
 * filing date of a type's most recent standard approvals.
 */
export type Pace = {
  type: 'OPT' | 'STEM'
  /** median date_applied of the approvals below (ISO date) */
  filedAround: string
  /** the approvals counted are those on or after this date (ISO date) */
  since: string
  /** how many approvals that is */
  n: number
}

/** What the in-Reddit post shows: aggregate numbers only, no records or links. */
export type StatsRsp = {
  /**
   * Set when this isn't the home subreddit: only the home installation reads
   * the megathreads, so the numbers live in the dashboard post there.
   */
  home?: string
  /** ISO time the data was read from Reddit, or null if never */
  readAt: string | null
  windowDays: number
  /** applications behind the numbers (approved within the window) */
  recent: number
  groups: WaitGroup[]
  /** types with too few recent standard approvals are left out (absent in older cached responses) */
  pace?: Pace[]
}

export type Endpoint = (typeof Endpoint)[keyof typeof Endpoint]
export const Endpoint = {
  /** Scheduled every few minutes (devvit.json scheduler.tasks.sync). */
  OnSyncTick: 'internal/scheduler/sync',
  /** Moderator menu items on the subreddit the app is installed in. */
  OnMenuRunNow: 'internal/on/menu/run-now',
  OnMenuStatus: 'internal/on/menu/status',
  OnMenuRestart: 'internal/on/menu/restart',
  OnMenuAcceptDrop: 'internal/on/menu/accept-drop',
  OnMenuCreatePost: 'internal/on/menu/create-post',
  /** The in-Reddit post's data. */
  GetStats: 'api/stats',
} as const

export const EndpointMethod = {
  [Endpoint.OnSyncTick]: 'POST',
  [Endpoint.OnMenuRunNow]: 'POST',
  [Endpoint.OnMenuStatus]: 'POST',
  [Endpoint.OnMenuRestart]: 'POST',
  [Endpoint.OnMenuAcceptDrop]: 'POST',
  [Endpoint.OnMenuCreatePost]: 'POST',
  [Endpoint.GetStats]: 'GET',
} as const satisfies {[endpoint: string]: 'GET' | 'POST'}
