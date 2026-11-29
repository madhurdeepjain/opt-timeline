// Cases come from real comments that earlier parser versions got wrong.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  type ParsedFields,
  parseComment,
  parseDate,
  validateDates,
} from './parser.ts'

const at = (day: string): Date => new Date(`${day}T00:00:00Z`)

const DATE_CASES: [
  value: string,
  asOf: string,
  past: boolean,
  expected: string | null,
][] = [
  ['05/19/2026', '2026-06-01', true, '2026-05-19'],
  ['5/19', '2026-06-01', true, '2026-05-19'],
  ['05/19 (email); 05/21 (portal)', '2026-06-01', true, '2026-05-19'],
  ['7/9', '2026-07-20', true, '2026-07-09'],
  ['12/28', '2026-02-10', true, '2025-12-28'], // yearless across New Year
  ['2025/05/02', '2025-06-01', true, '2025-05-02'],
  ['2026-05-19', '2026-06-01', true, '2026-05-19'],
  ['May 31', '2026-06-10', true, '2026-05-31'],
  ['Mar. 15', '2026-04-01', true, '2026-03-15'],
  ['Oct 16th, 2025', '2025-11-01', true, '2025-10-16'],
  ['May 24th,2025', '2025-06-01', true, '2025-05-24'],
  ['Nov 27th 2025', '2025-12-01', true, '2025-11-27'],
  ['March 12,2026', '2026-04-01', true, '2026-03-12'],
  ['5 Nov, 2025', '2025-12-01', true, '2025-11-05'],
  ['13th Nov 2025', '2025-12-01', true, '2025-11-13'],
  ['10th Jan', '2026-01-12', true, '2026-01-10'], // edited-in January approval
  ['19th of May 2026', '2026-06-01', true, '2026-05-19'],
  ['20/Mar', '2026-04-01', true, '2026-03-20'],
  ['16 Oct 2025', '2025-11-01', true, '2025-10-16'],
  ['May 2026', '2026-06-01', true, '2026-05-01'], // month-year → 1st, not May 20
  ['Sept 3, 2025', '2025-10-01', true, '2025-09-03'],
  ['25/03/2026', '2026-04-01', true, '2026-03-25'], // DD/MM when MM/DD impossible
  ['06/05/2026', '2026-05-20', true, '2026-05-06'], // MM/DD in future → DD/MM
  ['05/06/2026', '2026-05-20', true, '2026-05-06'], // both past → MM/DD
  ['12/04/25', '2025-07-22', true, '2025-04-12'], // MM/DD future → DD/MM
  ['24th Dec 2026', '2026-02-26', true, '2025-12-24'], // year typo
  ['12/10/2026', '2026-07-18', true, '2025-12-10'], // year typo
  ['09/25/2027', '2026-09-25', true, '2026-09-25'], // year typo
  ['Scheduled (5/27/2026)', '2026-05-20', true, null], // future appointment, not done
  ['06/11/2026', '2026-06-11', true, '2026-06-11'],
  ['06/12/2026', '2026-06-11', true, '2026-06-12'], // +1 day timezone allowance
  ['08/01/2026', '2026-05-01', false, '2026-08-01'], // start date may be future
  ['July 7th', '2026-05-01', false, '2026-07-07'], // future-allowed yearless
  ['MM/DD/YYYY', '2026-05-01', true, null],
  ['N/A', '2026-05-01', true, null],
  ['TBD', '2026-05-01', true, null],
  ['may be next week', '2026-05-01', true, null],
  ['YES | 02/14/2026', '2026-03-01', true, '2026-02-14'],
  ['05 / 15 / 2025', '2025-06-01', true, '2025-05-15'],
  ['on 09/18/2026', '2026-09-20', true, '2026-09-18'],
  ['API update 6/19 morning', '2026-06-20', true, '2026-06-19'],
  ['31/02/2026', '2026-04-01', true, null], // impossible both ways
]

test('parseDate', () => {
  for (const [value, asOf, past, expected] of DATE_CASES)
    assert.equal(
      parseDate(value, at(asOf), past),
      expected,
      `${value} as of ${asOf}`,
    )
})

function parse(
  body: string,
  asOf: string,
): ParsedFields & {days_to_approval: number | null} {
  const r = validateDates(parseComment(body, at(asOf)), at(asOf))
  assert.ok(r)
  return r
}

test('rich-text value on the next line', () => {
  const r = parse(
    '* **Type:** Initial POST‑COMPLETION OPT\n* **Date Applied:** 03/02/2026\n' +
      '* **Date Approved:** \n\n05/21/2026\n\n* **Date Card Produced:** \n\n05/28/2026',
    '2026-06-01',
  )
  assert.deepEqual(
    [r.date_applied, r.date_approved, r.date_card_produced],
    ['2026-03-02', '2026-05-21', '2026-05-28'],
  )
})

test('flattened template', () => {
  const r = parse(
    'Type: Initial POST‑COMPLETION OPT Premium Processing: NO Date Applied:  03/13/2026 ' +
      'Request for Initial Evidence (RFIE): N/A Biometrics Requested: 03/20/2026',
    '2026-04-01',
  )
  assert.deepEqual(
    [
      r.normalized_type,
      r.premium_processing,
      r.date_applied,
      r.rfie_date,
      r.biometrics_requested_date,
    ],
    ['OPT', false, '2026-03-13', null, '2026-03-20'],
  )
})

test('bare keys and typos', () => {
  const r = parse(
    'Type: Initial POST OPT\n\nData Applied: 13th Nov 2025\n\nApproved: Jan 10th',
    '2026-01-12',
  )
  assert.deepEqual(
    [r.date_applied, r.date_approved, r.days_to_approval],
    ['2025-11-13', '2026-01-10', 58],
  )
})

test('mistyped approval year', () => {
  const r = parse(
    'Type: Initial POST OPT\nDate Applied: 13th Nov 2025\nDate approved: 10th Jan 2025',
    '2026-01-12',
  )
  assert.equal(r.date_approved, '2026-01-10')
})

test('a denial is not an approval', () => {
  const r = parse(
    'Type: OPT\nDate Applied: 03/01/2026\nDate Approved: DENIED ON MAY 13TH, 2026',
    '2026-05-20',
  )
  assert.equal(r.date_approved, null)
})

test('prose is not a date field', () => {
  const r = parse(
    'Type: OPT\nDate Applied: 03/01/2026\napproval without premium? I applied on March 7th.',
    '2026-05-20',
  )
  assert.equal(r.date_approved, null)
})

test('upgrade with a yearless date', () => {
  const r = parse(
    'Premium Processing: YES (upgraded on 05/08)\nDate Applied: 03/04/2026',
    '2026-05-20',
  )
  assert.deepEqual([r.pp_upgraded, r.pp_upgrade_date], [true, '2026-05-08'])
})

test('byte-order marks before a label are ignored', () => {
  const r = parse(
    'Timeline  \n﻿﻿Type:   \nSTEM OPT EXTENSION  \nDate Applied: 03/04/2026',
    '2026-05-20',
  )
  assert.deepEqual([r.type, r.normalized_type], ['STEM OPT EXTENSION', 'STEM'])
})

test('a year-typo shift onto Feb 29 of a non-leap year is dropped, not stored', () => {
  const r = validateDates(
    {
      ...parseComment('', at('2025-03-10')),
      date_applied: '2025-02-01',
      date_approved: '2024-02-29',
    },
    at('2025-03-10'),
  )
  assert.equal(r?.date_approved, null)
})

test('CRLF and Unicode line separators split lines the way Python did', () => {
  const r = parse(
    'Type: OPT\r\n- Date Applied: 05/19/2026\r\n- Date Approved: 06/10/2026\r\n- Country of Citizenship: India',
    '2026-07-01',
  )
  assert.deepEqual(
    [r.type, r.date_applied, r.date_approved, r.country_of_citizenship],
    ['OPT', '2026-05-19', '2026-06-10', 'India'],
  )
})
