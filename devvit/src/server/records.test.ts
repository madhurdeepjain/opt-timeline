import assert from 'node:assert/strict'
import {test} from 'node:test'
import {emptyFields} from './parser.ts'
import {
  buildRecord,
  type CommentLike,
  lastSeenFor,
  mergeByAuthor,
  type PostRecord,
} from './records.ts'

function post(
  id: string,
  created: string,
  fields: Partial<PostRecord> = {},
): PostRecord {
  return {
    ...emptyFields(),
    days_to_approval: null,
    days_to_card: null,
    comment_id: id,
    created_utc: created,
    last_seen_utc: created,
    subreddit: 'f1visa',
    permalink: `https://www.reddit.com/r/f1visa/comments/x/_/${id}/`,
    author_id: 't2_a',
    body_hash: '',
    normalized_type: 'OPT',
    ...fields,
  }
}

test('a status update joins its application', () => {
  const out = mergeByAuthor([
    post('1', '2026-04-01T00:00:00.000Z', {date_applied: '2026-02-18'}),
    post('2', '2026-06-19T00:00:00.000Z', {date_approved: '2026-06-19'}),
  ])
  assert.equal(out.length, 1)
  assert.deepEqual(
    [out[0]?.comment_id, out[0]?.date_applied, out[0]?.days_to_approval],
    ['2', '2026-02-18', 121],
  )
})

test('receipt vs filing day is the same application', () => {
  const out = mergeByAuthor([
    post('1', '2026-04-01T00:00:00.000Z', {date_applied: '2026-03-16'}),
    post('2', '2026-05-10T00:00:00.000Z', {
      date_applied: '2026-03-17',
      date_approved: '2026-05-10',
    }),
  ])
  assert.equal(out.length, 1)
})

test('different applications stay apart', () => {
  const out = mergeByAuthor([
    post('1', '2025-04-01T00:00:00.000Z', {
      date_applied: '2025-03-01',
      date_approved: '2025-03-30',
    }),
    post('2', '2026-02-01T00:00:00.000Z', {
      normalized_type: 'STEM',
      date_applied: '2026-01-15',
    }),
    post('3', '2025-06-01T00:00:00.000Z', {date_applied: '2025-05-20'}),
  ])
  assert.equal(out.length, 3)
})

test('different authors never merge, and merged rows carry no author id', () => {
  const out = mergeByAuthor([
    post('1', '2026-04-01T00:00:00.000Z', {date_applied: '2026-03-16'}),
    post('2', '2026-04-02T00:00:00.000Z', {
      date_applied: '2026-03-16',
      author_id: 't2_b',
    }),
  ])
  assert.equal(out.length, 2)
  for (const r of out) assert.ok(!('author_id' in r) && !('body_hash' in r))
})

test('no comment text leaves the app', () => {
  const [r] = mergeByAuthor([
    post('1', '2026-04-01T00:00:00.000Z', {
      date_applied: '2026-03-16',
      type: 'Initial POST-COMPLETION OPT (my school is slow)',
      biometrics_location: 'ASC near my apartment',
    }),
  ])
  assert.deepEqual(
    [r?.type, r?.biometrics_location, r?.normalized_type],
    [null, null, 'OPT'],
  )
})

function comment(fields: Partial<CommentLike> = {}): CommentLike {
  return {
    id: 't1_abc',
    authorId: 't2_a',
    authorName: 'someone',
    body: 'Type: OPT\nDate Applied: 12/28\nDate Approved: 3/1',
    createdAt: new Date('2025-01-15T00:00:00Z'),
    edited: false,
    removed: false,
    permalink: '/r/USCIS/comments/x/_/abc/',
    ...fields,
  }
}

test('deleted, removed and bot comments are not records', () => {
  const now = new Date('2026-11-28T00:00:00Z')
  assert.equal(
    buildRecord(comment({body: '[deleted]'}), 'USCIS', undefined, now),
    null,
  )
  assert.equal(
    buildRecord(
      comment({authorName: '[deleted]', authorId: undefined}),
      'USCIS',
      undefined,
      now,
    ),
    null,
  )
  assert.equal(
    buildRecord(comment({removed: true}), 'USCIS', undefined, now),
    null,
  )
  assert.equal(
    buildRecord(
      comment({authorName: 'AutoModerator'}),
      'USCIS',
      undefined,
      now,
    ),
    null,
  )
})

test('an edited comment never seen before is dated within the edit window', () => {
  const now = new Date('2026-11-28T00:00:00Z')
  const c = comment({edited: true})
  const asOf = lastSeenFor(c, 'h', undefined, now)
  assert.equal(asOf.toISOString().slice(0, 10), '2025-07-14') // created + 180 days
  // So "12/28" stays in 2024 and "3/1" in 2025, instead of jumping a year.
  const r = buildRecord(c, 'USCIS', undefined, now)
  assert.deepEqual(
    [r?.date_applied, r?.date_approved],
    ['2024-12-28', '2025-03-01'],
  )
})

test('unchanged text keeps its recorded time; changed text is dated now', () => {
  const now = new Date('2026-11-28T00:00:00Z')
  const c = comment({edited: true})
  const r = buildRecord(c, 'USCIS', undefined, now)
  assert.ok(r)
  const known = {
    body_hash: r.body_hash,
    last_seen_utc: '2025-03-02T00:00:00.000Z',
  }
  assert.equal(
    lastSeenFor(c, r.body_hash, known, now).toISOString(),
    known.last_seen_utc,
  )
  assert.equal(lastSeenFor(c, 'other', known, now), now)
})

test('the seed matches text that Devvit hands over HTML-escaped', () => {
  const now = new Date('2026-11-28T00:00:00Z')
  const raw = buildRecord(
    comment({edited: true, body: 'Date Applied: 12/28 <PP>'}),
    'USCIS',
    undefined,
    now,
  )
  assert.ok(raw)
  const seed = {
    body_hash: raw.body_hash,
    last_seen_utc: '2025-03-02T00:00:00.000Z',
    seed: true,
  }
  const escaped = comment({
    edited: true,
    body: 'Date Applied: 12/28 &lt;PP&gt;',
  })
  assert.equal(
    lastSeenFor(escaped, 'x', seed, now).toISOString(),
    seed.last_seen_utc,
  )
})
