# opt-timeline

How long is OPT / STEM OPT taking right now? USCIS publishes a single slow-moving number. Meanwhile, thousands of applicants post their actual dates in Reddit megathreads. This repo reads those posts with a Reddit app, parses the free-form timelines, and turns them into live statistics, shown in a dashboard post on Reddit.

**Live: [r/opt_timeline](https://www.reddit.com/r/opt_timeline/comments/1ya2zmg/how_long_is_opt_stem_opt_taking_right_now/)** · Archive (to 21 Oct 2026): [mdjain.com/opt-timeline](https://www.mdjain.com/opt-timeline)

> Crowdsourced and self-reported. Not official USCIS data, not legal advice.

## How it works

```
Reddit megathreads ──▶ Reddit app (Devvit) ──▶ dashboard post on Reddit
                        read + parse + merge     median waits, "where are you"
                        runs on Reddit, daily
```

The app runs on [Reddit's Developer Platform](https://developers.reddit.com/) and only reads: it never comments, votes or messages, and the only post it makes is its dashboard post. Everything it collects stays on Reddit: Reddit doesn't let it send the data to an outside server, so the website ([`dashboard/`](dashboard/)) now shows a frozen archive that an earlier scraper collected up to 21 October 2026. See the [privacy policy](https://www.mdjain.com/opt-timeline/privacy).

People post something like this in the threads:

```
• Type: Initial POST-COMPLETION OPT
• Premium Processing: NO
• Date Applied: 05/13/2026
• Biometrics Requested: 05/16/2026
• Biometrics Completed: 05/20/2026
• Date Approved: MM/DD/YYYY
• Date Card Received: MM/DD/YYYY
```

Almost nobody follows the template exactly. [`parser.ts`](devvit/src/server/parser.ts) is a pile of regexes that pulls out the fields anyway. It handles a dozen date formats, dates without a year ("May 31", "7/9"), DD/MM vs MM/DD, mistyped years, values that Reddit's editor pushes onto the next line, leftover `MM/DD/YYYY` placeholders and "N/A" / "pending" / "TBD". A date must be on or before the last time the author edited their comment, which settles most of the ambiguity. (Reddit only tells apps *whether* a comment was edited, so the app records when it first sees each version of a comment's text.)

People also post the same application more than once (status updates, reposts in both threads). Each author's posts are merged into one record per application unless they contradict each other (different type, or dates more than a week apart).

If someone deletes their comment or account, the app drops every record built from it at its next daily read.

## How the numbers work

A wait time is only known once someone reports their approval, so every wait statistic describes **cases approved in a recent window** (60 days by default; you can change it). This is also how USCIS reports its own processing times. Pending cases can't simply be added in: people tend to come back and post when they're approved and go quiet while they wait, so a silent "pending" post isn't evidence of still waiting.

Medians come with a 95% confidence interval and the number of cases behind them. Anything computed from fewer than 20 cases, or with fewer than 5 cases beyond a percentile, isn't shown. "Premium" means premium processing from the start; cases upgraded later are counted separately, from the day they upgraded (that's what someone deciding whether to upgrade needs; from filing, it would mostly measure when people chose to upgrade). Upgraded cases that don't say when are left out of that figure.

## Layout

```
devvit/      Reddit app (TypeScript): read → parse → merge each author's posts → dashboard post
  src/server/parser.ts   the interesting part: free-form comment → structured record
  src/server/sync.ts     resumable read of each thread, kept in the app's storage
  src/server/config.ts   default threads (moderators change them from the mod menu)
  src/client/            the dashboard post's page
  patches/               a fix to Devvit's comment listing (see CLAUDE.md)
dashboard/   Next.js archive website. src/lib/wait-stats.ts holds the wait-time math (shared with the post)
supabase/    the archive's table schema
```

## Contributing

The parser is where help is most useful. If a comment was parsed wrong, or a real timeline didn't show up at all, open an issue with a link to the comment. Even better, a PR that adds the comment as a case in [`devvit/src/server/parser.test.ts`](devvit/src/server/parser.test.ts) along with the fix (`npm test` from `devvit/`).

Know of a new megathread? Open an issue with the link.

Want to run your own copy of the whole pipeline? See [docs/self-hosting.md](docs/self-hosting.md).

## License

GPL-3.0
