import Link from 'next/link'

export default function Footer() {
  return (
    <footer
      className="border-t mt-16"
      style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--canvas)' }}
    >
      <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold" style={{ color: 'var(--ink)' }}>
            OPT Timeline
          </p>
          <p className="text-xs mt-0.5" style={{ color: 'var(--mute)' }}>
            Community data from r/f1visa and r/USCIS megathreads. Not affiliated with USCIS.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs" style={{ color: 'var(--ash)' }}>
          <span>For informational use only</span>
          <Link href="/privacy" className="underline">Privacy</Link>
          <Link href="/terms" className="underline">Terms</Link>
        </div>
      </div>
    </footer>
  )
}
