import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  PACE_MIN_DAYS,
  pace,
  type SummaryRow,
  summarize,
  WAIT_WINDOW_DAYS,
} from './summary.ts'

const row = (fields: Partial<SummaryRow>): SummaryRow => ({
  normalized_type: 'OPT',
  premium_processing: false,
  pp_upgraded: null,
  pp_upgrade_date: null,
  date_applied: '2026-08-03',
  date_approved: '2026-11-01',
  days_to_approval: 90,
  ...fields,
})

test('groups recent approvals by type and processing, sorted', () => {
  const s = summarize(
    [
      row({days_to_approval: 100}),
      row({days_to_approval: 80}),
      row({premium_processing: true, days_to_approval: 30}),
      row({
        premium_processing: true,
        pp_upgraded: true,
        pp_upgrade_date: '2026-10-11', // 21 days before approval
        days_to_approval: 70,
      }),
      row({normalized_type: 'STEM', days_to_approval: 120}),
      row({date_approved: '2026-08-01'}), // outside the 60-day window
      row({date_approved: null, days_to_approval: null}), // pending
    ],
    '2026-11-28T06:00:00.000Z',
  )
  const waits = (type: string, kind: string) =>
    s.groups.find(g => g.type === type && g.kind === kind)?.waits
  assert.equal(s.windowDays, WAIT_WINDOW_DAYS)
  assert.equal(s.recent, 5)
  assert.deepEqual(waits('OPT', 'standard'), [80, 100])
  assert.deepEqual(waits('OPT', 'premium'), [30])
  assert.deepEqual(waits('OPT', 'upgraded'), [21])
  assert.deepEqual(waits('STEM', 'standard'), [120])
  assert.equal(s.groups.length, 6)
})

/** n standard OPT approvals, one a day back from `last`, each filed `wait` days earlier. */
function daily(n: number, last: string, wait = 200): SummaryRow[] {
  return Array.from({length: n}, (_, i) => {
    const approved = new Date(`${last}T12:00:00Z`)
    approved.setUTCDate(approved.getUTCDate() - i)
    const applied = new Date(approved)
    applied.setUTCDate(applied.getUTCDate() - wait)
    return row({
      date_applied: applied.toISOString().slice(0, 10),
      date_approved: approved.toISOString().slice(0, 10),
      days_to_approval: wait,
    })
  })
}

test('pace: median filing date of the latest standard approvals', () => {
  // 30 approvals, one a day to Nov 28: the last 20 reach back past 14 days
  const p = pace(daily(30, '2026-11-28'), 'OPT', '2026-11-28')
  assert.deepEqual(p, {
    type: 'OPT',
    since: '2026-11-09', // the 20th most recent approval
    n: 20,
    filedAround: '2026-05-02', // filed Apr 23 … May 12 → the 10th of 20
  })
})

test('pace: at least the last 14 days, even with more than 20 cases', () => {
  const rows = [...daily(30, '2026-11-28'), ...daily(30, '2026-11-28')]
  const p = pace(rows, 'OPT', '2026-11-28')
  assert.equal(p?.since, '2026-11-14')
  assert.equal(p?.n, 2 * (PACE_MIN_DAYS + 1))
})

test('pace: none below 20 cases, and only standard cases of the type count', () => {
  const rows = [
    ...daily(19, '2026-11-28'),
    row({premium_processing: true, date_approved: '2026-11-27'}),
    row({normalized_type: 'STEM', date_approved: '2026-11-27'}),
    row({date_applied: null, date_approved: '2026-11-27'}),
  ]
  assert.equal(pace(rows, 'OPT', '2026-11-28'), null)
  assert.deepEqual(summarize(rows, '2026-11-28T06:00:00.000Z').pace, [])
})

test('upgraded cases count from the upgrade; without an upgrade date they are left out', () => {
  const s = summarize(
    [
      row({
        premium_processing: true,
        pp_upgraded: true,
        pp_upgrade_date: '2026-10-20',
        date_approved: '2026-11-10',
        days_to_approval: 150, // from filing
      }),
      row({premium_processing: true, pp_upgraded: true, days_to_approval: 120}),
      row({premium_processing: true, days_to_approval: 30}), // from the start: from filing
    ],
    '2026-11-28T06:00:00.000Z',
  )
  const waits = (kind: string) =>
    s.groups.find(g => g.type === 'OPT' && g.kind === kind)?.waits
  assert.deepEqual(waits('upgraded'), [21])
  assert.deepEqual(waits('premium'), [30])
})
