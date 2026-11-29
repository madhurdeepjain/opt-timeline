import Link from 'next/link'
import Footer from './footer'
import Nav from './nav'

export const REPO_URL = 'https://github.com/madhurdeepjain/opt-timeline'
export const ISSUES_URL = `${REPO_URL}/issues`
/**
 * Reddit username (without u/) that people can message privately, e.g. to ask
 * for their data to be removed without linking their comment in public. Empty:
 * the pages offer GitHub issues only.
 */
export const CONTACT_REDDIT_USER = 'a_reddditor'

/** Shared shell for the privacy policy and terms: nav, readable column, footer. */
export default function LegalPage({
  title,
  effective,
  children,
}: {
  title: string
  effective: string
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--canvas)' }}>
      <Nav lastUpdated={null} />
      <main className="flex-1 max-w-3xl mx-auto w-full px-6 py-10">
        <Link href="/" className="text-sm underline" style={{ color: 'var(--mute)' }}>
          ← Back to the dashboard
        </Link>
        <h1 className="text-3xl font-bold mt-6" style={{ color: 'var(--ink)' }}>
          {title}
        </h1>
        <p className="text-sm mt-1" style={{ color: 'var(--mute)' }}>
          Effective {effective}
        </p>
        <div className="legal mt-8 space-y-4 text-[15px] leading-relaxed" style={{ color: 'var(--body)' }}>
          {children}
        </div>
      </main>
      <Footer />
    </div>
  )
}

export function H2({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-xl font-semibold pt-4" style={{ color: 'var(--ink)' }}>
      {children}
    </h2>
  )
}

export function A({ href, children }: { href: string; children: React.ReactNode }) {
  const external = href.startsWith('http')
  return external ? (
    <a href={href} className="underline" style={{ color: 'var(--ink)' }} target="_blank" rel="noreferrer">
      {children}
    </a>
  ) : (
    <Link href={href} className="underline" style={{ color: 'var(--ink)' }}>
      {children}
    </Link>
  )
}

export function List({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc pl-6 space-y-1.5">{children}</ul>
}
