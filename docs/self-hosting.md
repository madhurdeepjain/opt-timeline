# Self-hosting

The live part of the project is a Reddit app: it reads the megathreads on Reddit's Developer Platform and shows the statistics in a post there. Reddit doesn't let apps send that data to outside servers (it rejected this project's request for a database domain), so the website in `dashboard/` now only shows a frozen archive collected before that. You need:

- a Reddit account, registered at [developers.reddit.com](https://developers.reddit.com)
- Node 24+
- for the archive website only: a [Supabase](https://supabase.com) project and the `supabase` CLI

## 1. Reddit app

The app in `devvit/` reads the megathreads its moderators choose from the mod menu (a new installation starts with the ones in `devvit/src/server/config.ts`), extracts the timelines, merges each author's posts into one record per application, and keeps the result in its own Redis storage. Its dashboard post shows current wait times from those records. Nothing leaves Reddit. `devvit/readme.md` describes it for Reddit's reviewers and moderators.

1. Make it yours:
   - `name` in `devvit/devvit.json` must be unique on Reddit.
   - Delete `dev.subreddit` from `devvit/devvit.json` (it names the maintainer's test subreddit); the first playtest then creates a private one for you and writes its name there.
   - Adapt the privacy policy and terms (`dashboard/src/app/privacy`, `terms` and `dashboard/src/components/legal-page.tsx`), host them, and enter their links in the app's details on developers.reddit.com.
2. Install, log in, and start a playtest:

   ```bash
   cd devvit
   npm install          # also applies patches/ to @devvit/reddit
   npx devvit login
   npm run playtest     # if the CLI says the app doesn't exist yet, run `npx devvit upload` once first
   ```

3. Every installation reads the megathreads for itself and keeps its own numbers (each has its own storage and scheduler), so a playtest in your test subreddit and the published app in a public one both just work. To limit reading to some subreddits, for example if the app is ever installed widely, list them (the setting needs the app uploaded and installed once):

   ```bash
   npx devvit settings set limitReadingTo   # optional: e.g. "my_public_sub"; unset or * = every installation reads
   ```

   Unlisted installations then stay idle and their dashboard post points to the first name listed.
4. The scheduler runs every 5 minutes. Each run reads for about 20 seconds (Devvit documents a 30-second limit per request) and saves its progress, so a full read of every thread takes about an hour; a new read starts 20 hours after the last one began. Between reads, runs just check that nothing is due and stop.
5. When the first read has finished ("Sync status" in the subreddit menu says so), use "Create dashboard post". Moderators also get: which megathreads to read ("Megathreads", or "Read this megathread" in a post's menu), the announcement and links in the post's Info tab, run now, restart the read, and accept a big drop (a thread whose read comes back with far fewer timelines than last time keeps last time's unless told otherwise).
6. When it works, `npm run publish` uploads a version for Reddit's review (unlisted by default, installable only where you moderate; `npm run publish -- --public` asks for a listing in the App Directory; reviews take a few business days). For people to see the post, the subreddit has to be public.

People who want to be left out without deleting their comment can be added to the `excludedComments` setting (links or ids, separated by spaces or commas). Keep that list out of the repository: it would point at them.

Tests: `npm test` (types, lint, unit tests, build).

### Why the patch

`devvit/patches/@devvit+reddit+*.patch` fixes Devvit's comment listing, which otherwise drops every comment Reddit defers into a nested "load more" stub and stops at the first empty batch (on a 10,000-comment thread it returns about two thirds). It also hands the app the list of top-level comment ids, so a read that runs out of time can resume. If you upgrade `@devvit/reddit`, recreate the patch (`npx patch-package @devvit/reddit`) after re-applying the change by hand.

## 2. Archive website (optional)

The website reads a `timeline` table from Supabase and filters it in the browser. Nothing writes to that table any more; the maintainer's copy holds the data the project's earlier scraper collected up to 21 October 2026.

```bash
supabase link --project-ref <your-project-ref>
supabase db push                   # schema + RLS: public read-only `timeline` and `meta`

cd dashboard
cp .env.local.example .env.local   # NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npm install
npm run dev                        # http://localhost:3000/opt-timeline
```

Use the project's *publishable* key (`sb_publishable_…`): it ships in the browser bundle and can only read. The page downloads the whole `timeline` table (paged past PostgREST's 1000-row limit). `basePath` is set to `/opt-timeline` in `next.config.mjs`; change or remove it if you host at a different path, and update the URLs in `src/app/layout.tsx` and the privacy policy to match.

## Adding a thread

The app reads only the current megathreads: its numbers use approvals from the last 60 days, which are posted in the current threads.

1. A moderator adds it from the subreddit's mod menu: "Megathreads" (paste its full link, with `/comments/` in it) or "Read this megathread" in the thread's own post menu. Removing an old thread there deletes what the app kept from it. Keep the old one while its applicants are still being approved. No new app version is needed; `DEFAULT_THREADS` in `devvit/src/server/config.ts` is only what a new installation starts with.
2. The website's notice names the app's threads: add a matching entry to `THREAD_OPTIONS` in `dashboard/src/lib/types.ts` and its ID to `APP_THREAD_IDS` in `dashboard/src/components/archive-notice.tsx`.

## Deploying changes

CI (`.github/workflows/ci.yml`) only tests and builds; it never touches data or the schema. The website redeploys from the repo.

App changes: try them with `npm run playtest` (from `devvit/`, on the test subreddit), then release them with the **Release Reddit app** workflow (`.github/workflows/release-app.yml`), run by hand from the Actions tab:

1. **publish** (from `main`): tests, builds, uploads a new version and files it for Reddit's review. Tick **public** to have it reviewed for listing in the App Directory, where any subreddit's moderators can add it; otherwise it's unlisted and you can only install it where you moderate.
2. After Reddit approves it, **install** with your subreddits' names, separated by spaces or commas (by default `opt_timeline opt_timeline_dev`): moves each one to the newest version. The dev subreddit then runs what's live until your next playtest replaces it.

It needs one repository secret, `DEVVIT_AUTH_TOKEN`: your Devvit login, the contents of `~/.devvit/token` after `npx devvit login`. The login renews itself with a refresh token that is replaced on every renewal, so a copy goes stale as soon as your own CLI renews it (any `devvit` command after its short-lived access token has expired). So copy it again right before each run, with the [GitHub CLI](https://cli.github.com) (it reads the file without printing it):

```bash
npx devvit whoami                                    # renews the login if needed
gh secret set DEVVIT_AUTH_TOKEN < ~/.devvit/token
```

(or paste it under Settings → Secrets and variables → Actions). The workflow checks the login first and stops with a message if Reddit no longer accepts it. If the workflow had to renew the login itself, your own copy is the stale one afterwards: run `npx devvit login` again. The secret can publish and install your apps as you, so keep the repository's write access to people you trust. You can always do the same by hand: `npx devvit publish`, then `npx devvit install <subreddit>`.
