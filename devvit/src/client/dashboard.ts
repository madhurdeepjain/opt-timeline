// The in-Reddit dashboard post. The numbers view: a type switch, a card per
// processing kind (median wait, its likely range, case count), the pace line and
// "where are you". The Info view (the title's Info button): the moderators'
// announcement and links, a form that writes the visitor's timeline comment to
// copy (sharing its choices with the numbers view), the megathreads read and how
// to read the numbers. Everything shown comes from the app's /api/stats
// (aggregate numbers only) and /api/info; the dates a visitor types stay in this
// page and are never sent.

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

const $ = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T
let stats: StatsRsp | undefined
/** Shown above the cards instead of the counts when there are no numbers to show. */
let notice = 'Loading…'
let type: WaitGroup['type'] = 'OPT'
let view: 'numbers' | 'info' = 'numbers'
let info: InfoRsp | undefined
/** The processing kind chosen: in "Where are you?", by a card, or in Info's comment. */
let kind: Kind = 'standard'
/**
 * The visitor's own dates (ISO, or '' when not given), shared by "Where are
 * you?" (its date is the upgrade's for an upgraded case, the filing's otherwise)
 * and Info's comment. They stay in this page.
 */
const dates = {applied: '', upgraded: '', approved: ''}
/** Copying failed, so Info shows the comment as text, selected (fitInfo). */
let showComment = false

function group(kind: Kind): number[] {
  return (
    stats?.groups.find(g => g.type === type && g.kind === kind)?.waits ?? []
  )
}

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
    ...KINDS.map(k => {
      const waits = group(k)
      const median = quantileCI(waits, 0.5)
      const {label, from} = CARDS[k]
      const value = median
        ? el(
            'span',
            'value',
            String(median.value),
            el('small', '', median.value === 1 ? 'day' : 'days'),
          )
        : el('span', 'value none', '—')
      const mine = k === kind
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
          ? `${KIND_LABELS[k]}: median ${median.value} days ${from}, 95% range ${median.lo} to ${median.hi}, ${waits.length} cases`
          : `${KIND_LABELS[k]}: too few cases (${waits.length})`,
      )
      card.addEventListener('click', () => {
        kind = k
        update()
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
  // An upgraded case is compared from its upgrade, like its card.
  const upgraded = kind === 'upgraded'
  $<HTMLSpanElement>('filed-label').textContent = upgraded
    ? 'Upgraded on'
    : 'Filed on'
  const from = upgraded ? dates.upgraded : dates.applied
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
 * makes it too tall, the first layout that fits: without "Reading the numbers"
 * (the comment form matters more), then with it but "Add your timeline" cut to
 * one line; past that, only Info's content scrolls, while the title and footer
 * stay in view.
 */
function fitInfo(): void {
  const section = $<HTMLElement>('info')
  const contribute = $<HTMLDivElement>('contribute')
  const source = $<HTMLParagraphElement>('source')
  const reading = $<HTMLDivElement>('reading')
  const upgradedOn = $<HTMLInputElement>('c-upgraded')
  const threads = !!info?.threads.length
  const show = (withReading: boolean, withForm: boolean) => {
    reading.hidden = !withReading
    contribute.hidden = !threads || !withForm
    source.hidden = !threads || withForm
  }
  section.style.maxHeight = ''
  show(true, true)
  if (view !== 'info') return
  const over = () => document.documentElement.scrollHeight - window.innerHeight
  // Measured with the upgrade date shown, so picking "Upgraded on" never
  // changes the layout under the visitor's finger.
  upgradedOn.hidden = false
  const layouts: [boolean, boolean][] = [
    [true, true],
    [false, true],
    ...(showComment ? [] : [[true, false] as [boolean, boolean]]),
  ]
  for (const [withReading, withForm] of layouts) {
    show(withReading, withForm)
    if (over() <= 0) break
  }
  upgradedOn.hidden = kind !== 'upgraded'
  const left = over()
  // one more pixel: layout heights have fractions that scrollHeight rounds up
  if (left > 0)
    section.style.maxHeight = `${Math.max(section.clientHeight - left - 1, 120)}px`
}

/** MM/DD/YYYY, the format the megathreads ask for; the placeholder when not given. */
function usDate(iso: string): string {
  return iso
    ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`
    : 'MM/DD/YYYY'
}

/**
 * The visitor's timeline as a megathread comment, from Info's form. Every
 * value parses as meant (parseComment): no approval yet is "Pending", a date not
 * given is "MM/DD/YYYY" (no date). Blank lines keep the fields apart in Reddit's
 * markdown editor too.
 */
function commentText(): string {
  const pp =
    kind === 'upgraded'
      ? `Upgraded on ${usDate(dates.upgraded)}`
      : kind === 'premium'
        ? 'Yes'
        : 'No'
  return [
    `Type: ${type === 'STEM' ? 'STEM OPT' : 'Initial OPT'}`,
    `Premium Processing: ${pp}`,
    `Date Applied: ${usDate(dates.applied)}`,
    `Date Approved: ${dates.approved ? usDate(dates.approved) : 'Pending'}`,
  ].join('\n\n')
}

/** Shows the visitor's choices in every input that holds them, in both views. */
function syncInputs(): void {
  const set = (id: string, value: string) => {
    const input = $<HTMLInputElement | HTMLSelectElement>(id)
    if (input.value !== value) input.value = value
  }
  set('kind', kind)
  set('filed', kind === 'upgraded' ? dates.upgraded : dates.applied)
  set('c-type', type)
  set('c-kind', kind)
  set('c-upgraded', dates.upgraded)
  set('c-applied', dates.applied)
  set('c-approved', dates.approved)
  $<HTMLInputElement>('c-upgraded').hidden = kind !== 'upgraded'
  if (showComment) $<HTMLPreElement>('comment').textContent = commentText()
}

/** After a choice in either view: the inputs, the outlined card and "Where are you?". */
function update(): void {
  syncInputs()
  renderCards()
  renderPosition()
}

function render(): void {
  syncInputs()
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
 * Copy the comment: the clipboard API where the post's frame allows it, else
 * the older copy command; failing both, show it as text (even if Info must
 * scroll) and select it for the visitor to copy.
 */
async function copyComment(): Promise<void> {
  const text = commentText()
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
    showComment = true
    const comment = $<HTMLPreElement>('comment')
    comment.textContent = text
    comment.hidden = false
    fitInfo()
    comment.scrollIntoView({block: 'nearest'})
    window.getSelection()?.selectAllChildren(comment)
  }
  button.textContent = copied ? 'Copied' : 'Selected'
  setTimeout(() => {
    button.textContent = 'Copy comment'
  }, 2000)
}

$<HTMLButtonElement>('copy').addEventListener('click', () => void copyComment())
// No dates after today (the visitor's own day).
{
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  for (const id of ['filed', 'c-upgraded', 'c-applied', 'c-approved'])
    $<HTMLInputElement>(id).max = today
}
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
$<HTMLInputElement>('filed').addEventListener('input', () => {
  dates[kind === 'upgraded' ? 'upgraded' : 'applied'] =
    $<HTMLInputElement>('filed').value
  update()
})
for (const id of ['kind', 'c-kind'])
  $<HTMLSelectElement>(id).addEventListener('change', () => {
    kind = $<HTMLSelectElement>(id).value as Kind
    update()
  })
$<HTMLSelectElement>('c-type').addEventListener('change', () => {
  type = $<HTMLSelectElement>('c-type').value === 'STEM' ? 'STEM' : 'OPT'
  render()
})
for (const [id, key] of [
  ['c-applied', 'applied'],
  ['c-upgraded', 'upgraded'],
  ['c-approved', 'approved'],
] as const)
  $<HTMLInputElement>(id).addEventListener('input', () => {
    dates[key] = $<HTMLInputElement>(id).value
    update()
  })
$<HTMLAnchorElement>('archive').addEventListener('click', e => {
  e.preventDefault()
  navigateTo($<HTMLAnchorElement>('archive').href)
})
window.addEventListener('resize', fitInfo)
void load()
void loadInfo()
