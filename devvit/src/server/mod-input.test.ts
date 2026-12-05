import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  formatLinks,
  MAX_ANNOUNCEMENT,
  MAX_LINKS,
  parseAnnouncement,
  parseLinks,
  parsePostRef,
} from './mod-input.ts'

test('parsePostRef takes full links, short links and ids', () => {
  for (const input of [
    'https://www.reddit.com/r/f1visa/comments/1r6p9k0/springsummer_2026_opt_timeline/',
    'https://old.reddit.com/r/f1visa/comments/1R6P9K0/x/?utm_source=share',
    'reddit.com/r/f1visa/comments/1r6p9k0',
    'https://redd.it/1r6p9k0',
    't3_1r6p9k0',
    ' 1r6p9k0 ',
  ])
    assert.deepEqual(parsePostRef(input), {ok: 't3_1r6p9k0'}, input)
})

test('parsePostRef explains share links and rejects other text', () => {
  const share = parsePostRef('https://www.reddit.com/r/f1visa/s/LB22JD9yLu')
  assert.ok('error' in share && /share link/.test(share.error))
  assert.ok('error' in parsePostRef('the spring thread'))
  assert.ok('error' in parsePostRef('https://example.com/page'))
})

test('parseAnnouncement trims and limits the length', () => {
  assert.deepEqual(parseAnnouncement('  New thread is up!\r\nPost there. '), {
    ok: 'New thread is up!\nPost there.',
  })
  assert.deepEqual(parseAnnouncement(undefined), {ok: ''})
  assert.ok('error' in parseAnnouncement('x'.repeat(MAX_ANNOUNCEMENT + 1)))
})

test('parseLinks reads "Title | https://…" lines and bare links', () => {
  const r = parseLinks(
    'USCIS case status | https://egov.uscis.gov/\n\n  https://www.uscis.gov/i-765  \nRules|https://www.reddit.com/r/f1visa/wiki/rules',
  )
  assert.deepEqual(r, {
    ok: [
      {label: 'USCIS case status', url: 'https://egov.uscis.gov/'},
      {label: 'uscis.gov/i-765', url: 'https://www.uscis.gov/i-765'},
      {label: 'Rules', url: 'https://www.reddit.com/r/f1visa/wiki/rules'},
    ],
  })
  assert.deepEqual(parseLinks(''), {ok: []})
})

test('parseLinks rejects non-https links, long titles and too many links', () => {
  assert.ok('error' in parseLinks('Site | http://example.com'))
  assert.ok('error' in parseLinks('Site | javascript:alert(1)'))
  assert.ok('error' in parseLinks('just a title'))
  assert.ok('error' in parseLinks(`${'x'.repeat(61)} | https://example.com`))
  const many = Array.from(
    {length: MAX_LINKS + 1},
    (_, i) => `L${i} | https://example.com/${i}`,
  ).join('\n')
  assert.ok('error' in parseLinks(many))
})

test('formatLinks round-trips through parseLinks', () => {
  const links = [
    {label: 'USCIS case status', url: 'https://egov.uscis.gov/'},
    {label: 'Rules', url: 'https://www.reddit.com/r/f1visa/wiki/rules'},
  ]
  assert.deepEqual(parseLinks(formatLinks(links)), {ok: links})
})
