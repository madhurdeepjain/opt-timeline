// The in-Reddit dashboard post: recent wait times and "where are you".
// Everything shown comes from the app's /api/stats (aggregate numbers only);
// the filing date a visitor types stays in this page and is never sent.

import {navigateTo} from '@devvit/web/client'
import {Endpoint, type StatsRsp, type WaitGroup} from '../shared/api.ts'
import {pctWithin, quantileCI} from '../shared/wait-stats.ts'

/** The website: an archive of the earlier data, to 21 October 2026. */
const ARCHIVE_URL = 'https://www.mdjain.com/opt-timeline'
const KIND_LABELS: Record<WaitGroup['kind'], string> = {
  standard: 'Standard',
  premium: 'Premium from the start',
  upgraded: 'Upgraded to premium',
}

const $ = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T
let stats: StatsRsp | undefined
let type: WaitGroup['type'] = 'OPT'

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
  for (const kind of ['standard', 'premium', 'upgraded'] as const) {
    const waits = group(kind)
    const median = quantileCI(waits, 0.5)
    const tr = document.createElement('tr')
    tr.append(cell(KIND_LABELS[kind]))
    if (median) {
      const td = cell(`${median.value} days`, 'median')
      const ci = document.createElement('span')
      ci.className = 'ci'
      ci.textContent = `95% range ${median.lo}–${median.hi}`
      td.append(ci)
      tr.append(td)
    } else {
      tr.append(cell('Too few cases'))
    }
    tr.append(cell(String(waits.length)))
    body.append(tr)
  }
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
  const filed = $<HTMLInputElement>('filed').value
  const kind = $<HTMLSelectElement>('kind').value as WaitGroup['kind']
  if (!stats || !filed) {
    out.textContent =
      'Enter the date you filed to compare it with recent approvals.'
    return
  }
  const days = daysSince(filed)
  if (days < 0) {
    out.textContent = 'That date is in the future.'
    return
  }
  const waits = group(kind)
  const median = quantileCI(waits, 0.5)
  if (!median) {
    out.textContent = `You've waited ${days} days. Too few recent ${KIND_LABELS[kind].toLowerCase()} cases to compare.`
    return
  }
  out.textContent =
    `You've waited ${days} days. ${pctWithin(waits, days)}% of the ${waits.length} comparable cases approved ` +
    `in the last ${stats.windowDays} days took ${days} days or less; half took ${median.value} or less.`
}

function render(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button'))
    b.setAttribute('aria-selected', String(b.dataset.type === type))
  renderTable()
  renderPosition()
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
  const sub = $<HTMLParagraphElement>('sub')
  try {
    const rsp = await fetch(`/${Endpoint.GetStats}`)
    if (!rsp.ok) throw Error(`HTTP ${rsp.status}`)
    stats = (await rsp.json()) as StatsRsp
    const updated = stats.readAt ? updatedET(stats.readAt) : 'not yet'
    sub.textContent =
      stats.home !== undefined
        ? `The live numbers are in the dashboard post in r/${stats.home || 'the app’s home subreddit'}.`
        : stats.recent > 0
          ? `${stats.recent} cases approved in the last ${stats.windowDays} days, as reported in the megathreads. Updated ${updated}.`
          : 'No data yet: the first read of the megathreads hasn’t finished.'
  } catch {
    sub.textContent = 'Couldn’t load the numbers right now. Try again later.'
  }
  render()
}

for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button'))
  b.addEventListener('click', () => {
    type = b.dataset.type === 'STEM' ? 'STEM' : 'OPT'
    render()
  })
$<HTMLInputElement>('filed').addEventListener('input', renderPosition)
$<HTMLSelectElement>('kind').addEventListener('change', renderPosition)
$<HTMLButtonElement>('full').addEventListener('click', () =>
  navigateTo(ARCHIVE_URL),
)
void load()
