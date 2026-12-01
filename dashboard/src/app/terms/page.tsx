import type { Metadata } from 'next'
import LegalPage, { A, H2, ISSUES_URL, List, REPO_URL } from '@/components/legal-page'

export const metadata: Metadata = { title: 'Terms of Service' }

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" effective="28 November 2026">
      <p>
        These terms cover OPT Timeline (&ldquo;the tracker&rdquo;): the <code>opt-timeline</code> app on
        Reddit&rsquo;s Developer Platform (including its dashboard post) and this website, which shows an archive of
        earlier data. By using the tracker you agree to them. The tracker is
        a free, non-commercial, <A href={REPO_URL}>open-source</A> project.
      </p>

      <H2>1. What the tracker is</H2>
      <p>
        The tracker turns processing timelines that students share in public Reddit megathreads into aggregate
        statistics about OPT and STEM OPT processing times. How it collects and handles data is described in the{' '}
        <A href="/privacy">Privacy Policy</A>.
      </p>

      <H2>2. Not official, not advice</H2>
      <List>
        <li>
          The statistics come from <strong>self-reported, crowdsourced</strong> posts. They may be incomplete,
          inaccurate or out of date, and they may not reflect how long any particular application will take.
        </li>
        <li>
          The tracker is <strong>not affiliated with</strong> USCIS, the Department of Homeland Security, any other
          government agency, or Reddit, Inc.
        </li>
        <li>
          Nothing in the tracker is <strong>legal or immigration advice</strong>. Decisions such as whether to pay
          for premium processing are yours; check official USCIS sources and consult a qualified professional or
          your school&rsquo;s international student office where appropriate.
        </li>
      </List>

      <H2>3. Acceptable use</H2>
      <p>
        Don&rsquo;t use the tracker in a way that breaks the law or harms others. In particular, don&rsquo;t try to
        identify, contact or harass the people whose posts the statistics are built from, and don&rsquo;t overload or
        attack the service. On Reddit, your use of the app is also governed by Reddit&rsquo;s own terms and
        policies.
      </p>

      <H2>4. Content</H2>
      <p>
        The timelines belong to the people who posted them on Reddit. The tracker shows only the extracted dates
        and details listed in the Privacy Policy, with a link back to the original comment. To have your data
        removed, see section 6 of the <A href="/privacy">Privacy Policy</A>.
      </p>
      <p>
        The tracker&rsquo;s source code is published under the{' '}
        <A href={`${REPO_URL}/blob/main/LICENSE`}>GNU General Public License v3.0</A>.
      </p>

      <H2>5. No warranty</H2>
      <p>
        The tracker is provided <strong>&ldquo;as is&rdquo; and &ldquo;as available&rdquo;</strong>, without
        warranties of any kind, express or implied, including accuracy, availability, merchantability or fitness for
        a particular purpose. It may change, pause or stop at any time, for example if Reddit changes what its
        platform allows.
      </p>

      <H2>6. Limitation of liability</H2>
      <p>
        To the fullest extent permitted by law, the maintainer is not liable for any direct, indirect, incidental or
        consequential loss arising from your use of, or reliance on, the tracker or its statistics.
      </p>

      <H2>7. Changes</H2>
      <p>
        These terms may be updated. Changes are published on this page with a new effective date, and continuing
        to use the tracker after a change means you accept the updated terms.
      </p>

      <H2>8. Contact</H2>
      <p>
        <A href={ISSUES_URL}>Open an issue on GitHub</A>.
      </p>
    </LegalPage>
  )
}
