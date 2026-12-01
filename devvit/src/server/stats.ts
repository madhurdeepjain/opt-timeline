// Data for the in-Reddit post: recent wait times per application type and
// processing kind, computed from the records the sync keeps in this
// installation's Redis. Only aggregate numbers leave this file.
//
// Only the home installation reads the megathreads, so only its post has
// numbers; anywhere else the post says where to find them.

import {redis} from '@devvit/web/server'
import type {StatsRsp} from '../shared/api.ts'
import {summarize, WAIT_WINDOW_DAYS} from './summary.ts'
import {
  homeSubreddit,
  lastReadAt,
  mergedRecords,
  notHome,
  STATS_CACHE_KEY,
} from './sync.ts'

const CACHE_SECONDS = 30 * 60

export async function getStats(): Promise<StatsRsp> {
  if (await notHome())
    return {
      readAt: null,
      windowDays: WAIT_WINDOW_DAYS,
      recent: 0,
      groups: [],
      home: (await homeSubreddit()) ?? '',
    }
  const cached = await redis.get(STATS_CACHE_KEY)
  if (cached) return JSON.parse(cached) as StatsRsp
  const stats = summarize(await mergedRecords(), (await lastReadAt()) ?? null)
  await redis.set(STATS_CACHE_KEY, JSON.stringify(stats), {
    expiration: new Date(Date.now() + CACHE_SECONDS * 1000),
  })
  return stats
}
