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

/** The site's data stopped updating when Reddit closed access; say so up front. */
export default function ArchiveNotice() {
  return (
    <div
      className="rounded-md border px-4 py-3 text-sm"
      style={{ backgroundColor: 'var(--surface-card)', borderColor: 'var(--primary)', color: 'var(--body)' }}
      role="note"
    >
      <p>
        <strong style={{ color: 'var(--ink)' }}>These numbers are an archive.</strong> They stop at 21 October 2026,
        when Reddit stopped letting outside websites read the megathreads.{' '}
        {LIVE_POST_URL ? (
          <>
            Current numbers are in the{' '}
            <a href={LIVE_POST_URL} className="underline" style={linkStyle} target="_blank" rel="noreferrer">
              OPT Timeline post on Reddit
            </a>
            , which reads{' '}
            {APP_THREADS.map((t, i) => (
              <span key={t.id}>
                {i > 0 && ' and '}
                the{' '}
                <a href={t.url} className="underline" style={linkStyle} target="_blank" rel="noreferrer">
                  r/{t.subreddit} {t.label} megathread
                </a>
              </span>
            ))}{' '}
            every day.
          </>
        ) : (
          'Current numbers will be in a post on Reddit.'
        )}
      </p>
    </div>
  )
}
