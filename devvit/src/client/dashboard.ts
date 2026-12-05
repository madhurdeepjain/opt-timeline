// The in-Reddit dashboard post. The numbers view: a type switch, a card per
// processing kind (median wait, its likely range, case count), the pace line and
// "where are you". The Info view (the title's Info button): the moderators'
// announcement and links, the megathreads read and how to read the numbers.
// Everything shown comes from the app's /api/stats (aggregate numbers only) and
// /api/info; the filing date a visitor types stays in this page and is never sent.

import {navigateTo} from '@devvit/web/client'
import {
  Endpoint,
  type InfoRsp,
  type StatsRsp,
  type WaitGroup,
} from '../shared/api.ts'
import {MIN_N, pctWithin, quantileCI} from '../shared/wait-stats.ts'

type Kind = WaitGroup['kind']

const KIND_LABELS: Record<Kind, string> = {
  standard: 'Standard',
  premium: 'Premium from the start',
  upgraded: 'Upgraded to premium',
}
/** The cards: an upgraded case's wait counts from the upgrade. */
const CARDS: Record<Kind, {label: string; from: string}> = {
  standard: {label: 'Standard', from: 'from filing'},
  premium: {label: 'Premium', from: 'from filing'},
  upgraded: {label: 'Upgraded', from: 'from upgrading'},
}
const KINDS = ['standard', 'premium', 'upgraded'] as const

/**
 * The comment template Info offers to copy: the fields the numbers need. The
 * choices stay blank (the guide under it lists them) and the dates show their
 * format, so a copy posted unedited reads as no data rather than a wrong answer
 * (an option list left in, like "Initial OPT / STEM OPT", parses as STEM). Blank
 * lines between fields keep them apart in Reddit's markdown editor too.
 */
const TEMPLATE_LINES = [
  'Type: ',
  'Premium Processing: ',
  'Date Applied: MM/DD/YYYY',
  'Date Approved: MM/DD/YYYY',
]

const $ = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T
let stats: StatsRsp | undefined
/** Shown above the cards instead of the counts when there are no numbers to show. */
let notice = 'Loading…'
let type: WaitGroup['type'] = 'OPT'
let view: 'numbers' | 'info' = 'numbers'
let info: InfoRsp | undefined
/** Copying failed, so Info keeps the template in view, selected (fitInfo). */
let showTemplate = false

function group(kind: Kind): number[] {
  return (
    stats?.groups.find(g => g.type === type && g.kind === kind)?.waits ?? []
  )
}

const chosenKind = (): Kind => $<HTMLSelectElement>('kind').value as Kind

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  e.className = className
  e.append(...children)
  return e
}

/**
 * One card per processing kind. A card is a button that picks its kind in
 * "Where are you?", and the kind picked there is the outlined card.
 */
function renderCards(): void {
  $<HTMLDivElement>('cards').replaceChildren(
    ...KINDS.map(kind => {
      const waits = group(kind)
      const median = quantileCI(waits, 0.5)
      const {label, from} = CARDS[kind]
      const value = median
        ? el(
            'span',
            'value',
            String(median.value),
            el('small', '', median.value === 1 ? 'day' : 'days'),
          )
        : el('span', 'value none', '—')
      const mine = kind === chosenKind()
      const card = el(
        'button',
        mine ? 'card mine' : 'card',
        el('span', 'part', el('span', 'kind', label), el('span', 'from', from)),
        el(
          'span',
          'part',
          value,
          el(
            'span',
            'range',
            median ? `likely ${median.lo}–${median.hi}` : 'too few cases',
          ),
          el('span', 'count', `${waits.length} cases`),
        ),
      )
      card.type = 'button'
      card.setAttribute('aria-pressed', String(mine))
      card.setAttribute(
        'aria-label',
        median
          ? `${KIND_LABELS[kind]}: median ${median.value} days ${from}, 95% range ${median.lo} to ${median.hi}, ${waits.length} cases`
          : `${KIND_LABELS[kind]}: too few cases (${waits.length})`,
      )
      card.addEventListener('click', () => {
        $<HTMLSelectElement>('kind').value = kind
        renderCards()
        renderPosition()
        $<HTMLDivElement>('cards')
          .querySelector<HTMLButtonElement>('.mine')
          ?.focus()
      })
      return card
    }),
  )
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
  const meter = $<HTMLDivElement>('meter')
  meter.hidden = true
  const kind = chosenKind()
  // An upgraded case is compared from its upgrade, like its card.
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
  // "recent": approved in the window the counts line states
  out.textContent = upgraded
    ? `${waited} ${pct}% of ${waits.length} recent upgraded cases were approved within ${days} days of upgrading; half within ${median.value}.`
    : `${waited} ${pct}% of ${waits.length} recent comparable cases took ${days} days or less; half took ${median.value} or less.`
  // The share of recent cases approved within your wait, as a bar.
  meter.hidden = false
  meter.title = `${pct}% of recent cases`
  ;(meter.firstElementChild as HTMLElement).style.width = `${pct}%`
}

/** The selected type's case count (adds up to the cards') and when it was read. */
function renderSub(): void {
  const sub = $<HTMLParagraphElement>('sub')
  if (!stats || notice) {
    sub.textContent = notice
    return
  }
  const n = KINDS.reduce((sum, kind) => sum + group(kind).length, 0)
  const updated = stats.readAt ? updatedET(stats.readAt) : 'not yet'
  sub.replaceChildren(
    el('span', '', `${n} cases approved in the last ${stats.windowDays} days`),
    el('span', '', `Updated ${updated}`),
  )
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

const item = (...children: (Node | string)[]): HTMLLIElement =>
  el('li', '', ...children)

/** "r/f1visa", or the thread's title where two threads share a subreddit. */
function threadName(
  t: InfoRsp['threads'][number],
  all: InfoRsp['threads'],
): string {
  return all.filter(u => u.subreddit === t.subreddit).length > 1
    ? t.title
    : `r/${t.subreddit}`
}

function renderInfo(): void {
  $<HTMLSpanElement>('window').textContent = String(stats?.windowDays ?? 60)
  $<HTMLSpanElement>('min-n').textContent = String(MIN_N)
  const announcement = $<HTMLParagraphElement>('announcement')
  announcement.textContent = info?.announcement ?? ''
  announcement.hidden = !info?.announcement
  const links = $<HTMLUListElement>('links')
  links.replaceChildren(
    ...(info?.links ?? []).map(l => item(link(l.label, l.url))),
  )
  links.hidden = !info?.links.length
  $<HTMLDivElement>('news').hidden = announcement.hidden && links.hidden
  // The megathreads read (none where the app doesn't read: getInfo returns no
  // threads there): a card with how to add yours, or one line when short of
  // room (fitInfo picks).
  const threads = info?.threads ?? []
  $<HTMLUListElement>('threads').replaceChildren(
    ...threads.map(t =>
      item(
        el('span', 'sub-name', `r/${t.subreddit}`),
        ' ',
        link(t.title, t.url),
      ),
    ),
  )
  const source = $<HTMLParagraphElement>('source')
  const named: (Node | string)[] = []
  threads.forEach((t, i) => {
    if (i > 0) named.push(i === threads.length - 1 ? ' and ' : ', ')
    const a = link(threadName(t, threads), t.url)
    a.title = t.title
    named.push(a)
  })
  source.replaceChildren(
    'From the top-level comments in the ',
    ...named,
    threads.length > 1 ? ' megathreads' : ' megathread',
    ', read daily. Post yours there and edit it once approved.',
  )
}

/**
 * Info shows all it has when that fits the post's 512 px. When an announcement
 * makes it too tall, "Add your timeline" drops the template's text and guide
 * (its Copy template button stays), then shrinks to one line; past that, only
 * Info's content scrolls, while the title and footer stay in view.
 */
function fitInfo(): void {
  const section = $<HTMLElement>('info')
  const contribute = $<HTMLDivElement>('contribute')
  const source = $<HTMLParagraphElement>('source')
  const template = $<HTMLPreElement>('template')
  const guide = $<HTMLParagraphElement>('guide')
  const threads = !!info?.threads.length
  section.style.maxHeight = ''
  contribute.hidden = !threads
  template.hidden = false
  guide.hidden = false
  source.hidden = true
  if (view !== 'info') return
  const over = () => document.documentElement.scrollHeight - window.innerHeight
  // kept when copying failed and it's selected for the visitor to copy
  if (over() > 0 && !showTemplate) {
    template.hidden = true
    guide.hidden = true
  }
  if (over() > 0 && threads && !showTemplate) {
    contribute.hidden = true
    source.hidden = false
  }
  const left = over()
  // one more pixel: layout heights have fractions that scrollHeight rounds up
  if (left > 0)
    section.style.maxHeight = `${Math.max(section.clientHeight - left - 1, 120)}px`
}

function render(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.seg button'))
    b.setAttribute('aria-selected', String(b.dataset.type === type))
  const open = view === 'info'
  const toggle = $<HTMLButtonElement>('info-toggle')
  toggle.setAttribute('aria-expanded', String(open))
  $<HTMLSpanElement>('info-label').textContent = open ? 'Close' : 'Info'
  $<HTMLDivElement>('numbers').hidden = open
  $<HTMLElement>('info').hidden = !open
  renderSub()
  renderCards()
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

/** The moderators' announcement and links, and the threads read. */
async function loadInfo(): Promise<void> {
  try {
    const rsp = await fetch(`/${Endpoint.GetInfo}`)
    if (!rsp.ok) return
    info = (await rsp.json()) as InfoRsp
  } catch {
    return
  }
  renderInfo()
  fitInfo()
}

/**
 * Copy the template: the clipboard API where the post's frame allows it, else
 * the older copy command; failing both, show it (even if Info must scroll) and
 * select it for the visitor to copy.
 */
async function copyTemplate(): Promise<void> {
  const text = TEMPLATE_LINES.join('\n\n')
  let copied = false
  try {
    await navigator.clipboard.writeText(text)
    copied = true
  } catch {
    const area = el('textarea', '')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    area.setSelectionRange(0, text.length) // iOS selects nothing otherwise
    try {
      copied = document.execCommand('copy')
    } catch {}
    area.remove()
  }
  const button = $<HTMLButtonElement>('copy')
  if (!copied) {
    showTemplate = true
    fitInfo()
    const template = $<HTMLPreElement>('template')
    template.scrollIntoView({block: 'nearest'})
    window.getSelection()?.selectAllChildren(template)
  }
  button.textContent = copied ? 'Copied' : 'Selected'
  setTimeout(() => {
    button.textContent = 'Copy template'
  }, 2000)
}

$<HTMLPreElement>('template').textContent = TEMPLATE_LINES.join('\n')
$<HTMLButtonElement>('copy').addEventListener(
  'click',
  () => void copyTemplate(),
)
for (const b of document.querySelectorAll<HTMLButtonElement>('.seg button'))
  b.addEventListener('click', () => {
    type = b.dataset.type === 'STEM' ? 'STEM' : 'OPT'
    render()
  })
$<HTMLButtonElement>('info-toggle').addEventListener('click', () => {
  view = view === 'info' ? 'numbers' : 'info'
  render()
})
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && view === 'info') {
    view = 'numbers'
    render()
  }
})
$<HTMLInputElement>('filed').addEventListener('input', renderPosition)
$<HTMLSelectElement>('kind').addEventListener('change', () => {
  renderCards()
  renderPosition()
})
$<HTMLAnchorElement>('archive').addEventListener('click', e => {
  e.preventDefault()
  navigateTo($<HTMLAnchorElement>('archive').href)
})
window.addEventListener('resize', fitInfo)
void load()
void loadInfo()
