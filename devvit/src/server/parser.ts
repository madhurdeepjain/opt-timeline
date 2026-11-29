// Parse OPT timeline template fields from Reddit comment bodies.
//
// Ported line by line from the project's earlier Python parser (git history:
// scraper/src/reddit_opt_scraper/parser.py); on all 5,888 stored comments the
// two gave identical results. Python's str.strip() and regex semantics are
// kept on purpose (see trim, strip, matchStart). Check every change against
// the whole corpus, not just the new case: each parser fix has shifted others.
//
// Dates are ISO `YYYY-MM-DD` strings; date arithmetic uses UTC day numbers.

export type ParsedFields = {
  type: string | null
  normalized_type: 'OPT' | 'STEM' | null
  premium_processing: boolean | null
  pp_upgraded: boolean | null
  pp_upgrade_date: string | null
  date_applied: string | null
  employment_start_date: string | null
  rfie_date: string | null
  biometrics_requested_date: string | null
  biometrics_completed_date: string | null
  biometrics_location: string | null
  noid: boolean | null
  noid_date: string | null
  date_approved: string | null
  date_card_produced: string | null
  date_card_shipped: string | null
  date_card_received: string | null
  country_of_citizenship: string | null
  ban_status: 'restricted' | 'non_restricted' | null
  service_center: string | null
  graduation_date: string | null
  a_number_date: string | null
}

export type Derived = {
  days_to_approval: number | null
  days_to_card: number | null
}

// ── Python string helpers ─────────────────────────────────────────────────────

/** Python's str.strip(chars). */
function strip(s: string, chars: string): string {
  let a = 0
  let b = s.length
  while (a < b && chars.includes(s[a] as string)) a++
  while (b > a && chars.includes(s[b - 1] as string)) b--
  return s.slice(a, b)
}

// Python's str.isspace() set. JS trim() also strips U+FEFF (which Python keeps)
// and skips \x1c-\x1f and \x85 (which Python strips).
const PY_WS =
  '\t\n\v\f\r\x1c\x1d\x1e\x1f \x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005' +
  '\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000'

/** Python's str.strip() with no arguments. */
const trim = (s: string): string => strip(s, PY_WS)

const escapeRe = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

/** Python's `pattern.match(s)`: a match anchored at the start of `s`. */
function matchStart(re: RegExp, s: string): RegExpExecArray | null {
  const anchored = new RegExp(`^(?:${re.source})`, re.flags.replace('g', ''))
  return anchored.exec(s)
}

// ── Null/empty sentinel values ────────────────────────────────────────────────
const NULL_VALUES = new Set([
  '',
  '-',
  '--',
  'n/a',
  'na',
  'none',
  'tbd',
  'pending',
  'not yet',
  'not received',
  'n\\a',
  'still pending',
  'waiting',
  '?',
  'unknown',
  'in progress',
  'not applicable',
  'no date yet',
  'not yet received',
  'not yet approved',
])

// ── Dates ─────────────────────────────────────────────────────────────────────
const DAY_MS = 86_400_000

/** UTC day number of a valid date in 2020–2035, else null (Python's _mdy). */
function mdy(month: number, day: number, year: number): number | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const t = Date.UTC(year, month - 1, day)
  const d = new Date(t)
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  )
    return null
  return year >= 2020 && year <= 2035 ? t / DAY_MS : null
}

const dayOf = (at: Date): number => Math.floor(at.getTime() / DAY_MS)
const isoDay = (day: number): string =>
  new Date(day * DAY_MS).toISOString().slice(0, 10)
const yearOf = (day: number): number => new Date(day * DAY_MS).getUTCFullYear()

function isoToDay(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return isoDay(t / DAY_MS) === s ? t / DAY_MS : null
}

// Posters write dates every way imaginable: 05/19/2026, 5/19, 2026-05-19,
// 2026/05/19, May 19th, 2026, 19 May, 19th of May 2026, Mar. 4, 20/Mar, May 2026.
// Each pattern yields candidate (month, day, year?) readings in order of
// preference; parseDate takes the earliest match in the text and the first
// candidate that is a real date and fits the "must already have happened" bound.
const MON =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?' +
  '|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?'
const MONTH_NUM: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}
const ORD = '(?:st|nd|rd|th)?'
const YEAR = '(20\\d\\d)'

const P_YMD = /\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/
const P_NUMERIC = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/
const P_MON_DAY = new RegExp(
  `\\b${MON}\\s*(\\d{1,2})${ORD}(?!\\d)(?:\\s*,?\\s*${YEAR}\\b)?`,
  'i',
)
const P_DAY_MON = new RegExp(
  `\\b(\\d{1,2})${ORD}\\s*(?:of\\s+)?${MON}(?![a-z])(?:\\s*,?\\s*${YEAR}\\b)?`,
  'i',
)
const P_DAY_SLASH_MON = new RegExp(`\\b(\\d{1,2})[/-]${MON}(?![a-z])`, 'i')
const P_NUMERIC_NO_YEAR = /\b(\d{1,2})\/(\d{1,2})\b(?!\/)/
const P_MON_YEAR = new RegExp(`\\b${MON}\\s+${YEAR}\\b`, 'i')

// Normalise malformed slashes ("05 / 15 / 2025", "03//04/2026") before matching.
const SLASH_NORMALIZE = /\s*\/+\s*/g

// An explicit year this far past the comment's date is last year's date with the
// current year typed ("24th Dec 2026" written in Feb 2026). Closer than this it's
// a scheduled or mistyped future event, which can't have been reported as done.
const YEAR_TYPO_MIN_DAYS = 90

type Kind =
  | 'ymd'
  | 'numeric'
  | 'mon_day'
  | 'day_mon'
  | 'day_slash_mon'
  | 'numeric_no_year'
  | 'mon_year'
type Reading = [month: number, day: number, year: number | null]

const int = (s: string | undefined): number => Number.parseInt(s ?? '', 10)
const monthNum = (s: string | undefined): number =>
  MONTH_NUM[(s ?? '').slice(0, 3).toLowerCase()] ?? 0

/** (month, day, year-or-null) readings for a match, most likely first. */
function candidates(g: RegExpExecArray, kind: Kind): Reading[] {
  switch (kind) {
    case 'ymd':
      return [[int(g[2]), int(g[3]), int(g[1])]]
    case 'numeric': {
      const a = int(g[1])
      const b = int(g[2])
      let y = int(g[3])
      y = y < 100 ? y + 2000 : y
      // MM/DD first (the template's format); DD/MM when MM/DD is impossible or
      // when both readings are valid months (resolved by the past-date bound).
      return [
        [a, b, y],
        [b, a, y],
      ]
    }
    case 'mon_day':
      return [[monthNum(g[1]), int(g[2]), g[3] ? int(g[3]) : null]]
    case 'day_mon':
      return [[monthNum(g[2]), int(g[1]), g[3] ? int(g[3]) : null]]
    case 'day_slash_mon':
      return [[monthNum(g[2]), int(g[1]), null]]
    case 'numeric_no_year': {
      const a = int(g[1])
      const b = int(g[2])
      return [
        [a, b, null],
        [b, a, null],
      ]
    }
    case 'mon_year':
      return [[monthNum(g[1]), 1, int(g[2])]]
  }
}

const PATTERNS: [RegExp, Kind][] = [
  [P_YMD, 'ymd'],
  [P_NUMERIC, 'numeric'],
  [P_MON_DAY, 'mon_day'],
  [P_DAY_MON, 'day_mon'],
  [P_DAY_SLASH_MON, 'day_slash_mon'],
  [P_NUMERIC_NO_YEAR, 'numeric_no_year'],
]

/**
 * ISO YYYY-MM-DD or null. Accepts values like 'YES | 02/14/2026'.
 *
 * `asOf` is the last moment the text could describe: the comment's latest edit,
 * or its creation time if never edited. `past` marks events that must already
 * have happened by then (everything except start/graduation dates):
 * - a date without a year is the most recent such day on or before `asOf`;
 * - MM/DD is preferred, DD/MM used when MM/DD is impossible or in the future;
 * - an explicit year far in the future is read as the year before (a typo);
 * - a date that still lands in the future is rejected.
 */
export function parseDate(
  value: string,
  asOf: Date,
  past = true,
): string | null {
  if (!value) return null
  let v = trim(value)
  if (NULL_VALUES.has(v.toLowerCase())) return null
  v = v.replace(SLASH_NORMALIZE, '/')

  const ref = dayOf(asOf)
  // +1 day: the poster's local date can be ahead of UTC (up to UTC+14).
  const ceiling = ref + 1

  // The earliest date expression is the field's value ("05/19 (email); 05/21
  // (portal)" → 05/19). Later ones are usually notes about other events.
  let best: {start: number; m: RegExpExecArray; kind: Kind} | undefined
  for (const [pat, kind] of PATTERNS) {
    const m = pat.exec(v)
    if (m && (!best || m.index < best.start)) best = {start: m.index, m, kind}
  }
  let m: RegExpExecArray | null
  let kind: Kind
  if (best) {
    m = best.m
    kind = best.kind
  } else {
    m = P_MON_YEAR.exec(v) // "May 2026" → 1st of month
    kind = 'mon_year'
    if (!m) return null
  }
  const d = resolve(candidates(m, kind), ref, ceiling, past)
  return d === null ? null : isoDay(d)
}

function resolve(
  readings: Reading[],
  ref: number,
  ceiling: number,
  past: boolean,
): number | null {
  const refYear = yearOf(ref)
  for (const [month, day, year] of readings) {
    if (year === null) {
      // Yearless: nearest past occurrence (or, for future-allowed fields, the
      // occurrence closest to when it was written).
      const years = past
        ? [refYear, refYear - 1]
        : [refYear + 1, refYear, refYear - 1]
      let opts = years
        .map(y => mdy(month, day, y))
        .filter((d): d is number => d !== null)
      if (past) {
        opts = opts.filter(d => d <= ceiling)
        if (opts.length) return Math.max(...opts)
      } else if (opts.length) {
        // Python's min() keeps the first of equally close candidates.
        let bestD = opts[0] as number
        for (const d of opts)
          if (Math.abs(d - ref) < Math.abs(bestD - ref)) bestD = d
        return bestD
      }
      continue
    }
    const d = mdy(month, day, year)
    if (d !== null && (!past || d <= ceiling)) return d
  }
  if (past) {
    // Explicit year but every reading is in the future: last year's date typed
    // with this year, if it's far enough ahead not to be a scheduled event.
    for (const [month, day, year] of readings) {
      if (year === null) continue
      const d = mdy(month, day, year)
      if (d === null || d - ceiling < YEAR_TYPO_MIN_DAYS) continue
      const prev = mdy(month, day, year - 1)
      if (prev !== null && prev <= ceiling) return prev
    }
  }
  return null
}

export function parseBool(value: string): boolean | null {
  const v = trim(value).toLowerCase()
  if (['yes', 'y', 'true', '1'].includes(v)) return true
  if (['no', 'n', 'false', '0', 'nope'].includes(v)) return false
  return null
}

// ── Premium processing ────────────────────────────────────────────────────────
// Phrases that signal an upgrade from regular → PP after the initial application.
const PP_UPGRADE_RE = new RegExp(
  '\\b(?:' +
    'switch(?:ed)?\\s+to' +
    '|convert(?:ed)?\\s+to' +
    '|transfer(?:red)?\\s+to' +
    '|upgrade[d]?\\s+(?:to\\b|on\\b|later\\b)' +
    '|opted\\s+for' +
    '|applied\\s+pp' +
    '|added\\s+(?:on\\b|pp\\b|premium\\b)' +
    '|updated\\s+(?:on\\b|to\\b)' +
    '|pp\\s+on\\b' +
    ')',
  'i',
)
// Arrow upgrade: "no -> yes", "no → yes".
const PP_ARROW = /no\s*(?:->|→|=>)\s*yes/i
// Paren/bracket content (ASCII and full-width variants).
const PP_PAREN = /[（(]([^）)]*)[）)]/g
// Field names that indicate a multiline bleed from adjacent template fields.
const PP_OTHER_FIELDS =
  /\b(?:receipt|approved|card\s+(?:produced|shipped|delivered|received)|start\s+date)\b/i

/** Date in parentheses > date after an upgrade keyword > bare date (unless other field names bled in). */
function ppUpgradeDate(v: string, asOf: Date): string | null {
  for (const m of v.matchAll(PP_PAREN)) {
    const d = parseDate(m[1] ?? '', asOf)
    if (d) return d
  }
  const m = PP_UPGRADE_RE.exec(v)
  if (m) {
    const d = parseDate(v.slice(m.index), asOf)
    if (d) return d
  }
  if (!PP_OTHER_FIELDS.test(v)) return parseDate(v, asOf)
  return null
}

/** (premium_processing, pp_upgraded, pp_upgrade_date) from a PP field value. */
export function parsePremiumProcessing(
  value: string,
  asOf: Date,
): [boolean | null, boolean | null, string | null] {
  if (!value) return [null, null, null]
  const v = trim(value)
  if (NULL_VALUES.has(v.toLowerCase())) return [null, null, null]

  if (PP_ARROW.test(v)) return [true, true, ppUpgradeDate(v, asOf)]

  const boolStr = strip(v.replace(PP_PAREN, ''), ' ,.*-/\\')
  let ppBool = parseBool(boolStr)
  // Lenient: accept "yes" / "no" as a leading word even with trailing junk.
  if (ppBool === null) {
    const m = /^(yes|no|y|n)\b/i.exec(boolStr)
    if (m) ppBool = parseBool(m[1] ?? '')
  }

  if (ppBool === null) {
    // Keyword-only upgrade value: "Switched to PP on …", "Opted for Premium".
    if (PP_UPGRADE_RE.test(boolStr)) return [true, true, ppUpgradeDate(v, asOf)]
    // Date-only: nothing meaningful left after stripping slash-dates.
    const dateStripped = trim(
      boolStr.replace(/\b\d{1,2}[/-]\d{1,2}[/-](?:\d{2}|\d{4})\b/g, ''),
    )
    const d = parseDate(v, asOf)
    if (d && !dateStripped) return [true, null, d]
    if (boolStr.toLowerCase().startsWith('no')) return [false, null, null] // no / not / nope
    return [null, null, null]
  }

  if (ppBool) {
    const d = ppUpgradeDate(v, asOf)
    return d ? [true, true, d] : [true, null, null]
  }

  // "No" — look for upgrade signals in the full string.
  const mNo = /^(?:no|nope|n)\b/i.exec(v)
  const suffix = mNo ? v.slice(mNo[0].length) : v
  if (PP_UPGRADE_RE.test(v) || /\byes\b/i.test(suffix) || /\bpp\s*:/i.test(v))
    return [true, true, ppUpgradeDate(v, asOf)]
  return [false, null, null]
}

export function parseType(value: string): [string, 'OPT' | 'STEM'] {
  const raw = trim(value)
  return [raw, raw.toUpperCase().includes('STEM') ? 'STEM' : 'OPT']
}

// ── Citizenship ───────────────────────────────────────────────────────────────
// Posters often write ban-list status ("one of the 75 countries") instead of a
// nationality; that signal goes to ban_status so the country column stays clean.
const KNOWN_COUNTRIES = [
  'India',
  'Nepal',
  'Canada',
  'Brazil',
  'Ghana',
  'South Korea',
  'Vietnam',
  'China',
  'Colombia',
  'Indonesia',
  'Pakistan',
  'Singapore',
  'Bangladesh',
  'Cameroon',
  'Egypt',
  'Germany',
  'Luxembourg',
  'Mexico',
  'Myanmar',
  'New Zealand',
  'Senegal',
  'Turkey',
  'United Kingdom',
  'United States',
  'Philippines',
  'Thailand',
  'Japan',
  'Taiwan',
  'Hong Kong',
  'Malaysia',
  'Sri Lanka',
  'Iran',
  'Nigeria',
  'Kenya',
  'France',
  'Italy',
  'Spain',
  'Russia',
  'Ukraine',
  'Argentina',
  'Chile',
  'Peru',
  'Venezuela',
  'Saudi Arabia',
  'United Arab Emirates',
  'Israel',
  'Australia',
  'South Africa',
  'Ethiopia',
  'Morocco',
  'Jordan',
  'Lebanon',
  'Poland',
  'Netherlands',
  'Belgium',
  'Sweden',
  'Norway',
  'Denmark',
  'Finland',
  'Switzerland',
  'Austria',
  'Portugal',
  'Greece',
  'North Korea',
]

const DEMONYMS: [string, string][] = [
  ['indian', 'India'],
  ['brazilian', 'Brazil'],
  ['nepali', 'Nepal'],
  ['nepalese', 'Nepal'],
  ['np', 'Nepal'],
  ['uk', 'United Kingdom'],
  ['u.k.', 'United Kingdom'],
  ['us', 'United States'],
  ['u.s.', 'United States'],
  ['u.s.a.', 'United States'],
  ['usa', 'United States'],
  ['korean', 'South Korea'],
  ['korea', 'South Korea'],
  ['chinese', 'China'],
  ['mainland china', 'China'],
  ['vietnamese', 'Vietnam'],
  ['japanese', 'Japan'],
  ['thai', 'Thailand'],
  ['burmese', 'Myanmar'],
  ['singaporean', 'Singapore'],
  ['malaysian', 'Malaysia'],
  ['sri lankan', 'Sri Lanka'],
  ['filipino', 'Philippines'],
  ['filipina', 'Philippines'],
  ['pakistani', 'Pakistan'],
  ['bangladeshi', 'Bangladesh'],
  ['german', 'Germany'],
  ['french', 'France'],
  ['italian', 'Italy'],
  ['mexican', 'Mexico'],
  ['canadian', 'Canada'],
  ['australian', 'Australia'],
  ['british', 'United Kingdom'],
  ['indonesian', 'Indonesia'],
  ['colombian', 'Colombia'],
]
const DEMONYM_MAP = new Map(DEMONYMS)

const RESTRICTED_PHRASES = [
  '75 ban',
  '75 countries',
  '75 country',
  'among 75',
  'one of the 75',
  'one of 75',
  'partial ban',
  'east asia country',
  'restricted country',
]
const NON_RESTRICTED_PHRASES = [
  'non-restricted',
  'non restricted',
  'none of any banned',
  'none of the banned',
  'not banned',
  'unbanned',
]
// Countries on the June 2025 presidential proclamation (full ban + partial
// restriction) that r/f1visa posters call "the 75 countries".
const RESTRICTED_COUNTRIES = new Set([
  // Full ban
  'Afghanistan',
  'Myanmar',
  'Chad',
  'Republic of the Congo',
  'Equatorial Guinea',
  'Eritrea',
  'Haiti',
  'Iran',
  'Libya',
  'Somalia',
  'Sudan',
  'Yemen',
  // Partial restriction
  'Burundi',
  'Cuba',
  'Laos',
  'Sierra Leone',
  'Togo',
  'Turkmenistan',
  'Venezuela',
])
const CITZ_NOISE_CUTS = [
  '//',
  ';',
  'service center',
  'silent api',
  'start date',
  ' / ',
  '\n',
]

// Longest first, so "North Korea" wins over "Korea" (stable, like Python's sort).
const COUNTRIES_BY_LEN = [...KNOWN_COUNTRIES].sort(
  (a, b) => b.length - a.length,
)
const DEMONYMS_BY_LEN = [...DEMONYMS].sort((a, b) => b[0].length - a[0].length)
const wordRe = (s: string): RegExp => new RegExp(`\\b${escapeRe(s)}\\b`)
const COUNTRY_RES = COUNTRIES_BY_LEN.map(
  c => [wordRe(c.toLowerCase()), c] as const,
)
const DEMONYM_RES = DEMONYMS_BY_LEN.map(([d, c]) => [wordRe(d), c] as const)

type Ban = 'restricted' | 'non_restricted'

function normalizeCitizenship(raw: string): [string | null, Ban | null] {
  if (!raw) return [null, null]
  let v = trim(raw).toLowerCase()
  v = v.replace(/^[\\/\-\s.|*]+/, '')
  for (const cut of CITZ_NOISE_CUTS) {
    const idx = v.indexOf(cut)
    if (idx !== -1) v = v.slice(0, idx)
  }
  v = strip(v, ' -,.;:|()[]')
  if (!v || NULL_VALUES.has(v)) return [null, null]

  if (NON_RESTRICTED_PHRASES.some(p => v.includes(p)))
    return [null, 'non_restricted']
  const hasRestricted = RESTRICTED_PHRASES.some(p => v.includes(p))
  const banFor = (c: string): Ban =>
    hasRestricted || RESTRICTED_COUNTRIES.has(c)
      ? 'restricted'
      : 'non_restricted'

  const demonym = DEMONYM_MAP.get(v)
  if (demonym) return [demonym, banFor(demonym)]
  for (const c of KNOWN_COUNTRIES)
    if (c.toLowerCase() === v) return [c, banFor(c)]
  for (const [re, c] of COUNTRY_RES) if (re.test(v)) return [c, banFor(c)]
  for (const [re, c] of DEMONYM_RES) if (re.test(v)) return [c, banFor(c)]
  return hasRestricted ? [null, 'restricted'] : [null, null]
}

// ── Markdown / HTML cleanup ───────────────────────────────────────────────────
const MD_BOLD = /\*{1,3}([\s\S]*?)\*{1,3}/g
const MD_ITALIC = /_{1,2}([\s\S]*?)_{1,2}/g
// `(?<![^\n])` is Python's MULTILINE `^`: JS's `m` flag also matches after \r,
// U+2028 and U+2029, which Python doesn't treat as line breaks.
const BULLET = /(?<![^\n])\s*[*\-•]\s*/g
const HTML_ENTITIES: [string, string][] = [
  ['&amp;', '&'],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&nbsp;', ' '],
  ['&#x200B;', ''],
  ['​', ''],
  ['⁠', ''],
  ['\ufeff', ''],
  ['‑', '-'],
  ['–', '-'],
  ['—', '-'],
]

function clean(text: string): string {
  let t = text.replace(MD_BOLD, '$1').replace(MD_ITALIC, '$1')
  for (const [ent, rep] of HTML_ENTITIES) t = t.replaceAll(ent, rep)
  return t.replace(BULLET, '')
}

// ── Field-name → normalized key (most specific first; first match wins) ──────
type Field =
  | 'rfie_date'
  | 'biometrics_requested_date'
  | 'biometrics_completed_date'
  | 'noid'
  | 'type'
  | 'premium_processing'
  | 'date_applied'
  | 'date_approved'
  | 'date_card_produced'
  | 'date_card_shipped'
  | 'date_card_received'
  | 'country_of_citizenship'
  | 'employment_start_date'
  | 'service_center'
  | 'graduation_date'
  | 'a_number_date'

const FIELD_PATTERNS: [RegExp, Field][] = [
  [/r?equest\s+for\s+initial\s+evidence/i, 'rfie_date'],
  [/\brfie\b/i, 'rfie_date'],
  [/rfe\s+for\s+biometrics/i, 'biometrics_requested_date'],
  [/biometrics\s+requested/i, 'biometrics_requested_date'],
  [/biometrics\s+date.*?location/is, 'biometrics_completed_date'],
  [/biometrics\s+(date|completed|appointment)/i, 'biometrics_completed_date'],
  [/^biometrics$/i, 'biometrics_completed_date'],
  [/notice\s+of\s+intent\s+to\s+deny/i, 'noid'],
  [/\bnoid\b/i, 'noid'],
  [/application\s+type/i, 'type'],
  [/opt\s+type/i, 'type'],
  [/^type$/i, 'type'],
  [/premium\s+processing/i, 'premium_processing'],
  [/\bpp\b/i, 'premium_processing'],
  [/date\s+applied/i, 'date_applied'],
  [/applied\s+date/i, 'date_applied'],
  [/receipt\s+date/i, 'date_applied'],
  [/application\s+date/i, 'date_applied'],
  [/submission\s+date/i, 'date_applied'],
  // Bare "Applied:", "Filed:", and the common "Data Applied" typo
  [
    /^(?:\d+[.)]\s*)?(?:data\s+)?(?:applied|filed|filing\s+date)\b/i,
    'date_applied',
  ],
  [/date\s+approved/i, 'date_approved'],
  [/approved\s+date/i, 'date_approved'],
  [/approval\s+date/i, 'date_approved'],
  // Bare "Approved:", "Approved (email):", "Approval mail date:"
  [/^(?:\d+[.)]\s*)?approv(?:ed|al)\b/i, 'date_approved'],
  [/date\s+card\s+produced/i, 'date_card_produced'],
  [/card\s+produced\s+date/i, 'date_card_produced'],
  [/card\s+produced/i, 'date_card_produced'],
  [/card\s+shipped/i, 'date_card_shipped'],
  [/card\s+mailed/i, 'date_card_shipped'],
  [/date\s+card\s+rec(?:ei|ie)ved/i, 'date_card_received'],
  [/card\s+(?:rec(?:ei|ie)ved|delivered)/i, 'date_card_received'],
  [/country\s+of\s+citizenship/i, 'country_of_citizenship'],
  [/\b(country|citizenship|nationality)\b/i, 'country_of_citizenship'],
  [
    /(?:opt|stem\s+opt|employment|job|intended)\s+start\s+date/i,
    'employment_start_date',
  ],
  [/start\s+date/i, 'employment_start_date'],
  [/service\s+cent(?:er|re)/i, 'service_center'],
  [/processing\s+cent(?:er|re)/i, 'service_center'],
  [
    /graduat(?:ion\s+date|ion\s*$|ed\s+date|date\s+of\s+graduation)/i,
    'graduation_date',
  ],
  [/a[#-]?\s*number/i, 'a_number_date'],
]

// The `s` flags below: Python's `.` excludes only \n, JS's also \r, U+2028, U+2029.
const PAREN_NOTE = /\s*\(.*?\)/gs // strip "(if applicable)" etc.
// "Key - value" only when the dash has spaces around it, so dates like
// "12-01-2026" and key fragments like "Bio-metrics" are not split.
const KV_DASH = /^([^\d][^\-–—]*?)\s+[-–—]\s+(.+)$/s

function normalizeKey(rawKey: string): Field | null {
  const key = trim(trim(rawKey).toLowerCase().replace(PAREN_NOTE, ''))
  for (const [pat, field] of FIELD_PATTERNS) if (pat.test(key)) return field
  return null
}

/** `key: value` first; fall back to `key - value` (space-dash-space). */
function splitKv(line: string): [string | null, string | null] {
  const i = line.indexOf(':')
  if (i !== -1) return [trim(line.slice(0, i)), trim(line.slice(i + 1))]
  const m = KV_DASH.exec(line)
  if (m) return [trim(m[1] ?? ''), trim(m[2] ?? '')]
  return [null, null]
}

// ── Main parser ───────────────────────────────────────────────────────────────
type DateField =
  | 'date_applied'
  | 'rfie_date'
  | 'biometrics_requested_date'
  | 'date_approved'
  | 'date_card_produced'
  | 'date_card_shipped'
  | 'date_card_received'
  | 'employment_start_date'
  | 'graduation_date'
  | 'a_number_date'
const DATE_FIELDS = new Set<string>([
  'date_applied',
  'rfie_date',
  'biometrics_requested_date',
  'date_approved',
  'date_card_produced',
  'date_card_shipped',
  'date_card_received',
  'employment_start_date',
  'graduation_date',
  'a_number_date',
])

const SC_CANONICAL: [string, string][] = [
  ['potomac', 'Potomac'],
  ['glenmont', 'Potomac'], // Potomac SC is physically in Glenmont, MD
  ['irving', 'Irving, TX'],
  ['texas', 'Irving, TX'],
  ['nebraska', 'Nebraska'],
  ['california', 'California'],
  ['york', 'York, SC'],
  ['ysc', 'York, SC'],
]
const SC_CANONICAL_RES = SC_CANONICAL.map(([k, c]) => [wordRe(k), c] as const)
// Phrases that mean the poster doesn't know their service center.
const SC_UNCERTAIN =
  /\b(?:not\s+sure|don'?t\s+know|no\s+idea|unsure|uncertain)\b/i

function normalizeServiceCenter(raw: string): string | null {
  let v = strip(raw.replace(/\(.*?\)/gs, ''), ' .,;:-')
  if (!v || NULL_VALUES.has(v.toLowerCase())) return null
  if (SC_UNCERTAIN.test(v)) return null
  // ASC entries are biometrics appointment locations, not service centers.
  if (/^asc\b/i.test(v) || /\basc\s*[@#]/i.test(v)) return null
  const lower = v.toLowerCase()
  for (const [re, canonical] of SC_CANONICAL_RES)
    if (re.test(lower)) return canonical
  // Unrecognised center: cleaned value, cut at noise.
  v = strip(v.split(/\s{2,}|\d+\.\s/)[0] ?? '', ' .,;:-')
  if (!v || v.length < 4 || !/[A-Za-z]{4,}/.test(v)) return null
  return v
}

const LOC_DATE_RE = /\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/

// Split on newlines, wide gaps, or bullets/separators that look like field starts.
const LINE_SPLIT_RE = /\n|\s{3,}|(?<=\s)[•*]\s*|(?<![^\n])\s*[*\-•|]\s*/

// Templates sometimes arrive flattened onto one line ("Type: OPT Premium
// Processing: NO Date Applied: 03/13/2026 ..."): break before each known label.
const TEMPLATE_LABELS =
  'application\\s+type|type|premium\\s+processing|date\\s+applied|applied\\s+date|receipt\\s+date' +
  '|request\\s+for\\s+initial\\s+evidence|biometrics\\s+requested|biometrics\\s+completed' +
  '|notice\\s+of\\s+intent\\s+to\\s+deny|date\\s+approved|approved\\s+date|approval\\s+date' +
  '|date\\s+card\\s+produced|card\\s+produced\\s+date|date\\s+card\\s+shipped|date\\s+card\\s+received' +
  '|country\\s+of\\s+citizenship|service\\s+cent(?:er|re)'
const MULTI_KEY_SPLIT = new RegExp(
  `(?<=\\S)[ \\t\\u00a0]+(?=(?:${TEMPLATE_LABELS})\\s*(?:\\([^)]*\\))?\\s*:)`,
  'gi',
)
// A line without "key: value" only counts as a date field if a date follows the
// label ("Approved on 09/18/2026"), not prose ("approval without PP? I applied…").
const STARTS_WITH_DATE = new RegExp(
  `^(?:on\\s+|date\\s*|yes\\b\\s*|\\([^)]*\\)\\s*|[-–:|*]\\s*)*(?:\\d|${MON}(?![a-z]))`,
  'i',
)
const DENIED = /\bden(?:ied|ial)\b|\breject/i
// Events that may legitimately be in the future when written.
const FUTURE_OK_FIELDS = new Set(['employment_start_date', 'graduation_date'])

/** [key, value, viaFallback] for a line, or [null, null, false]. */
function lineKey(line: string): [string | null, string | null, boolean] {
  const [key, value] = splitKv(line)
  if (key) return [key, value, false]
  // No separator: the line may start with a field name ("Citizenship India").
  for (const [pat] of FIELD_PATTERNS) {
    const m = matchStart(pat, line)
    if (m)
      return [line.slice(0, m[0].length), trim(line.slice(m[0].length)), true]
  }
  return [null, null, false]
}

export function emptyFields(): ParsedFields {
  return {
    type: null,
    normalized_type: null,
    premium_processing: null,
    pp_upgraded: null,
    pp_upgrade_date: null,
    date_applied: null,
    employment_start_date: null,
    rfie_date: null,
    biometrics_requested_date: null,
    biometrics_completed_date: null,
    biometrics_location: null,
    noid: null,
    noid_date: null,
    date_approved: null,
    date_card_produced: null,
    date_card_shipped: null,
    date_card_received: null,
    country_of_citizenship: null,
    ban_status: null,
    service_center: null,
    graduation_date: null,
    a_number_date: null,
  }
}

/**
 * Parse a comment body into structured fields (all may be null). `asOf` (the
 * comment's last edit or creation time) lets yearless dates resolve.
 */
export function parseComment(body: string, asOf: Date): ParsedFields {
  const r = emptyFields()
  if (!body) return r

  const text = clean(body).replace(MULTI_KEY_SPLIT, '\n')
  const lines = text
    .split(LINE_SPLIT_RE)
    .map(ln => trim(ln))
    .filter(ln => ln)

  let i = 0
  while (i < lines.length) {
    const [key, rawValue, viaFallback] = lineKey(lines[i] as string)
    i++
    if (!key || rawValue === null) continue
    let value = rawValue

    const field = normalizeKey(key)
    if (field === null) continue
    const isDateField =
      DATE_FIELDS.has(field) || field === 'biometrics_completed_date'
    if (viaFallback && isDateField && !STARTS_WITH_DATE.test(value)) continue

    // Reddit's rich-text editor often puts the value in the next paragraph:
    // "**Date Approved:**" then "06/11/2026".
    if (!strip(value, ' * ') && i < lines.length) {
      const [nextKey] = lineKey(lines[i] as string)
      if (!(nextKey && normalizeKey(nextKey))) {
        value = lines[i] as string
        i++
      }
    }

    if (field === 'type') {
      if (r.type === null) [r.type, r.normalized_type] = parseType(value)
    } else if (field === 'premium_processing') {
      if (r.premium_processing === null)
        [r.premium_processing, r.pp_upgraded, r.pp_upgrade_date] =
          parsePremiumProcessing(value, asOf)
    } else if (field === 'biometrics_completed_date') {
      // May include a location after the date, e.g. "3/2/2026 - ASC Boston".
      if (r.biometrics_completed_date === null) {
        r.biometrics_completed_date = parseDate(value, asOf)
        const m = LOC_DATE_RE.exec(value)
        if (m) {
          const suffix = strip(value.slice(m.index + m[0].length), ' -|,')
          if (
            suffix &&
            !NULL_VALUES.has(suffix.toLowerCase()) &&
            !suffix.includes(':')
          )
            r.biometrics_location = suffix
        }
      }
    } else if (DATE_FIELDS.has(field)) {
      if (field === 'date_approved' && DENIED.test(value)) continue // a denial, not an approval
      const f = field as DateField
      if (r[f] === null) r[f] = parseDate(value, asOf, !FUTURE_OK_FIELDS.has(f))
    } else if (field === 'noid') {
      if (r.noid === null) {
        const b = parseBool(value)
        r.noid = b
        if (b) r.noid_date = parseDate(value, asOf)
      }
    } else if (field === 'country_of_citizenship') {
      // Country and ban status may come from different lines.
      const [country, ban] = normalizeCitizenship(value)
      if (country && r.country_of_citizenship === null)
        r.country_of_citizenship = country
      if (ban && r.ban_status === null) r.ban_status = ban
    } else if (field === 'service_center') {
      if (r.service_center === null) {
        const sc = normalizeServiceCenter(value)
        if (sc) r.service_center = sc
      }
    }
  }

  // Fallback: "Initial POST-COMPLETION OPT" or "STEM OPT EXTENSION" on its own
  // line with no "Type:" prefix.
  if (r.normalized_type === null) {
    const up = text.toUpperCase()
    if (/\bSTEM\s+OPT\b/.test(up) || up.includes('STEM EXTENSION')) {
      r.type = r.type || 'STEM OPT'
      r.normalized_type = 'STEM'
    } else if (/\b(?:POST[\s\-‑–—]*COMPLETION\s+)?OPT\b/.test(up)) {
      r.type = r.type || 'OPT'
      r.normalized_type = 'OPT'
    }
  }
  return r
}

/** days_to_approval / days_to_card; drops an "upgrade" dated the filing day. */
export function computeDerived<T extends ParsedFields>(record: T): T & Derived {
  const diff = (a: string | null, b: string | null): number | null => {
    if (!a || !b) return null
    const da = isoToDay(a)
    const db = isoToDay(b)
    if (da === null || db === null) return null
    const delta = db - da
    return delta >= 0 && delta <= 730 ? delta : null
  }
  const r = {
    ...record,
    days_to_approval: diff(record.date_applied, record.date_approved),
    days_to_card: diff(record.date_applied, record.date_card_received),
  }
  // An upgrade dated the filing day means PP from the start, not an upgrade.
  if (
    r.pp_upgrade_date &&
    r.date_applied &&
    r.pp_upgrade_date === r.date_applied
  ) {
    r.pp_upgraded = null
    r.pp_upgrade_date = null
  }
  return r
}

// Events that follow the application: a date before date_applied is a typo.
const AFTER_APPLIED_FIELDS = [
  'rfie_date',
  'biometrics_requested_date',
  'biometrics_completed_date',
  'date_approved',
  'date_card_produced',
  'date_card_shipped',
  'date_card_received',
] as const
// Events that must already have happened when the comment was last written.
const PAST_EVENT_FIELDS = [...AFTER_APPLIED_FIELDS, 'pp_upgrade_date'] as const

/**
 * Null out impossible dates and recompute derived fields. An event dated after
 * `asOf` (last edit or creation) can't have been reported, so it's a misparse
 * or typo. Returns null when date_applied itself is impossible.
 */
export function validateDates<T extends ParsedFields>(
  record: T,
  asOf: Date,
): (T & Derived) | null {
  const r = {...record}
  // +1 day: the poster's local date can be ahead of UTC (up to UTC+14).
  const ceiling = isoDay(dayOf(new Date(asOf.getTime() + DAY_MS)))
  const applied = r.date_applied
  if (applied && applied > ceiling) return null
  for (const f of PAST_EVENT_FIELDS) {
    let v = r[f]
    if (!v) continue
    if (applied && f !== 'pp_upgrade_date' && v < applied) {
      // Must fall between applying and writing. If a year off fits both, the
      // year was mistyped ("approved 10th Jan 2025" for Jan 2026). Python
      // doesn't check the shifted date exists (Feb 29); a bad date can't be
      // stored, so it's dropped here.
      const shifted = `${Number(v.slice(0, 4)) + 1}${v.slice(4)}`
      v =
        applied <= shifted && shifted <= ceiling && isoToDay(shifted) !== null
          ? shifted
          : null
    }
    if (v && v > ceiling) v = null
    r[f] = v
  }
  return computeDerived(r)
}

/** At least one usable timeline date. */
export function hasTemplateData(p: ParsedFields): boolean {
  return Boolean(
    p.date_applied || p.date_approved || p.biometrics_completed_date,
  )
}
