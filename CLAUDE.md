# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository. Public-facing docs: `README.md` (what/why, contributing) and `docs/self-hosting.md` (full setup). Keep those in sync when behavior changes.

## Commands

**Reddit app** (`devvit/`, TypeScript on Reddit's Developer Platform):
```bash
cd devvit
npm install        # also applies patches/ to @devvit/reddit (postinstall)
npm test           # tsc + biome + node:test unit tests + esbuild build
npm run playtest   # build, upload and install on the private test subreddit (opt_timeline_dev), watch for changes
npx devvit settings set limitReadingTo      # optional: limit reading to listed subreddits (comma-separated); unset or * = every installation reads
npm run publish    # upload a version for Reddit review
```

**Archive website** (`dashboard/`, Next.js):
```bash
cd dashboard
npm install
npm run dev    # http://localhost:3000/opt-timeline  (basePath)
npm run build
npm run lint   # eslint flat config (eslint.config.mjs)
```

## Architecture

```
devvit/    → Reddit app (Devvit Web): reads the megathreads, parses, merges, keeps the result in its Redis; shows it in a dashboard post
dashboard/ → Next.js 16 App Router: the frozen archive website (data to 21 Oct 2026) + /privacy and /terms (the app's policies too)
supabase/  → the archive's schema migrations + CLI config
```

Reddit closed its public Data API to new requests (Nov 2025) and since ~Oct 2026 blocks `/api/morechildren` and `/api/info` outside it, which ended the old cookie-based Python scraper (removed; it's in git history). The Devvit app is the only live data source, and it keeps everything on Reddit: Reddit rejected (without a reason) the fetch domain it would have used to push to Supabase, so `devvit.json` has `http` disabled. The website's Supabase data is a frozen archive from the scraper (last complete read: 21 Oct 2026, `meta.scraped_at`); nothing writes to it.

### Data pipeline

1. The app's scheduled task (`devvit.json` `scheduler.tasks.sync`, every 5 minutes) calls `sync.tick()`, which advances a resumable state machine kept in Redis: **read** each thread in the installation's list (`sync.threads()`: Redis `threads`, set by moderators from the mod menu; unset = `config.DEFAULT_THREADS`) with `reddit.getComments` (top-level only), **lookup** the ids that never came back one by one, **finishing** (this cycle's records replace the last cycle's; idempotent, so a killed run resumes it), **done**; once every thread is done the read is complete (`cycle.readAt`, `last-read-at`, the post's cache cleared) and runs do nothing until the next is due. A new cycle starts `CYCLE_INTERVAL_MS` (20 h) after the last began. Every installation reads for itself (each has its own Redis and scheduler, so its post shows its own numbers); the optional `limitReadingTo` setting (one name or a comma-separated list; unset, `*` or `all` = no limit, since the CLI can't store an empty value; `sync.homeSubreddits` / `notHome`) limits reading to those subreddits, in case the app is ever installed widely. (It replaced a required `homeSubreddit` setting, whose stored value is now ignored.) Settings are global: shared by every installation and every version, playtest and published alike. Every entry point (`tick`, `restartCycle`, `acceptDrop`, `setThreads`) takes the same token-checked Redis lock. Moderator menu items: run now, status, restart, accept big drop (restarts the read with the thread shrink check off), create dashboard post, and the mod tools (`server/mod-tools.ts`, forms in `devvit.json` `forms`): **Megathreads** (a form: keep/remove the threads read, add one by link, up to `MAX_THREADS` = 6), **Read this megathread** (on a post's mod menu), **Announcement and links** (the post's Info tab). `setThreads` deletes a removed thread's data at once and clears the post's cache; an added thread clears `cycle.readAt`, so the next runs read just it (threads already done return at once) without waiting for the next cycle. Form input is checked in `server/mod-input.ts` (unit-tested; share links `/s/…` can't be resolved without outside requests, so they're refused with a hint); a form with a mistake is shown again with the error in its description.
2. **In-Reddit dashboard post** (`devvit.json` `post.entrypoints.default` → `public/dashboard.html` + `src/client/dashboard.ts`, created only by the moderator menu item "Create dashboard post"): the page calls `GET /api/stats` (`server/stats.ts`), which returns aggregate numbers only: recent waits per type × processing kind, plus each type's pace, the median filing date of its latest standard approvals (at least the last 14 days, further back until there are `MIN_N` = 20; `server/summary.ts` `pace`), cached 30 min in Redis and cleared when a read completes, computed from the home installation's own records (`sync.mergedRecords`). On an installation excluded by `limitReadingTo` it returns no numbers, just `home` (the first listed name), and the page points there; creating the post there is refused. Medians and "where are you" use the dashboard's own `dashboard/src/lib/wait-stats.ts` (re-exported by `devvit/src/shared/wait-stats.ts`; `tsconfig.base.json` `rootDir` is `..` for this), so the post and the website compute identically. A filing date typed in the post never leaves the browser. The post's **Info** tab (`GET /api/info`, `mod-tools.getInfo`, not cached) shows the moderators' announcement (plain text, ≤ 400 chars) and links (≤ 5, https only, opened with `navigateTo`), and names the threads read (titles fetched once into Redis `thread-titles`); if a long announcement outgrows 512 px on a phone, only the tab's content scrolls (`fitInfo`).
3. The archive website: `dashboard/src/app/page.tsx` (`'use client'`) reads `timeline` + `meta` **directly from Supabase** via the publishable key (`lib/supabase.ts`, paginated past PostgREST's 1000-row cap) on mount and holds the record set in state, minus rows posted after `meta.scraped_at`: after the last complete read, Reddit's block let the old scraper save only each thread's first page (123 rows, 7–21 Nov 2026; nothing from 22 Oct – 6 Nov), so they stay in the table but not on the site. **All filtering is client-side.**

**Devvit limits that shape `sync.ts`:** Devvit documents a 30 s limit per request; in playtests (Nov 2026) requests, scheduled or menu, were killed at ~90 s without an error and often before `finally` runs. So a run stops itself at `RUN_BUDGET_MS` (22 s; the patched client also stops fetching at the `deadline` option), writes in batches as it goes, and the lock has a 100 s TTL. The default comment sort reads ~90 top-level comments/s; sorts `old`/`new` are ~3× slower, trigger 429s and aren't date-ordered. Reddit's `more` stubs hold bare id36s while `Comment.id` is `t1_…` (`records.bareId`). Ids still missing after `READ_PASSES` passes are almost all deleted (50/50 sampled), hence the lookup (`lookupLeftovers`, `LOOKUP_CONCURRENCY` = 8 at a time; a rate-limit error ends the run unresolved so the next retries). Confirmed-deleted / not-found ids go into `thread:<t>:gone` (zset, id → time) and are marked seen as soon as the next cycle saves its queue (`skipKnownGone`), so later reads neither re-request nor look them up; entries older than `GONE_RECHECK_DAYS` (30) are pruned and rechecked (moderators can restore removed comments). The first full read took 1 h 23 min (Dec 2026), mostly the big thread's ~1,560 leftover lookups done one at a time.

**`devvit/patches/@devvit+reddit+*.patch`** (applied by `postinstall`): Devvit's `getComments` drops the ids Reddit defers into nested `more` stubs (~⅓ per batch with the default sort) and stops at the first empty batch; the patch retries them next (max 3 tries each, keeping sort order) and keeps going. It also reads two extra options: `onMore` gets the live id queue, which `readPass` saves so a later run resumes via `Listing.setMore()` + `preventInitialFetch()`, and `deadline` stops fetching once passed. Still unfixed upstream as of @devvit 0.15.6; re-create the patch if `@devvit/reddit` is upgraded.

**Privacy model:** nothing leaves Reddit; the post shows aggregates only. `PostRecord` (Redis) holds parsed fields + `author_id` + `body_hash` (never comment text); `AppRecord` (merged) drops both and nulls the two verbatim free-text fields `type` and `biometrics_location` (`records.toApp`). Records from deleted/removed comments or deleted accounts (`records.isGone`, or `getCommentById` throwing "not found") are simply not rebuilt, so they vanish from Redis when the thread finishes. The website's archive is not updated: removals there are by request. Comments listed in the `excludedComments` setting are resolved but never kept; never put such ids in the repo. Redis copies expire after `REDIS_TTL_SECONDS` (14 days) if not refreshed. Keep `dashboard/src/app/privacy/page.tsx` and `devvit/readme.md` (read by Reddit's reviewers) true when this changes.

**Merge policy:** `records.mergeByAuthor` joins an author's posts about the same application (status updates, cross-thread reposts): a post joins the author's most recently touched application it doesn't contradict (type differs, or applied/approved dates > 7 days apart, or > 300 days between posts); the most recently touched post wins each field. Shrink check: a thread whose read finds < 50% of last cycle's records keeps last cycle's (`THREAD_KEEP_RATIO`); "Accept big drop" restarts the read with `cycle.force` set, which skips it.

**Dates:** each record's `last_seen_utc` is the parser's `as_of`: yearless dates resolve to the latest match on or before it, MM/DD vs DD/MM and mistyped years are settled by it, and `validateDates` nulls events after it (+1 day for timezones). Start/graduation dates may be in the future. Reddit gives apps only an `edited` boolean, so `records.lastSeenFor` uses: created time if unedited; the recorded time if the text's MD5 matches an earlier read; now if the text changed; else created + `UNKNOWN_EDIT_WINDOW_DAYS` (180), so old yearless dates can't jump a year. Fingerprints are kept for every comment read, not just timeline ones.

**Parser** (`devvit/src/server/parser.ts`): regex extraction of template fields from free-form text, ported line by line from the old Python parser; identical on all 5,888 stored comments and on ~1.3M fuzzed ASCII/CR-LF inputs. It's the most fragile part: every fix has shifted other comments, so the maintainer checks changes against a private corpus export (never committed; `*.corpus.json` is ignored), and contributors add cases to `parser.test.ts`. Python `str.strip()`/`re` semantics are kept deliberately (`trim`, `strip`, `matchStart`, `(?<![^\n])` for MULTILINE `^`, the `s` flag where Python's `.` would match `\r`); don't swap in JS `trim()`. Known, accepted differences from Python: `\b`/`\w`/`\d` and case-folding are ASCII-only in JS (only matters for non-ASCII letters or digits touching a date or keyword).

**Wait-time statistics (dashboard):** only approved cases have a known wait, so every wait stat uses cases *approved* within a window ending at the scrape date (`recentApprovals`, default 60 days, `WAIT_WINDOWS` in `types.ts`). Don't add pending cases via survival/KM estimates: approval triggers reporting, so silence isn't censoring, and simulations showed those estimators biased. Quantiles use `quantileCI` (type-1, order-statistic 95% CI), hidden below `MIN_N = 20` or with < 5 cases beyond the quantile. `processingKind` splits premium-from-start / upgraded / standard. Where kinds are shown apart (the post's table, the site's per-kind medians and "where are you"), upgraded cases count from `pp_upgrade_date` (`ownClockWait`; none if it's missing), since from filing it mostly measures when people chose to upgrade; pooled views (all kinds together) count from filing.

### Storage

- **The app:** its Redis only (per installation; see `K` in `sync.ts`). No outside requests: `permissions.http.enable` is false in `devvit.json`. Asking Reddit for a fetch domain again would need a new review.
- **The archive website:** Supabase. Schema + RLS in `supabase/migrations/` (`supabase link` then `supabase db push`; not applied by CI). Public read-only `timeline` and `meta` (explicit grants: since Oct 2026 Supabase grants API roles nothing on new tables). The website reads with the *publishable* key (`sb_publishable_…`, browser-safe; `dashboard/.env.local`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). Nothing writes to it; removal requests are done by hand with the secret key in the Supabase dashboard.
- `.github/workflows/ci.yml` tests and builds both apps on push/PR; it needs no secrets. `.github/workflows/release-app.yml` (manual only) runs `npx devvit publish` (from `main`, after `npm test`; with the `public` input, `--public`: reviewed for listing in the App Directory, where any subreddit's moderators can add it; otherwise unlisted, installable only where you moderate) or `npx devvit install` for each listed subreddit (comma-separated; default `opt_timeline, opt_timeline_dev`, after Reddit approves the version), authenticated by the `DEVVIT_AUTH_TOKEN` secret (contents of `~/.devvit/token`, written to the runner's token file so a renewal carries across steps; each renewal replaces the refresh token, so the secret must be re-copied right before a run); `DEVVIT_ALLOW_SOURCE_UPLOAD=1` answers publish's source-zip prompt.
- Don't commit real keys or ship a working publishable key in `.env.local.example`, and never commit exports of the data (they contain people's comments); the repo is public.

### Reddit app internals (`devvit/src/`)

- `server/config.ts` — default threads, `MAX_THREADS`, retired threads, run budget, cycle interval, passes, Redis TTL, unknown-edit window
- `server/parser.ts` — comment → `ParsedFields`; `validateDates`, `computeDerived`, `hasTemplateData`
- `server/records.ts` — `buildRecord` (skips gone/bot comments), `lastSeenFor`, `mergeByAuthor`, `toApp`
- `server/sync.ts` — Redis layout (`K`), `withLock`, `homeSubreddit` / `notHome`, the thread list (`threads`, `setThreads`, `threadTitle`), `tick`, per-thread `stepThread` / `readPass` / `lookupLeftovers` / `finishThread`, `mergedRecords`, `acceptDrop`, `restartCycle`, `status`
- `server/stats.ts` + `server/summary.ts` — the post's `/api/stats` data
- `server/mod-tools.ts` + `server/mod-input.ts` — the mod menu's forms (megathreads, announcement and links) and the post's `/api/info`
- `client/dashboard.ts` + `public/dashboard.{html,css}` — the post's page (built to `public/dashboard.js`, git-ignored)
- `shared/wait-stats.ts` — re-exports `dashboard/src/lib/wait-stats.ts`
- `server/server.ts` + `shared/api.ts` — routes for the scheduler task, menu items, forms, `/api/stats` and `/api/info`
- Tests: `server/*.test.ts` (node:test, run by `npm test`)

### Dashboard internals (`dashboard/src/`)

- `lib/types.ts` — `TimelineRecord`, `FilterState`, `THREAD_OPTIONS`, `DEFAULT_FILTERS`
- `lib/wait-stats.ts` — wait-time primitives (`recentApprovals`, `quantileCI`, `processingKind`, `MIN_N`), import-free because the Reddit app's post uses them too; `data.ts` re-exports them
- `lib/data.ts` — pure functions: `applyFilters`, `computeStats`, `buildHistogramData`, `buildWaitCurve`, `buildWaitTrend`, `buildFunnelData`, `buildMilestoneData`, `buildCountryData`, `buildMonthlyTrendData`
- `lib/utils.ts` — small helpers (`median`, `daysBetween`, `toYearMonth`, `formatDate`)
- `app/page.tsx` — owns all filter state; computes facet counts (via `useMemo`) for each dimension against records filtered by all *other* active dimensions, then passes everything down to presentational components
- `components/filters.tsx` — receives all facet counts as props; emits `onChange`
- `components/where-are-you.tsx` — scoped to 2026 threads only, not affected by global `FilterState` (but shares the wait window, with its own inline selector). "Your position" compares against the chosen type + processing; "By processing" keeps the type and splits processing kinds, so it must not apply the processing pill
- `components/user-journey.tsx` — localStorage-backed personal tracker (`personal-timeline.tsx`, the author's own hard-coded case, is kept but commented out of the page); syncs its type/premium selection to the global filter state via a `opt-filters-sync` custom DOM event. Its timeline is `components/timeline.tsx` (same-day events share a dot; labels are placed above/below so they never overlap)

### Design tokens

`globals.css` defines CSS custom properties (`--canvas`, `--ink`, `--body`, `--hairline`, etc.) for light and dark themes. Style is PostHog-inspired: warm cream canvas, olive ink, single yellow accent (`--primary`), IBM Plex Sans, hairline borders, no drop shadows. Use these CSS vars (e.g. `style={{ color: 'var(--ink)' }}`) rather than hard-coded hex values. Tailwind utility classes handle spacing/layout; color almost always goes through the CSS vars. `components/legal-page.tsx` is the shell for `/privacy` and `/terms`.

### Adding (or replacing) a Reddit thread

The app reads only the current megathreads (since Dec 2026: r/f1visa Spring/Summer 2026 and r/USCIS 2026); the post's numbers use approvals from the last 60 days, so older threads add almost nothing. Keep an old thread while its applicants are still being approved (standard OPT takes ~6 months).

1. Moderators of an installation add or remove threads from its mod menu ("Megathreads", or "Read this megathread" on the post); no new version needed. `DEFAULT_THREADS` in `devvit/src/server/config.ts` is only what a new installation starts with.
2. For the website's notice: a matching `ThreadOption` in `THREAD_OPTIONS` in `dashboard/src/lib/types.ts` (the notice takes its label and link from there), and its `id` in `APP_THREAD_IDS` in `dashboard/src/components/archive-notice.tsx`, which names the app's threads. Add it to the website's `DEFAULT_THREADS` (`types.ts`) only if the archive itself has data from it.
