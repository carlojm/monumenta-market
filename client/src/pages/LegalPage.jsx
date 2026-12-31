import { Link } from 'react-router-dom';
import Footer from '../components/Footer';
import Navbar from '../components/Navbar';
import './AboutPage.css';
import PageTitle from '../components/PageTitle';

// Terms and Privacy (12/23): adapted from the 37signals policies
// (github.com/basecamp/policies, CC BY 4.0, which asks for the credit line at
// the end). Same reading column as About. Each page has its own date
// (`updated`): change it with any real change to that text.

// Where questions and takedowns go: the Report a problem form.
const Report = () => <Link to="/report">Report a problem</Link>;

function LegalPage({ title, updated, children }) {
  return (
    <div className="page">
      <PageTitle name={title} />
      <Navbar />
      <main className="about-page">
        <h2>{title}</h2>
        <p className="about-page__muted">Last updated: {updated}</p>
        {children}
        <hr />
        <p className="about-page__muted">
          Adapted from the <a href="https://github.com/basecamp/policies">37signals policies</a>, used
          under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. We have changed them to fit this site.
        </p>
      </main>
      <Footer />
    </div>
  );
}

export function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="December 23, 2026">
      <p>
        Thank you for using the Monumenta Market Directory / Lofy. This is a free fan project run by one person, not a company, and
        it is not affiliated with Team Monumenta, Mojang or Minecraft. These terms keep things fair for everyone who uses it.
      </p>
      <p>
        When we say "we" or "us", we mean the Monumenta Market Directory / Lofy and the person who runs it. When we say "you", we
        mean anyone who visits the site or has an account.
      </p>
      <p>
        We may update these terms. When we make a significant change, we'll update the date at the top of this page. Using
        the site after a change means you agree to the latest terms. If we don't enforce part of these terms at some point,
        that does not mean we've given it up. <strong>These terms include a limitation of our liability.</strong>
      </p>

      <h3>Who can use the site</h3>
      <ol>
        <li>You must be 13 or older.</li>
        <li>You must be a human. Accounts made by bots or other automated methods aren't allowed.</li>
        <li>
          Your account is linked to a Minecraft account you own. You're responsible for keeping your password safe, and for
          everything posted from your account.
        </li>
      </ol>

      <h3>What's not allowed</h3>
      <p>When you use the site, you may not:</p>
      <ul>
        <li>Collect information about other players from the site, or use it to track them.</li>
        <li>Get around, disable or interfere with the site's security features or limits.</li>
        <li>Trick or mislead us or other players, including false reports, false edits, or pretending to be someone else.</li>
        <li>Upload malware, or anything that tracks the people who view it.</li>
        <li>Put an unreasonable load on the site or its servers.</li>
        <li>Harass, threaten or intimidate anyone, including the moderators.</li>
        <li>Post anything you don't have the right to share, or that breaks the law.</li>
      </ul>
      <p>Accounts that break these rules may be banned without notice.</p>

      <h3>What you post</h3>
      <ol>
        <li>
          What you post (edits, comments, reports, screenshots) stays yours. By posting it, you let us store, show and copy it
          as needed to run the site, including keeping it in a shop's history.
        </li>
        <li>Shop pages are shared. Anyone with an account can suggest changes, and moderators review them.</li>
        <li>
          We don't check everything before it appears, but we may remove any content or turn down any edit at our discretion.
        </li>
      </ol>

      <h3>Copyright</h3>
      <p>
        If you believe something on the site infringes your copyright, use <Report />. Tell us what the work is, where it
        appears on the site, and that you own it or are allowed to act for the owner. Leave an email if you'd like a reply.
        We'll remove material that infringes.
      </p>
      <p>If something you posted was removed and you believe that was a mistake, tell us the same way.</p>

      <h3>Your account</h3>
      <ol>
        <li>You can delete your account at any time from your account page.</li>
        <li>
          We may suspend or ban an account, or remove its content, at any time, for any reason, including breaking these
          terms.
        </li>
      </ol>

      <h3>Changes to the site</h3>
      <p>
        The site is a hobby project. We may change or shut down any part of it at any time, with or without notice. The
        site's depiction of the market may lag behind the real market island and any changes Team Monumenta makes to its
        systems.
      </p>

      <h3>No guarantees</h3>
      <p>
        Shop information is added by players and may be wrong or out of date: check in game before you rely on it. The site
        is provided "as is" and "as available". Like any software it has bugs, and we can't promise to fix every one.
      </p>

      <h3>Liability</h3>
      <p>
        <strong>
          You understand and agree that we shall not be liable, in law or in equity, to you or to any third party for any
          direct, indirect, incidental, lost profits, special, consequential, punitive or exemplary damages, including, but
          not limited to, damages for loss of profits, goodwill, use, data or other intangible losses (even if we have been
          advised of the possibility of such damages), resulting from: (i) the use or the inability to use the site; (ii) the
          cost of procurement of substitute goods and services resulting from any goods, data, information or services
          purchased or obtained or messages received or transactions entered into through or from the site; (iii)
          unauthorized access to or alteration of your transmissions or data; (iv) statements or conduct of any third party
          on the site; (v) or any other matter relating to these terms or the site, whether as a breach of contract, tort
          (including negligence whether active or passive), or any other theory of liability.
        </strong>
      </p>
      <p>If you have a question about these terms, use <Report />.</p>
    </LegalPage>
  );
}

export function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="December 30, 2026">
      <p>
        The site is built to know as little about you as possible. You can browse without an account. There are no ads and
        no analytics or tracking of how you use the site, and we never sell your data. In the game, we keep a history of
        visits to the market island (see Players on the map).
      </p>

      <h3>What we collect and why</h3>
      <h4>Your account</h4>
      <p>
        When you link your Minecraft account, we store your Minecraft name and its UUID (the public ID Mojang gives every
        account), so the site knows it's you. Your password is stored only as a scrambled hash, never as the password
        itself. We never ask for your email or real name.
      </p>
      <p>We show your Minecraft head next to your name, fetched from Mojang using your UUID.</p>

      <h4>Signing in</h4>
      <p>One cookie keeps you signed in. It holds a random key and nothing else. The site sets no other cookies.</p>

      <h4>What you post</h4>
      <p>
        Edits, comments and screenshots show your Minecraft name. Shop pages keep a history of past versions. Status
        reports (active, locked and so on) are not tied to your account.
      </p>

      <h4>Report a problem</h4>
      <p>
        When you report a problem, we store your message and, if you pick one, the shop it's about. You can leave an email
        if you'd like a reply. Only the admin can see it, and it is deleted when the report is resolved.
      </p>

      <h4>IP addresses</h4>
      <p>
        We use your IP address for a moment to limit how often things can be tried, such as failed sign-ins or spammed
        actions. It is never saved in our database or written to our logs.
      </p>

      <h4>Players on the map</h4>
      <p>
        The map can show players who are on the market island right now, from Monumenta's public Dynmap. Follow mode and
        the Open Shop I'm In buttons take your position from the same data.
      </p>
      <p>
        We also keep a history of visits to the market. Every 30 seconds, we note which plot each player on the island is
        standing in. Each visit is stored with the player's UUID, the plot, and when the visit started and ended. We keep
        this history indefinitely.
      </p>
      <p>
        Visit stats on the site only show aggregate totals, such as how many people visited a shop. They never show who.
        If you are signed in with a linked account, you can see your own visit history data.
      </p>
      <p>
        To opt out, turn off visit history on your account page. Your visit history is deleted and your visits are no
        longer recorded for the aggregate data. Without an account, use <Report />.
      </p>

      <h4>In your browser</h4>
      <p>
        Starred shops, a few settings, and when you last reported each shop are kept in your browser only. They're never
        sent to us.
      </p>

      <h3>Who sees your information</h3>
      <p>
        Anyone can see what you post, with your Minecraft name. Moderators also see suggested edits and problem reports, so
        they can review them, and keep a private log of changes and comments that shows who made them. Only the admin sees
        emails left on problem reports.
      </p>
      <p>Your visit history is shown only to you. The admin can access it in the database, as with all data the site keeps.</p>
      <p>We use a few services to run the site:</p>
      <ul>
        <li><strong>Fly.io</strong> hosts the site and its database in the United States.</li>
        <li>
          <strong>Cloudflare R2</strong> stores uploaded images, player heads and database backups. Your browser loads
          images from it.
        </li>
        <li>
          <strong>Mojang</strong> is asked for player names and skins by our server using your UUID, and for the UUID of
          each player seen on the market island, using their name.
        </li>
        <li>
          <strong>Monumenta's Dynmap</strong> is where our server gets the map image and the players on the island. Your
          browser never contacts it.
        </li>
      </ul>
      <p>
        These services may see your IP address when they deliver pages or images to you, under their own privacy policies.
        The site's fonts are hosted on our own server.
      </p>
      <p>
        <strong>When required by law.</strong> We'll share data only when legally compelled, and then only the minimum
        needed.
      </p>

      <h3>Deleting your data</h3>
      <p>You can delete your account at any time from your account page. When you do:</p>
      <ul>
        <li>Your account, password and sign-in are deleted.</li>
        <li>
          Your comments stay, shown with your name removed. To remove them from the site, delete them before you delete your
          account.
        </li>
        <li>Your votes on comments stay, so comments keep their status.</li>
        <li>
          Your edits stay in each shop's history, with your name removed. Suggestions still waiting for review are withdrawn.
        </li>
        <li>The moderators' private log keeps your name on past changes, and a copy of comments you posted or deleted.</li>
        <li>
          Your visit history is deleted and your visits stop being recorded if you decide to opt out before account
          deletion.
        </li>
      </ul>
      <p>
        Nightly backups are kept for 30 days, and one a month is kept for a year, so deleted data can remain in backups for
        up to a year before it is gone for good.
      </p>
      <p>
        You can also delete your own comments at any time. For anything else, such as removing a screenshot of you or media
        that belongs to you, use <Report />.
      </p>

      <h3>How we secure your data</h3>
      <p>
        All data travels between your browser and the site over an encrypted connection (HTTPS). Passwords are stored only
        as hashes, and the sign-in cookie can't be read by scripts on the page.
      </p>

      <h3>Children's privacy</h3>
      <p>
        The site is for people 13 and older. We don't knowingly collect data from children under 13. If you believe a child
        has an account, use <Report /> and we'll remove it.
      </p>

      <h3>Changes and questions</h3>
      <p>
        We may update this policy when the site changes. When we make a significant change, we'll update the date at the
        top of this page.
      </p>
      <p>If you have a question about this policy or your data, use <Report />.</p>
    </LegalPage>
  );
}
