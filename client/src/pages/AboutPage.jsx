import { Link } from 'react-router-dom';
import Footer from '../components/Footer';
import Navbar from '../components/Navbar';
import './AboutPage.css';

// What the site is, how to find shops and help keep them current, what it
// keeps about you, and how to support it.
function AboutPage() {
  return (
    <div>
      <Navbar />
      <main className="about-page">
        <h2>About</h2>
        <p>
          The Monumenta Market Directory is a website now! Through community contribution, we can track every plot on the
          market island. Unlike earlier versions of this project, this website was built with maintainability in mind.
          I've worked to make it as easy as possible for anyone to contribute. It is also easier than ever to find shops and
          see what parts of the island are active.
        </p>

        <h3>Tips for finding shops</h3>
        <ul>
          <li>The search bar will match shop descriptions, names, comments, and all other info found on a shop's page.</li>
          <li>
            Tags may show up as you type. Select them to search by a term's aliases. For example, the Ephemeral Corridors tag
            will also search for Corridors, Roguelike, and other variations.
          </li>
          <li>Filter by status to only see active shops, unlocked shops, etc.</li>
          <li>Sort by last update to see what's changed. Alternatively, see the What's new page for a better activity log.</li>
          <li>Reverse the sort to see oldest updates, if you are looking for neglected plots to contribute info to.</li>
          <li>Star the shops you visit often. You can filter by these shops to create a curated What's new feed!</li>
          <li>On the map, the shops you searched for are circled. Click a square to open its shop.</li>
        </ul>

        <h3>Tips for keeping it current</h3>
        <ul>
          <li>
            Just visited a shop? Report what it looks like now (active, locked, vacant, etc.) from its card. More reports help
            future visitors figure out how active a shop really is.
          </li>
          <li>
            With a linked account, you can leave a note on a shop in the form of a comment. This is great for quick addendums
            or guidance for other players using this shop.
          </li>
          <li>
            For bigger changes, press Edit to suggest new information. These have to be reviewed by the shop owner or a
            moderator before going live.
          </li>
          <li>Shop owners and maintainers can edit their own shop directly and review suggested edits.</li>
          <li>
            Shop pages can be customized through their icon, image gallery, and message of the day. More customization on the
            way!
          </li>
          <li>Closed shops and past edits can be viewed in each plot's History tab.</li>
        </ul>

        <h3>Accounts and privacy</h3>
        <p>
          An account is just your Minecraft name and a password. Join this site's URL like you would a Minecraft server to get
          a one-time code and verify your username (see <Link to="/account?tab=link">Link a new account</Link>).
        </p>
        <p>
          The site keeps your Minecraft name and ID, an encrypted copy of your password, and a history of your comments and
          edits. IP addresses and any other information are not stored. Deleting your account turns your comments and edit
          attributions anonymous. Votes on comments are not shown publicly.
        </p>
        <p>
          Your Minecraft username will be shown next to your comments and edits. If you are a shop owner, you will
          automatically receive permission to freely edit your own shop and review edits suggested by others.
        </p>

        <h3>Support</h3>
        <p>
          If the directory has saved you some walking, you can support me on <a href="https://ko-fi.com/carlojm">Ko-fi</a>. I
          would like to expand this project with better data collection, possibly through a client side mod. If you are
          interested in more, show your support here!
        </p>

        <h3>Credits and Attribution</h3>
        <p>This is a fan project not affiliated with Team Monumenta, Mojang, or Minecraft.</p>
        <p>Thanks to beta testers: weekendtech, Endertective</p>
        <p>Code written with AI assistance. No generative AI used. Designed and orchestrated by ME! carlo_m</p>
      </main>
      <Footer />
    </div>
  );
}

export default AboutPage;
