// Data for the in-Reddit post: recent wait times per application type and
// processing kind. Only aggregate numbers leave this file.
//
// On the home installation (the one that syncs) they come from the app's own
// records, so the post works even without the database. Any other installation
// has no records of its own and reads the public table in Supabase.

import {redis} from '@devvit/web/server'
import type {StatsRsp} from '../shared/api.ts'
import {summarize} from './summary.ts'
import {fetchApproved} from './supabase.ts'
import {lastReadAt, mergedRecords, notHome} from './sync.ts'

const CACHE_KEY = 'stats-cache'
const CACHE_SECONDS = 30 * 60

export async function getStats(): Promise<StatsRsp> {
  const cached = await redis.get(CACHE_KEY)
  if (cached) return JSON.parse(cached) as StatsRsp
  let stats: StatsRsp
  const home = (await notHome()) === undefined
  const ownRecords = home ? await mergedRecords() : []
  if (ownRecords.length) {
    stats = summarize(ownRecords, (await lastReadAt()) ?? null)
  } else {
    const {rows, scrapedAt} = await fetchApproved()
    stats = summarize(rows, scrapedAt)
  }
  await redis.set(CACHE_KEY, JSON.stringify(stats), {
    expiration: new Date(Date.now() + CACHE_SECONDS * 1000),
  })
  return stats
}
