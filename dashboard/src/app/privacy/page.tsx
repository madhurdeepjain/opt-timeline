import type { Metadata } from 'next'
import LegalPage, { A, CONTACT_REDDIT_USER, H2, ISSUES_URL, List, REPO_URL } from '@/components/legal-page'

export const metadata: Metadata = { title: 'Privacy Policy' }

function Contact() {
  return CONTACT_REDDIT_USER ? (
    <>
      <A href={`https://www.reddit.com/message/compose/?to=${CONTACT_REDDIT_USER}`}>message u/{CONTACT_REDDIT_USER}</A>{' '}
      on Reddit (private), or <A href={ISSUES_URL}>open an issue on GitHub</A> (public)
    </>
  ) : (
    <A href={ISSUES_URL}>open an issue on GitHub</A>
  )
}

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" effective="28 November 2026">
      <p>
        OPT Timeline (&ldquo;the tracker&rdquo;) is a free, non-commercial, <A href={REPO_URL}>open-source</A>{' '}
        project. It has two parts:
      </p>
      <List>
        <li>
          <strong>The Reddit app</strong> (<code>opt-timeline</code>), which runs on Reddit&rsquo;s Developer
          Platform. It is installed on one small subreddit run by the maintainer, and from there reads a few public
          megathreads on r/f1visa and r/USCIS.
        </li>
        <li>
          <strong>This dashboard</strong>, which shows statistics built from what the app reads.
        </li>
        <li>
          <strong>A post inside Reddit</strong> that the app can add to a subreddit, showing the same statistics
          without leaving Reddit.
        </li>
      </List>
      <p>This policy explains what data the tracker collects, how it is used, and how to have it removed.</p>

      <H2>1. Data the Reddit app reads</H2>
      <p>
        The app reads only the public, top-level comments in a fixed list of OPT / STEM OPT timeline megathreads,
        where students share their own application timelines. It does not read other posts, replies, private
        messages, user profiles or post histories, and it never posts, comments, votes, messages or moderates.
      </p>
      <p>From each timeline comment, the app extracts:</p>
      <List>
        <li>
          details the author chose to share: whether it is an initial OPT or a STEM OPT application, whether premium
          processing was used and when it was added, USCIS service center, country of citizenship, and whether that
          country is on the U.S. travel-restriction list;
        </li>
        <li>
          dates the author reported: filing, requested employment start, graduation, RFE, biometrics, a Notice of
          Intent to Deny (and its date), A-number, approval, and card produced, shipped and received;
        </li>
        <li>the comment&rsquo;s ID and link, and when it was posted and last changed.</li>
      </List>
      <p>
        <strong>Authors.</strong> The author&rsquo;s Reddit account ID is used only inside Reddit&rsquo;s Developer
        Platform, to recognise follow-up posts about the same application (for example &ldquo;approved today&rdquo;
        after an earlier timeline post). Usernames and account IDs are never sent outside Reddit. Each data point does
        link back to the original comment on Reddit, where the author&rsquo;s username is shown as usual.
      </p>
      <p>
        <strong>Comment text.</strong> The text of a comment is processed only within Reddit&rsquo;s Developer
        Platform, to extract the fields above. It is not stored and not sent to any external server.
      </p>

      <H2>2. Where the data is stored</H2>
      <List>
        <li>
          <strong>Reddit&rsquo;s Developer Platform</strong> (the app&rsquo;s own storage) holds the working data the
          app needs: the extracted fields, author account IDs, and a fingerprint (hash) of each comment&rsquo;s text,
          used to notice edits. These copies expire after 14 days if they stop being refreshed.
        </li>
        <li>
          <strong>Supabase</strong>, a database host, holds the extracted fields listed above (no usernames, account
          IDs or text). They are <strong>public</strong>: this dashboard reads them directly from the database, so
          anyone can download them through the dashboard or the database&rsquo;s public read-only API.
        </li>
        <li>
          <strong>Edit times from an earlier version.</strong> Before the Reddit app, a script recorded when each
          comment was last edited. Reddit doesn&rsquo;t give apps edit times, so a private, non-public Supabase table
          keeps those times with comment IDs and a text fingerprint until the app has read every thread once (about a
          day); then it is deleted.
        </li>
      </List>

      <H2>3. Deleted comments and accounts</H2>
      <p>
        The app re-reads every thread about once a day. If a comment is deleted or removed, or its author&rsquo;s
        account is deleted, every record derived from it is deleted from the app&rsquo;s storage and from Supabase at
        the next refresh, normally within a day. Our database host may keep backups for a short time after that.
      </p>

      <H2>4. Visitors to this dashboard</H2>
      <p>The dashboard has no accounts and no sign-in.</p>
      <List>
        <li>
          <strong>Analytics.</strong> It uses Vercel Web Analytics, which does not use cookies. It records the pages
          viewed, the referring page, and your browser, operating system, device type and approximate location
          (country, region, city). Vercel tells visits apart with a hash of the request that it discards after 24
          hours.
        </li>
        <li>
          <strong>Data requests.</strong> Your browser loads the statistics directly from Supabase, which, like any
          web server, sees your IP address and browser details.
        </li>
        <li>
          <strong>Browser storage.</strong> Your theme, filter preferences and any dates you enter in &ldquo;Your
          timeline&rdquo; are saved in your own browser&rsquo;s local storage. They are never sent to the tracker or
          anyone else, and you can clear them at any time from the page or your browser settings.
        </li>
      </List>

      <H2>5. The post inside Reddit</H2>
      <p>
        The post shows only aggregate numbers (median waits and case counts), never comments, links or usernames.
        On the maintainer&rsquo;s subreddit it computes them from the app&rsquo;s own storage; anywhere else it reads
        them from the public Supabase table described above. If you enter your filing date to compare it with
        recent approvals, that date stays on your device: it is never sent to the app or stored.
      </p>

      <H2>6. How data is used and shared</H2>
      <p>
        The data is used only to produce aggregate processing-time statistics for people applying for OPT and STEM
        OPT, and to link each data point back to the original comment on Reddit.
      </p>
      <p>
        The tracker does <strong>not</strong> sell, license or rent any data, does not use it for advertising, and
        does not use it to train machine-learning or AI models. Apart from the public statistics themselves, data is
        handled only by the services that run the tracker: Reddit (Developer Platform), Supabase (database) and
        Vercel (website hosting and analytics).
      </p>

      <H2>7. Your choices</H2>
      <List>
        <li>
          <strong>Delete your comment</strong> on Reddit, and your data is removed as described in section 3.
        </li>
        <li>
          <strong>Ask to be left out</strong> without deleting your comment: <Contact /> with a link to the comment.
          It is then excluded from every future refresh, normally within a day and always within 30 days.
        </li>
      </List>

      <H2>8. Changes</H2>
      <p>
        Changes to this policy are published on this page with a new effective date. The full history is in the
        project&rsquo;s <A href={REPO_URL}>public repository</A>.
      </p>

      <H2>9. Contact</H2>
      <p>
        <Contact />. See also the <A href="/terms">Terms of Service</A>.
      </p>
    </LegalPage>
  )
}
