import { THREAD_OPTIONS } from '@/lib/types'

/**
 * Link to the live dashboard post on Reddit, once it's in a public subreddit
 * (e.g. 'https://www.reddit.com/r/<sub>/comments/<id>/'). Empty: no link.
 */
export const LIVE_POST_URL =
  'https://www.reddit.com/r/opt_timeline/comments/1ya2zmg/how_long_is_opt_stem_opt_taking_right_now/'

/**
 * The megathreads the Reddit app reads, named by hand: moderators choose them from the app's mod menu
 * (it starts with DEFAULT_THREADS in devvit/src/server/config.ts), so update this when they change.
 */
const APP_THREAD_IDS = ['1r6p9k0', '1qz1n7j']
const APP_THREADS = THREAD_OPTIONS.filter((t) => APP_THREAD_IDS.includes(t.id))

const linkStyle = { color: 'var(--ink)' }

/** The site's data stopped updating when Reddit closed access. Lead with where the current numbers are, so nobody reads "archive" and leaves. */
export default function ArchiveNotice() {
  return (
    <div
      className="rounded-md border px-4 py-3 text-sm space-y-2"
      style={{ backgroundColor: 'var(--surface-card)', borderColor: 'var(--primary)', color: 'var(--body)' }}
      role="note"
    >
      {LIVE_POST_URL && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p>
            <strong style={{ color: 'var(--ink)' }}>Looking for current numbers?</strong> The OPT Timeline post on
            Reddit updates them every day.
          </p>
          <a
            href={LIVE_POST_URL}
            className="shrink-0 rounded-full px-4 py-1.5 font-semibold transition-colors hover:bg-[var(--primary-pressed)]"
            style={{ backgroundColor: 'var(--primary)', color: '#23251d' }}
            target="_blank"
            rel="noreferrer"
          >
            Open it on Reddit ↗
          </a>
        </div>
      )}
      <p>
        <strong style={{ color: 'var(--ink)' }}>This site is an archive.</strong> Its numbers stop at 21 October 2026,
        when Reddit stopped letting outside websites read the megathreads.{' '}
        {LIVE_POST_URL ? (
          <>
            The{' '}
            <a href={LIVE_POST_URL} className="underline" style={linkStyle} target="_blank" rel="noreferrer">
              Reddit post
            </a>{' '}
            reads{' '}
            {APP_THREADS.map((t, i) => (
              <span key={t.id}>
                {i > 0 && ' and '}
                the{' '}
                <a href={t.url} className="underline" style={linkStyle} target="_blank" rel="noreferrer">
                  r/{t.subreddit} {t.label} megathread
                </a>
              </span>
            ))}{' '}
            instead.
          </>
        ) : (
          'Current numbers will be in a post on Reddit.'
        )}
      </p>
    </div>
  )
}
