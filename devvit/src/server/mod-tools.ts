// Mod tools: moderators choose which megathreads the app reads, and write an
// announcement and links for the post's Info page, all from the mod menu.
// Menu items open forms (devvit.json "forms"); a form with a mistake comes
// back with what was typed and what to fix.

import {reddit, redis} from '@devvit/web/server'
import type {Form, T3, UiResponse} from '@devvit/web/shared'
import type {InfoRsp, Link} from '../shared/api.ts'
import {MAX_THREADS} from './config.ts'
import {
  formatLinks,
  MAX_ANNOUNCEMENT,
  MAX_LINKS,
  parseAnnouncement,
  parseLinks,
  parsePostRef,
} from './mod-input.ts'
import {
  K,
  notHome,
  setThreads,
  type Thread,
  threads,
  threadTitle,
  threadUrl,
} from './sync.ts'

type Info = {announcement: string; links: Link[]}

const toast = (text: string): UiResponse => ({
  showToast: {text: text.slice(0, 1000), appearance: 'neutral'},
})

// ── Megathreads ───────────────────────────────────────────────────────────────

type ThreadValues = {keep?: string[]; add?: string}

async function threadsForm(
  values: ThreadValues | undefined,
  error?: string,
): Promise<UiResponse> {
  const list = await threads()
  const options = await Promise.all(
    list.map(async t => ({
      label: `r/${t.subreddit}: ${await threadTitle(t)}`,
      value: t.postId,
    })),
  )
  const form: Form = {
    title: 'Megathreads',
    description:
      error ??
      `The post’s numbers come from the top-level comments in these threads (up to ${MAX_THREADS}). Removing one deletes what the app kept from it.`,
    acceptLabel: 'Save',
    fields: [
      {
        type: 'select',
        name: 'keep',
        label: 'Keep reading',
        multiSelect: true,
        options,
        defaultValue: values?.keep ?? list.map(t => t.postId),
      },
      {
        type: 'string',
        name: 'add',
        label: 'Add a megathread',
        helpText:
          'Its full link, with /comments/ in it. Or use “Read this megathread” in the thread’s own mod menu.',
        defaultValue: values?.add ?? '',
      },
    ],
  }
  return {showForm: {name: 'threads', form}}
}

/** The post behind an id, if it can be read: [thread, title] or an error. */
async function findThread(
  postId: T3,
): Promise<{thread: Thread; title: string} | {error: string}> {
  let post: Awaited<ReturnType<typeof reddit.getPostById>>
  try {
    post = await reddit.getPostById(postId)
  } catch {
    return {
      error: `Reddit has no post ${postId.slice(3)} (or the app can’t see it).`,
    }
  }
  if (post.removed)
    return {error: 'That post was removed, so it has no timelines to read.'}
  await redis.hSet(K.titles, {[post.id]: post.title})
  return {
    thread: {postId: post.id, subreddit: post.subredditName},
    title: post.title,
  }
}

/** Mod menu "Megathreads": the list to keep, and a link to add. */
export async function onMenuThreads(): Promise<UiResponse> {
  const off = await notHome()
  return off ? toast(off) : threadsForm(undefined)
}

export async function onFormThreads(values: ThreadValues): Promise<UiResponse> {
  const off = await notHome()
  if (off) return toast(off)
  const before = await threads()
  const keepIds = values.keep ?? []
  let next = before.filter(t => keepIds.includes(t.postId))
  const add = values.add?.trim()
  if (add) {
    const ref = parsePostRef(add)
    if ('error' in ref) return threadsForm(values, ref.error)
    if (!next.some(t => t.postId === ref.ok)) {
      const found = await findThread(ref.ok)
      if ('error' in found) return threadsForm(values, found.error)
      next = [...next, found.thread]
    }
  }
  if (!next.length)
    return threadsForm(
      values,
      'Keep at least one megathread: with none, the post would have no numbers.',
    )
  if (next.length > MAX_THREADS)
    return threadsForm(
      values,
      `That’s ${next.length} megathreads; the app reads up to ${MAX_THREADS}. Remove an old one first.`,
    )
  const same =
    next.length === before.length &&
    next.every((t, i) => t.postId === before[i]?.postId)
  return toast(same ? 'No changes.' : await setThreads(next))
}

/** Mod menu "Read this megathread", on a post: add it to the list. */
export async function onMenuReadThis(targetId: string): Promise<UiResponse> {
  const off = await notHome()
  if (off) return toast(off)
  const ref = parsePostRef(targetId)
  if ('error' in ref) return toast(ref.error)
  const list = await threads()
  if (list.some(t => t.postId === ref.ok))
    return toast('The app already reads this megathread.')
  if (list.length >= MAX_THREADS)
    return toast(
      `The app already reads ${MAX_THREADS} megathreads. Remove an old one first (subreddit mod menu, “Megathreads”).`,
    )
  const found = await findThread(ref.ok)
  if ('error' in found) return toast(found.error)
  return toast(await setThreads([...list, found.thread]))
}

// ── Announcement and links ────────────────────────────────────────────────────

async function loadInfo(): Promise<Info> {
  const json = await redis.get(K.info)
  return json ? (JSON.parse(json) as Info) : {announcement: '', links: []}
}

type InfoValues = {announcement?: string; links?: string}

function infoForm(values: InfoValues, error?: string): UiResponse {
  const form: Form = {
    title: 'Announcement and links',
    description:
      error ??
      'Shown in the post’s Info page, to everyone who opens it. Changes show right away.',
    acceptLabel: 'Save',
    fields: [
      {
        type: 'paragraph',
        name: 'announcement',
        label: 'Announcement',
        helpText: `Plain text, up to ${MAX_ANNOUNCEMENT} characters. Leave it empty for none.`,
        defaultValue: values.announcement ?? '',
      },
      {
        type: 'paragraph',
        name: 'links',
        label: 'Links',
        helpText: `Up to ${MAX_LINKS}, one per line: Title | https://…`,
        defaultValue: values.links ?? '',
      },
    ],
  }
  return {showForm: {name: 'info', form}}
}

/** Mod menu "Announcement and links". */
export async function onMenuInfo(): Promise<UiResponse> {
  const off = await notHome()
  if (off) return toast(off)
  const info = await loadInfo()
  return infoForm({
    announcement: info.announcement,
    links: formatLinks(info.links),
  })
}

export async function onFormInfo(values: InfoValues): Promise<UiResponse> {
  const off = await notHome()
  if (off) return toast(off)
  const announcement = parseAnnouncement(values.announcement)
  if ('error' in announcement) return infoForm(values, announcement.error)
  const links = parseLinks(values.links)
  if ('error' in links) return infoForm(values, links.error)
  const info: Info = {announcement: announcement.ok, links: links.ok}
  await redis.set(K.info, JSON.stringify(info))
  return toast(
    info.announcement || info.links.length
      ? 'Saved. The post’s Info page shows it now.'
      : 'Saved. The Info page now shows no announcement or links.',
  )
}

/** The post's Info page (GET /api/info). Nothing here where the app doesn't read. */
export async function getInfo(): Promise<InfoRsp> {
  if (await notHome()) return {announcement: '', links: [], threads: []}
  const info = await loadInfo()
  const list = await threads()
  return {
    ...info,
    threads: await Promise.all(
      list.map(async t => ({
        title: await threadTitle(t),
        subreddit: t.subreddit,
        url: threadUrl(t),
      })),
    ),
  }
}
