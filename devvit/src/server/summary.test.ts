import assert from 'node:assert/strict'
import {test} from 'node:test'
import {type SummaryRow, summarize, WAIT_WINDOW_DAYS} from './summary.ts'

const row = (fields: Partial<SummaryRow>): SummaryRow => ({
  normalized_type: 'OPT',
  premium_processing: false,
  pp_upgraded: null,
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
      row({premium_processing: true, pp_upgraded: true, days_to_approval: 70}),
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
  assert.deepEqual(waits('OPT', 'upgraded'), [70])
  assert.deepEqual(waits('STEM', 'standard'), [120])
  assert.equal(s.groups.length, 6)
})
