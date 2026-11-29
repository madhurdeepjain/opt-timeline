# OPT Timeline (Devvit app)

International students post their OPT / STEM OPT work-permit timelines (date filed, biometrics, approval, card received, …) in long-running megathreads on r/f1visa and r/USCIS. This app reads those megathreads, extracts the dates, and keeps the public dashboard at [mdjain.com/opt-timeline](https://www.mdjain.com/opt-timeline) up to date, so applicants can see how long cases are taking right now. Free, non-commercial and open source ([repository](https://github.com/madhurdeepjain/opt-timeline)).

## What it does

- **Read-only.** It never posts, comments, votes, messages or moderates, and has no user-facing posts.
- **Reads other subreddits.** It is installed on one small subreddit run by the maintainer and, from there, reads the public top-level comments of a fixed list of megathreads on r/f1visa and r/USCIS (listed in `src/server/config.ts`). It reads nothing else: no replies, profiles or post histories.
- **Keeps text and authors on Reddit.** Comment text is parsed inside the app and never stored or sent anywhere. Author account ids are used only inside the app, to merge a person's follow-up posts ("approved today!") into one record, and are never sent anywhere.
- **Sends only extracted fields** to the dashboard's database (see Fetch Domains).
- **Can add a dashboard post.** A moderator can add a post that shows current wait times (medians and case counts only) inside Reddit, with a "where are you" comparison. A filing date typed into it stays in the visitor's browser.
- **Honours deletions.** It re-reads every thread about once a day; records from comments that were deleted or removed, or whose author deleted their account, are deleted from its storage and from the database at that refresh. Its own copies expire after 14 days if they stop being refreshed.

Privacy policy: <https://www.mdjain.com/opt-timeline/privacy> · Terms: <https://www.mdjain.com/opt-timeline/terms>

## Fetch Domains

The app requests the following domain:

- `eynetgcapnwsmiapvzme.supabase.co`: the Supabase (Postgres) database behind the public dashboard. The app sends it, for each application, the extracted fields: application type (OPT or STEM), premium processing and its date, service center, country of citizenship and whether it is on the U.S. travel-restriction list, and the reported dates (filed, employment start, graduation, RFE, biometrics, NOID, A-number, approved, card produced / shipped / received), plus the comment id, its link and when it was posted and last changed. It deletes rows whose source comment or account was deleted. The dashboard post also reads approved cases' wait times from this database when it is shown on a subreddit other than the home one. It sends no comment text, usernames or account ids. Once, on its first run, it also reads a private table of edit times recorded by the project's earlier scraper (Reddit gives apps no edit timestamps); that table is deleted after the first full read.

Why this is needed: the dashboard is an existing public website that students use outside Reddit and is built on this database, and the Developer Platform has no way for an outside website to read an app's data.

## Setting it up

1. Install the app on a subreddit you moderate (the playtest subreddit is fine).
2. Set the app's settings (from the app's directory, with the [Devvit CLI](https://developers.reddit.com/docs)):
   - `npx devvit settings set homeSubreddit`: the name of that subreddit. Only this installation syncs; any other installation does nothing, so two installations can never write to the database at once.
   - `npx devvit settings set supabaseSecretKey`: the database's secret key (stored as a secret). Used only by the sync, to write.
   - `npx devvit settings set supabasePublishableKey`: the database's public, read-only key. Used only by the dashboard post, to read.
   - `npx devvit settings set excludedComments` (optional): links or ids of comments whose authors asked to be left out, separated by spaces or commas.
3. That's all: a scheduled task runs every 5 minutes. Each run works for about 20 seconds and saves its progress, so a full read of every thread takes about an hour; it then updates the database and starts the next read about 20 hours after the last one began.

## Using it

Moderators of the home subreddit see these items in the subreddit's menu:

- **[OPT Timeline] Sync status**: how far the current read of each thread has got, and when the database was last updated.
- **[OPT Timeline] Run sync now**: do a run immediately instead of waiting for the next scheduled one.
- **[OPT Timeline] Restart read**: start reading every thread again from scratch.
- **[OPT Timeline] Create dashboard post**: add a post to the subreddit showing current wait times. Posts are only ever created by a moderator using this item, never automatically.
- **[OPT Timeline] Accept big drop**: the app refuses to replace a thread's records (or the whole table) with far fewer than last time, in case a read went wrong. If the drop is real, this skips those checks for the current read and updates the database.

## For developers

- `npm test`: type check, lint, unit tests and build.
- `npm run playtest`: build, upload and install on the test subreddit, rebuilding on changes.
- `npm run publish`: upload a version for Reddit's review.
- `patches/`: a fix to `@devvit/reddit`, applied on `npm install`. Its `getComments` drops the comments Reddit defers into nested "load more" stubs (about a third of each batch) and stops at the first empty batch; the patch re-queues them, and lets a read that runs out of time resume in the next run.

How it works in detail: the repository's `CLAUDE.md` and `docs/self-hosting.md`.

## License

GPL-3.0 (see the repository's `LICENSE`). The project setup comes from Reddit's Devvit template, under BSD-3-Clause (`LICENSE-devvit-template.md`).
