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
    <LegalPage title="Privacy Policy" effective="1 December 2026">
      <p>
        OPT Timeline (&ldquo;the tracker&rdquo;) is a free, non-commercial, <A href={REPO_URL}>open-source</A>{' '}
        project. It has two parts:
      </p>
      <List>
        <li>
          <strong>The Reddit app</strong> (<code>opt-timeline</code>), which runs on Reddit&rsquo;s Developer
          Platform. It is installed on subreddits run by the maintainer, reads a few public megathreads on r/f1visa
          and r/USCIS, and shows current statistics in a post there. Everything it collects stays on
          Reddit.
        </li>
        <li>
          <strong>This website</strong>, which shows an archive of statistics collected by an earlier version of the
          project, up to 21 October 2026. It is no longer updated.
        </li>
      </List>
      <p>This policy explains what data the tracker collects, how it is used, and how to have it removed.</p>

      <H2>1. Data the Reddit app reads</H2>
      <p>
        The app reads only the public, top-level comments in the OPT / STEM OPT timeline megathreads where students
        share their own application timelines: the ones chosen by the moderators of the subreddit where the app is
        installed (currently the r/f1visa Spring/Summer 2026 and r/USCIS 2026 megathreads, named in the post&rsquo;s
        Info page and on the website&rsquo;s front page). It does not read other posts, replies, private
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
        <strong>Authors.</strong> The author&rsquo;s Reddit account ID is used only to recognise follow-up posts
        about the same application (for example &ldquo;approved today&rdquo; after an earlier timeline post).
      </p>
      <p>
        <strong>Comment text.</strong> The text of a comment is processed only to extract the fields above. It is not
        stored.
      </p>

      <H2>2. Where the app keeps it</H2>
      <p>
        Only in the app&rsquo;s own storage on Reddit&rsquo;s Developer Platform: the extracted fields, author account
        IDs, and a fingerprint (hash) of each comment&rsquo;s text, used to notice edits. The app sends nothing to any
        server outside Reddit. Its copies expire after 14 days if they stop being refreshed.
      </p>

      <H2>3. Deleted comments and accounts</H2>
      <p>
        The app re-reads every thread about once a day. If a comment is deleted or removed, or its author&rsquo;s
        account is deleted, every record derived from it is deleted from the app&rsquo;s storage at the next read,
        normally within a day. The app then keeps only that comment&rsquo;s ID, for up to 30 days, so it doesn&rsquo;t
        check the same deleted comment again every day.
      </p>

      <H2>4. The post inside Reddit</H2>
      <p>
        The post shows only aggregate numbers (median waits, case counts and the median filing date of recent approvals), never comments or usernames (its Info page also shows an announcement and links written by the subreddit&rsquo;s moderators). Dates
        you enter (to compare your wait with recent approvals, or to write your timeline comment on the Info page) stay
        on your device: they are never sent to the app or stored. Copying that comment puts it on your clipboard; it
        reaches Reddit only if you post it yourself.
      </p>

      <H2>5. This website</H2>
      <p>
        The website shows an archive collected by an earlier version of the project, which read the same megathreads
        up to 21 October 2026. It holds the extracted fields listed in section 1 for each application, with a link to
        the comment on Reddit (where the author&rsquo;s username is shown as usual), but no usernames, account IDs or
        comment text. It is stored with Supabase, a database host, and is <strong>public</strong>: the website reads
        it directly from the database, so anyone can download it through the website or the database&rsquo;s public
        read-only API. The archive is no longer updated, so a comment deleted on Reddit since then is not removed from
        it automatically: ask, as described in section 7, and it will be. Our database host may keep backups for a
        short time after a removal.
      </p>
      <p>The website has no accounts and no sign-in.</p>
      <List>
        <li>
          <strong>Analytics.</strong> It uses Vercel Web Analytics, which does not use cookies. It records the pages
          viewed, the referring page, and your browser, operating system, device type and approximate location
          (country, region, city). Vercel tells visits apart with a hash of the request that it discards after 24
          hours.
        </li>
        <li>
          <strong>Data requests.</strong> Your browser loads the archive directly from Supabase, which, like any web
          server, sees your IP address and browser details.
        </li>
        <li>
          <strong>Browser storage.</strong> Your theme, filter preferences and any dates you enter in &ldquo;Your
          timeline&rdquo; are saved in your own browser&rsquo;s local storage. They are never sent to the tracker or
          anyone else, and you can clear them at any time from the page or your browser settings.
        </li>
      </List>

      <H2>6. How data is used and shared</H2>
      <p>
        The data is used only to produce aggregate processing-time statistics for people applying for OPT and STEM
        OPT, and to link each data point back to the original comment on Reddit.
      </p>
      <p>
        The tracker does <strong>not</strong> sell, license or rent any data, does not use it for advertising, and
        does not use it to train machine-learning or AI models. Apart from the public statistics themselves, data is
        handled only by the services that run the tracker: Reddit (Developer Platform, for the app), and Supabase
        (database) and Vercel (hosting and analytics) for the website.
      </p>

      <H2>7. Your choices</H2>
      <List>
        <li>
          <strong>Delete your comment</strong> on Reddit, and the app removes your data as described in section 3.
        </li>
        <li>
          <strong>Ask to be left out</strong>, of the app, the website archive or both: <Contact /> with a link to the
          comment. It is removed within 30 days, usually much sooner.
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
