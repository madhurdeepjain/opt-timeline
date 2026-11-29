// Writes the merged application records to the Supabase project behind the
// dashboard, through its REST API (PostgREST). Only extracted fields are sent:
// no comment text, no usernames or account ids.
//
// Two keys, both app settings: the sync writes with `supabaseSecretKey`; the
// dashboard post only reads, with `supabasePublishableKey` (public, read-only).

import {settings} from '@devvit/web/server'
import {SUPABASE_URL} from './config.ts'
import type {AppRecord, Known} from './records.ts'

const UPSERT_BATCH = 500
const PAGE = 1000

type KeyName = 'supabaseSecretKey' | 'supabasePublishableKey'

async function key(name: KeyName): Promise<string> {
  const value = await settings.get<string>(name)
  if (!value)
    throw Error(`${name} is not set: run \`npx devvit settings set ${name}\``)
  return value
}

async function request(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  {
    body,
    prefer,
    range,
    keyName = 'supabaseSecretKey',
  }: {body?: unknown; prefer?: string; range?: string; keyName?: KeyName} = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    // Supabase's new-style keys go in `apikey` only (they aren't JWTs).
    apikey: await key(keyName),
    'Content-Type': 'application/json',
  }
  if (prefer) headers.Prefer = prefer
  if (range) headers.Range = range
  const rsp = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!rsp.ok)
    throw Error(
      `Supabase ${method} ${path.split('?')[0]}: HTTP ${rsp.status} ${(await rsp.text()).slice(0, 200)}`,
    )
  return rsp
}

/**
 * Edit times the old scraper recorded (see the devvit_app migration), keyed by
 * bare comment id. Reddit gives apps no edit timestamps, so these let comments
 * already in the data keep their real "last seen" time. Null if the table
 * doesn't exist (the migration hasn't been applied): the sync waits for it.
 */
export async function fetchSeed(): Promise<Map<string, Known> | null> {
  const out = new Map<string, Known>()
  for (let from = 0; ; from += PAGE) {
    let rows: {comment_id: string; last_seen_utc: string; body_md5: string}[]
    try {
      const rsp = await request(
        'GET',
        'last_seen_seed?select=comment_id,last_seen_utc,body_md5&order=comment_id',
        {
          range: `${from}-${from + PAGE - 1}`,
        },
      )
      rows = (await rsp.json()) as typeof rows
    } catch (err) {
      if (from === 0 && /HTTP 404|PGRST205/.test(String(err))) return null
      throw err
    }
    for (const r of rows)
      out.set(r.comment_id, {
        body_hash: r.body_md5,
        last_seen_utc: r.last_seen_utc,
      })
    if (rows.length < PAGE) return out
  }
}

/** The fields the in-Reddit post's statistics need. */
export type StatsRow = Pick<
  AppRecord,
  | 'normalized_type'
  | 'premium_processing'
  | 'pp_upgraded'
  | 'date_approved'
  | 'days_to_approval'
>

/** Approved cases (the only ones with a wait time) and when the data was read. */
export async function fetchApproved(): Promise<{
  rows: StatsRow[]
  scrapedAt: string | null
}> {
  const rows: StatsRow[] = []
  const cols =
    'normalized_type,premium_processing,pp_upgraded,date_approved,days_to_approval'
  for (let from = 0; ; from += PAGE) {
    const rsp = await request(
      'GET',
      `timeline?select=${cols}&days_to_approval=not.is.null&order=comment_id`,
      {range: `${from}-${from + PAGE - 1}`, keyName: 'supabasePublishableKey'},
    )
    const page = (await rsp.json()) as StatsRow[]
    rows.push(...page)
    if (page.length < PAGE) break
  }
  const meta = (await (
    await request('GET', 'meta?select=scraped_at&id=eq.1', {
      keyName: 'supabasePublishableKey',
    })
  ).json()) as {scraped_at: string | null}[]
  return {rows, scrapedAt: meta[0]?.scraped_at ?? null}
}

/** Rows currently in the timeline table (the first push's shrink-check baseline). */
export async function countRows(): Promise<number> {
  const rsp = await request('GET', 'timeline?select=comment_id&limit=1', {
    prefer: 'count=exact',
  })
  const total = rsp.headers.get('content-range')?.split('/')[1]
  return total && total !== '*' ? Number(total) : 0
}

/**
 * Replace the table's contents with `records`: upsert every record stamped
 * with this sync's time, then delete rows left with an older stamp (merged
 * away, or their comment was deleted). Finally record when the data was read.
 */
export async function pushRecords(
  records: AppRecord[],
  readAt: Date,
): Promise<void> {
  const stamp = new Date().toISOString()
  const rows = records.map(r => ({...r, updated_at: stamp}))
  for (let i = 0; i < rows.length; i += UPSERT_BATCH)
    await request('POST', 'timeline?on_conflict=comment_id', {
      body: rows.slice(i, i + UPSERT_BATCH),
      prefer: 'resolution=merge-duplicates,return=minimal',
    })
  await request('DELETE', `timeline?updated_at=lt.${encodeURIComponent(stamp)}`)
  await request('POST', 'meta?on_conflict=id', {
    body: [{id: 1, scraped_at: readAt.toISOString()}],
    prefer: 'resolution=merge-duplicates,return=minimal',
  })
}
