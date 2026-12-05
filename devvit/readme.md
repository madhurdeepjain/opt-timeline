# OPT Timeline (Devvit app)

International students post their OPT / STEM OPT work-permit timelines (date filed, biometrics, approval, card received, …) in long-running megathreads on r/f1visa and r/USCIS. This app reads those megathreads, extracts the dates, and shows how long cases are taking right now in a dashboard post on the subreddit it's installed on, with a "where are you" comparison for your own case. Free, non-commercial and open source ([repository](https://github.com/madhurdeepjain/opt-timeline)).

## What it does

- **Everything stays on Reddit.** The app makes no requests outside Reddit (`http` is disabled in `devvit.json`). What it collects is kept in its own Redis storage on the Developer Platform.
- **Read-only on Reddit.** It never comments, votes, messages or moderates. The only thing it ever posts is the dashboard post, and only when a moderator asks for it from the subreddit menu.
- **Reads other subreddits.** It reads the public top-level comments of the megathreads that the moderators of the subreddit it's installed on choose from the mod menu, up to 6, which may be in other subreddits (by default the r/f1visa Spring/Summer 2026 and r/USCIS 2026 threads, listed in `src/server/config.ts`). It reads nothing else: no replies, profiles or post histories.
- **Keeps no text.** Comment text is parsed and discarded; only the extracted dates and fields are kept, plus a hash of the text to notice edits. Author account ids are used only to merge a person's follow-up posts ("approved today!") into one record.
- **Shows only aggregates.** The dashboard post shows median waits, case counts and the median filing date of recent standard approvals, never comments or usernames. Dates typed into it stay in the visitor's browser. Its Info page shows an announcement and links that the subreddit's moderators write, writes the visitor's timeline comment from their choices for them to copy and post, names the megathreads read, explains the numbers and links the archive website.
- **Honours deletions.** It re-reads every thread about once a day; records from comments that were deleted or removed, or whose author deleted their account, are gone after that read. It keeps only a deleted comment's id, for up to 30 days, so it doesn't look the same comment up again every day. Its copies expire after 14 days if they stop being refreshed.

Privacy policy: <https://www.mdjain.com/opt-timeline/privacy> · Terms: <https://www.mdjain.com/opt-timeline/terms>

## Setting it up

1. Install the app on your subreddit. It starts on its own with the current megathreads (r/f1visa Spring/Summer 2026 and r/USCIS 2026): a scheduled task runs every 5 minutes, and each run reads for about 20 seconds and saves its progress, so the first read takes about an hour. After that it re-reads the threads about once a day.
2. When **Sync status** says the read has finished, use **Create dashboard post** and pin the post.
3. Choose the megathreads with **Megathreads** (or **Read this megathread** in a post's menu), and add an announcement and links with **Announcement and links**. Each subreddit's list and announcement are its own.

Two settings belong to the developer and apply to every installation (set with the [Devvit CLI](https://developers.reddit.com/docs)):

- `limitReadingTo`: unset (the default), `*` or `all` means every installation reads. A list of subreddit names, comma-separated, limits reading to those, in case the app is ever installed so widely that repeating the read everywhere would be wasteful; other installations then read nothing and their post points to the first name listed.
- `excludedComments`: links or ids of comments whose authors asked to be left out, separated by spaces or commas.

## Using it

Moderators see these items in the subreddit's menu:

- **[OPT Timeline] Megathreads**: which megathreads the numbers come from. Untick one to stop reading it (what the app kept from it is deleted), or paste a megathread's full link to add it; a new one is read within the next few scheduled runs.
- **[OPT Timeline] Announcement and links**: what the post's Info page shows: a short announcement (plain text) and up to 5 links.
- **[OPT Timeline] Sync status**: how far the current read of each thread has got, and when the last one finished.
- **[OPT Timeline] Run sync now**: do a run immediately instead of waiting for the next scheduled one.
- **[OPT Timeline] Restart read**: start reading every thread again from scratch.
- **[OPT Timeline] Create dashboard post**: add the dashboard post to the subreddit. Posts are only ever created this way, never automatically.
- **[OPT Timeline] Accept big drop**: a thread whose read comes back with far fewer timelines than last time keeps last time's, in case the read went wrong. If the drop is real, this re-reads every thread with that check off.

And in a post's menu:

- **[OPT Timeline] Read this megathread**: add the post to the megathreads the app reads.

## For developers

- `npm test`: type check, lint, unit tests and build.
- `npm run playtest`: build, upload and install on the test subreddit, rebuilding on changes.
- `npm run publish`: upload a version for Reddit's review (or run the repository's **Release Reddit app** GitHub workflow: "publish", then "install" once approved).
- `patches/`: a fix to `@devvit/reddit`, applied on `npm install`. Its `getComments` drops the comments Reddit defers into nested "load more" stubs (about a third of each batch) and stops at the first empty batch; the patch re-queues them, and lets a read that runs out of time resume in the next run.

How it works in detail: the repository's `CLAUDE.md` and `docs/self-hosting.md`.

## License

GPL-3.0 (see the repository's `LICENSE`). The project setup comes from Reddit's Devvit template, under BSD-3-Clause (`LICENSE-devvit-template.md`).
