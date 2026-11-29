/** Generic error detail for all responses. */
export type ErrorRsp = {error: string; status: number}

export type Endpoint = (typeof Endpoint)[keyof typeof Endpoint]
export const Endpoint = {
  /** Scheduled every few minutes (devvit.json scheduler.tasks.sync). */
  OnSyncTick: 'internal/scheduler/sync',
  /** Moderator menu items on the subreddit the app is installed in. */
  OnMenuRunNow: 'internal/on/menu/run-now',
  OnMenuStatus: 'internal/on/menu/status',
  OnMenuRestart: 'internal/on/menu/restart',
  OnMenuAcceptDrop: 'internal/on/menu/accept-drop',
} as const

export const EndpointMethod = {
  [Endpoint.OnSyncTick]: 'POST',
  [Endpoint.OnMenuRunNow]: 'POST',
  [Endpoint.OnMenuStatus]: 'POST',
  [Endpoint.OnMenuRestart]: 'POST',
  [Endpoint.OnMenuAcceptDrop]: 'POST',
} as const satisfies {[endpoint: string]: 'GET' | 'POST'}
