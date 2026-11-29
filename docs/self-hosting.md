# Self-hosting

This covers running the whole pipeline yourself: your own database, your own Reddit app and your own dashboard. You need:

- a [Supabase](https://supabase.com) project (free tier is fine)
- a Reddit account, registered at [developers.reddit.com](https://developers.reddit.com)
- Node 24+ and the `supabase` CLI

## 1. Database

Apply the schema in `supabase/migrations/`:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

This creates two public tables. `timeline` holds one row per application. `meta` holds when the data was last read. Row-level security and explicit grants make both public-read and writable only with the secret key. (A fresh project also gets an empty, private `last_seen_seed` table; it only mattered for the original deployment, which migrated from an earlier scraper, and you can drop it once the app's status says "Seed no longer needed".)

In **Project Settings → API Keys**, copy two keys:

| key | prefix | used by | exposure |
|---|---|---|---|
| publishable | `sb_publishable_…` | dashboard | ships in the browser bundle; read-only via RLS |
| secret | `sb_secret_…` | Reddit app | stored as a secret app setting on Reddit; bypasses RLS, so create a separate secret key just for the app (revocable on its own) and keep the project dedicated to this |

## 2. Reddit app

The app in `devvit/` runs on Reddit's Developer Platform. It reads the megathreads listed in `devvit/src/server/config.ts`, extracts the timelines, merges each author's posts into one record per application, and replaces the contents of the `timeline` table. Comment text and authors stay on Reddit. `devvit/readme.md` describes it for Reddit's reviewers and moderators.

1. Make it yours:
   - `name` in `devvit/devvit.json` must be unique on Reddit.
   - Delete `dev.subreddit` from `devvit/devvit.json` (it names the maintainer's test subreddit); the first playtest then creates a private one for you and writes its name there.
   - Set `SUPABASE_URL` in `devvit/src/server/config.ts`, and put the same host under `permissions.http.domains` in `devvit/devvit.json` and in the "Fetch Domains" section of `devvit/readme.md`. Reddit reviews fetch domains (Supabase is on its list of allowed database hosts), and a fetch app needs a privacy policy and terms: adapt `dashboard/src/app/privacy` and `terms` (and `dashboard/src/components/legal-page.tsx`), host them, and enter their links in the app's details on developers.reddit.com.
2. Apply the database migration first (step 1). Until the `last_seen_seed` table exists the app waits and reads nothing.
3. Install, log in, and start a playtest:

   ```bash
   cd devvit
   npm install          # also applies patches/ to @devvit/reddit
   npx devvit login
   npm run playtest     # if the CLI says the app doesn't exist yet, run `npx devvit upload` once first
   ```

4. Set the app's settings (they need the app uploaded and installed once):

   ```bash
   npx devvit settings set homeSubreddit       # your test (or home) subreddit's name
   npx devvit settings set supabaseSecretKey       # the sb_secret_… key; stored as a secret; the sync writes with it
   npx devvit settings set supabasePublishableKey  # the sb_publishable_… key; the dashboard post reads with it
   ```

   Only the installation on `homeSubreddit` syncs. Every installation has its own storage and scheduler and a push replaces the whole table, so any other installation does nothing.
5. The scheduler runs every 5 minutes. Each run reads for about 20 seconds (Devvit documents a 30-second limit per request) and saves its progress, so a full read of every thread takes about an hour. Between reads, runs just check that nothing is due and stop. When it finishes, the data is pushed to Supabase; a new read starts 20 hours after the last one began. Moderators get a "Create dashboard post" menu item (a post showing current wait times inside Reddit; on the home subreddit it reads the app's own records, elsewhere the public table). Moderators of the home subreddit also get: sync status, run now, restart the read, and accept a big drop (the app won't replace a thread's or the table's records with far fewer than last time unless told to).
6. When it works, `npm run publish` uploads a version for Reddit's review (unlisted by default; reviews take a few business days, longer for fetch apps).

People who want to be left out without deleting their comment can be added to the `excludedComments` setting (links or ids, separated by spaces or commas). Keep that list out of the repository: it would point at them.

Tests: `npm test` (types, lint, unit tests, build).

### Why the patch

`devvit/patches/@devvit+reddit+*.patch` fixes Devvit's comment listing, which otherwise drops every comment Reddit defers into a nested "load more" stub and stops at the first empty batch (on a 10,000-comment thread it returns about two thirds). It also hands the app the list of top-level comment ids, so a read that runs out of time can resume. If you upgrade `@devvit/reddit`, recreate the patch (`npx patch-package @devvit/reddit`) after re-applying the change by hand.

## 3. Dashboard

```bash
cd dashboard
cp .env.local.example .env.local   # NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npm install
npm run dev                        # http://localhost:3000/opt-timeline
```

The page is a single client component. It downloads the whole `timeline` table (paged past PostgREST's 1000-row limit) and filters in the browser. `basePath` is set to `/opt-timeline` in `next.config.mjs`. Change or remove it if you host at a different path, and update the URLs in `src/app/layout.tsx` and the privacy policy to match.

## Adding a thread

1. Add it to `THREADS` in `devvit/src/server/config.ts` (post ID and subreddit).
2. Add a matching entry to `THREAD_OPTIONS` in `dashboard/src/lib/types.ts`.
3. If it should be selected by default, add its `id` to `DEFAULT_THREADS` in the same file.

## Deploying changes

CI (`.github/workflows/ci.yml`) only tests and builds; it never touches data or the schema. When a change adds a migration under `supabase/migrations/`, apply it (`supabase db push`) before the app version that needs it goes live. App changes go live with `npm run publish` from `devvit/` (or immediately in a playtest); the dashboard redeploys from the repo.
