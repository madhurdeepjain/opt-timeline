// The in-Reddit dashboard post: recent wait times and "where are you", plus an
// Info tab with the moderators' announcement and links and the megathreads read.
// Everything shown comes from the app's /api/stats (aggregate numbers only) and
// /api/info; the filing date a visitor types stays in this page and is never sent.

import {navigateTo} from '@devvit/web/client'
import {
  Endpoint,
  type InfoRsp,
  type StatsRsp,
  type WaitGroup,
} from '../shared/api.ts'
import {pctWithin, quantileCI} from '../shared/wait-stats.ts'

/** The website: an archive of the earlier data, to 21 October 2026. */
const ARCHIVE_URL = 'https://www.mdjain.com/opt-timeline'
const KIND_LABELS: Record<WaitGroup['kind'], string> = {
  standard: 'Standard',
  premium: 'Premium from the start',
  upgraded: 'Upgraded to premium',
}
/** The table's row labels: an upgraded case's wait counts from the upgrade. */
const ROW_LABELS: Record<WaitGroup['kind'], string> = {
  ...KIND_LABELS,
  upgraded: 'After upgrading to premium',
}

const TYPE_LABELS: Record<WaitGroup['type'], string> = {
  OPT: 'initial OPT',
  STEM: 'STEM OPT',
}

const $ = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T
let stats: StatsRsp | undefined
/** Shown under the title instead of the counts when there are no numbers to show. */
let notice = 'Loading…'
let type: WaitGroup['type'] = 'OPT'
let view: 'numbers' | 'info' = 'numbers'
let info: InfoRsp | undefined

const KINDS = ['standard', 'premium', 'upgraded'] as const

function group(kind: WaitGroup['kind']): number[] {
  return (
    stats?.groups.find(g => g.type === type && g.kind === kind)?.waits ?? []
  )
}

function cell(text: string, className?: string): HTMLTableCellElement {
  const td = document.createElement('td')
  td.textContent = text
  if (className) td.className = className
  return td
}

function renderTable(): void {
  const body = $<HTMLTableElement>('waits')
    .tBodies[0] as HTMLTableSectionElement
  body.replaceChildren()
  for (const kind of KINDS) {
    const waits = group(kind)
    const median = quantileCI(waits, 0.5)
    const tr = document.createElement('tr')
    tr.append(cell(ROW_LABELS[kind]))
    if (median) {
      const td = cell(`${median.value} days`, 'median')
      const ci = document.createElement('span')
      ci.className = 'ci'
      ci.textContent = `95% range ${median.lo}–${median.hi}`
      td.append(' ', ci)
      tr.append(td)
    } else {
      tr.append(cell('Too few cases'))
    }
    tr.append(cell(String(waits.length)))
    body.append(tr)
  }
}

/** "May 2": no year, to fit a phone's width (the dates are within a year of now). */
function shortDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  })
}

/** Which filing dates standard processing has roughly reached (see summary.ts pace). */
function renderPace(): void {
  const out = $<HTMLParagraphElement>('pace')
  const p = stats?.pace?.find(x => x.type === type)
  out.hidden = !p
  if (!p) return
  const filed = document.createElement('strong')
  filed.textContent = shortDate(p.filedAround)
  // "The last 20": why it reaches back as far as it does (at least 14 days, until there are MIN_N)
  out.title = `Median filing date of the standard approvals since ${shortDate(p.since)}`
  out.replaceChildren(
    `The last ${p.n} standard approvals were filed around `,
    filed,
    '.',
  )
}

/** Whole days from an ISO date to today, in the viewer's own timezone. */
function daysSince(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  const filed = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)
  const now = new Date()
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((today - filed) / 86_400_000)
}

function renderPosition(): void {
  const out = $<HTMLParagraphElement>('position')
  const kind = $<HTMLSelectElement>('kind').value as WaitGroup['kind']
  // An upgraded case is compared from its upgrade, like the table's row.
  const upgraded = kind === 'upgraded'
  $<HTMLSpanElement>('filed-label').textContent = upgraded
    ? 'Upgraded on'
    : 'Filed on'
  const from = $<HTMLInputElement>('filed').value
  if (!stats || !from) {
    out.textContent = upgraded
      ? 'Enter the date you upgraded to compare it with recent approvals.'
      : 'Enter the date you filed to compare it with recent approvals.'
    return
  }
  const days = daysSince(from)
  if (days < 0) {
    out.textContent = 'That date is in the future.'
    return
  }
  const waits = group(kind)
  const median = quantileCI(waits, 0.5)
  const waited = upgraded
    ? `You upgraded ${days} days ago.`
    : `You've waited ${days} days.`
  if (!median) {
    out.textContent = `${waited} Too few recent ${KIND_LABELS[kind].toLowerCase()} cases to compare.`
    return
  }
  const pct = pctWithin(waits, days)
  // "recent": approved in the window the subtitle states
  out.textContent = upgraded
    ? `${waited} ${pct}% of ${waits.length} recent upgraded cases were approved within ${days} days of upgrading; half within ${median.value}.`
    : `${waited} ${pct}% of ${waits.length} recent comparable cases took ${days} days or less; half took ${median.value} or less.`
}

/** The selected type's case count, so it adds up to the table's Cases column. */
function renderSub(): void {
  const sub = $<HTMLParagraphElement>('sub')
  if (!stats || notice) {
    sub.textContent = notice
    return
  }
  const n = KINDS.reduce((sum, kind) => sum + group(kind).length, 0)
  const updated = stats.readAt ? updatedET(stats.readAt) : 'not yet'
  sub.textContent = `${n} ${TYPE_LABELS[type]} cases approved in the last ${stats.windowDays} days. Updated ${updated}.`
}

/** A link that opens through Reddit (the post can't open pages itself). */
function link(text: string, url: string): HTMLAnchorElement {
  const a = document.createElement('a')
  a.href = url
  a.textContent = text
  a.addEventListener('click', e => {
    e.preventDefault()
    navigateTo(url)
  })
  return a
}

function item(...children: (Node | string)[]): HTMLLIElement {
  const li = document.createElement('li')
  li.append(...children)
  return li
}

function renderInfo(): void {
  if (!info) return
  const announcement = $<HTMLParagraphElement>('announcement')
  announcement.textContent = info.announcement
  announcement.hidden = !info.announcement
  const links = $<HTMLUListElement>('links')
  links.replaceChildren(...info.links.map(l => item(link(l.label, l.url))))
  links.hidden = !info.links.length
  $<HTMLDivElement>('news').hidden = !info.announcement && !info.links.length
  $<HTMLUListElement>('threads').replaceChildren(
    ...info.threads.map(t => {
      const sub = document.createElement('span')
      sub.className = 'sub-name'
      sub.textContent = `r/${t.subreddit}`
      // subreddit first: a long title is cut short on one line, not the name
      return item(sub, ' ', link(t.title, t.url))
    }),
  )
}

/**
 * A long announcement can outgrow the post's 512 px on a phone: then the Info
 * tab's own content scrolls, while the title, tabs and footer stay in view.
 */
function fitInfo(): void {
  const section = $<HTMLElement>('info')
  section.style.maxHeight = ''
  if (view !== 'info') return
  const over = document.documentElement.scrollHeight - window.innerHeight
  if (over > 0)
    section.style.maxHeight = `${Math.max(section.clientHeight - over, 120)}px`
}

function render(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button'))
    b.setAttribute(
      'aria-selected',
      String(
        b.dataset.view === 'info'
          ? view === 'info'
          : view === 'numbers' && b.dataset.type === type,
      ),
    )
  $<HTMLDivElement>('numbers').hidden = view !== 'numbers'
  $<HTMLElement>('info').hidden = view !== 'info'
  renderSub()
  renderTable()
  renderPace()
  renderPosition()
  renderInfo()
  fitInfo()
}

/** When the last read finished, in US Eastern time: "Nov 28, 3:14 PM ET". */
function updatedET(iso: string): string {
  const at = new Date(iso)
  try {
    return `${at.toLocaleString('en-US', {timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})} ET`
  } catch {
    return at.toLocaleString() // no time zone data in this browser
  }
}

async function load(): Promise<void> {
  try {
    const rsp = await fetch(`/${Endpoint.GetStats}`)
    if (!rsp.ok) throw Error(`HTTP ${rsp.status}`)
    stats = (await rsp.json()) as StatsRsp
    notice =
      stats.home !== undefined
        ? `The live numbers are in the dashboard post in r/${stats.home || 'the app’s home subreddit'}.`
        : stats.recent > 0
          ? ''
          : 'No data yet: the first read of the megathreads hasn’t finished.'
  } catch {
    notice = 'Couldn’t load the numbers right now. Try again later.'
  }
  render()
}

/** The Info tab appears once there's something to show in it. */
async function loadInfo(): Promise<void> {
  try {
    const rsp = await fetch(`/${Endpoint.GetInfo}`)
    if (!rsp.ok) return
    info = (await rsp.json()) as InfoRsp
  } catch {
    return
  }
  const tab = document.querySelector<HTMLButtonElement>(
    '.tabs button[data-view="info"]',
  )
  if (!tab) return
  tab.hidden = !info.threads.length && !info.announcement && !info.links.length
  // A dot on the tab when there's an announcement to read.
  tab.classList.toggle('dot', !!info.announcement)
  renderInfo()
  fitInfo()
}

for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button'))
  b.addEventListener('click', () => {
    if (b.dataset.view === 'info') view = 'info'
    else {
      view = 'numbers'
      type = b.dataset.type === 'STEM' ? 'STEM' : 'OPT'
    }
    render()
  })
$<HTMLInputElement>('filed').addEventListener('input', renderPosition)
$<HTMLSelectElement>('kind').addEventListener('change', renderPosition)
$<HTMLButtonElement>('full').addEventListener('click', () =>
  navigateTo(ARCHIVE_URL),
)
window.addEventListener('resize', fitInfo)
void load()
void loadInfo()
