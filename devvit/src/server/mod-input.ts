// What moderators type into the mod tools' forms (mod-tools.ts), checked and
// parsed. No Reddit or Redis calls here, so it's unit-tested directly.

import type {T3} from '@devvit/web/shared'
import type {Link} from '../shared/api.ts'

/** Long enough for a few sentences, short enough to fit the post. */
export const MAX_ANNOUNCEMENT = 400
export const MAX_LINKS = 5
export const MAX_LINK_LABEL = 60

type Result<T> = {ok: T} | {error: string}

/**
 * A post id from a pasted link or id: ".../comments/1r6p9k0/...", "redd.it/1r6p9k0",
 * "t3_1r6p9k0" or "1r6p9k0". Share links ("/s/…") only redirect to the post,
 * and the app can't follow them (it makes no outside requests).
 */
export function parsePostRef(input: string): Result<T3> {
  const s = input.trim()
  const id =
    /\/comments\/([a-z0-9]+)/i.exec(s)?.[1] ??
    /\bredd\.it\/([a-z0-9]+)/i.exec(s)?.[1] ??
    /^(?:t3_)?([a-z0-9]{4,12})$/i.exec(s)?.[1]
  if (id) return {ok: `t3_${id.toLowerCase()}`}
  if (/\/s\/[a-z0-9]+/i.test(s))
    return {
      error:
        'That’s a share link (…/s/…), which the app can’t open. Use the post’s full link (with /comments/ in it), or “Read this megathread” in the megathread’s own mod menu.',
    }
  return {
    error: `“${s.slice(0, 80)}” isn’t a link to a Reddit post. Use the full link, with /comments/ in it.`,
  }
}

/** The announcement as typed, trimmed; too long to fit the post is an error. */
export function parseAnnouncement(input: string | undefined): Result<string> {
  const text = (input ?? '').trim().replace(/\r\n?/g, '\n')
  if (text.length > MAX_ANNOUNCEMENT)
    return {
      error: `The announcement is ${text.length} characters; keep it to ${MAX_ANNOUNCEMENT} so it fits the post.`,
    }
  return {ok: text}
}

/** An https link, or undefined. */
function httpsUrl(s: string): URL | undefined {
  try {
    const url = new URL(s)
    return url.protocol === 'https:' && url.hostname.includes('.')
      ? url
      : undefined
  } catch {
    return undefined
  }
}

/**
 * One link per line, "Title | https://…" (a bare https link is titled with its
 * address). Blank lines are skipped.
 */
export function parseLinks(input: string | undefined): Result<Link[]> {
  const links: Link[] = []
  const lines = (input ?? '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
  for (const [i, line] of lines.entries()) {
    const bar = line.lastIndexOf('|')
    const rawUrl = (bar === -1 ? line : line.slice(bar + 1)).trim()
    const url = httpsUrl(rawUrl)
    if (!url)
      return {
        error: `Line ${i + 1} (“${line.slice(0, 60)}”) needs an https:// link, like “USCIS case status | https://egov.uscis.gov/”.`,
      }
    const label =
      (bar === -1 ? '' : line.slice(0, bar).trim()) ||
      `${url.hostname.replace(/^www\./, '')}${url.pathname === '/' ? '' : url.pathname}`
    if (label.length > MAX_LINK_LABEL)
      return {
        error: `Line ${i + 1}: keep the title to ${MAX_LINK_LABEL} characters.`,
      }
    links.push({label, url: url.href})
  }
  if (links.length > MAX_LINKS)
    return {
      error: `That’s ${links.length} links; the post has room for ${MAX_LINKS}.`,
    }
  return {ok: links}
}

/** The links as the form shows them, for editing. */
export const formatLinks = (links: readonly Link[]): string =>
  links.map(l => `${l.label} | ${l.url}`).join('\n')
