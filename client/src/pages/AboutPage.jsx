import { useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowDownUp, BadgeCheck, ChevronRight, Clock, Coffee, Eye, History, ListFilter, Map as MapIcon, MessageSquare, Paintbrush,
  Pencil, Search, Star, Tag,
} from 'lucide-react';
import Footer from '../components/Footer';
import Navbar from '../components/Navbar';
import Sparkles from '../components/Sparkles';
import './AboutPage.css';
import PageTitle from '../components/PageTitle';

// A tip, with its icon in a muted column on the left (the same icons as the
// buttons it talks about, where there is one).
function Tip({ icon: Icon, children }) {
  return (
    <li>
      <Icon size={16} aria-hidden="true" className="about-page__icon" />
      <span>{children}</span>
    </li>
  );
}

// A section folded away under its heading (1/1, like the Stonks page's
// notes: .fold in index.css). The heading stays a heading inside the
// summary, so it's still in the page's outline.
function Fold({ title, children }) {
  return (
    <details className="about-page__fold fold">
      <summary><ChevronRight size={16} aria-hidden="true" /><h3>{title}</h3></summary>
      {children}
    </details>
  );
}

// What the site is, how to find shops and help keep them current, what it
// keeps about you, and how to support it.
function AboutPage() {
  // The footer's "Become a Supporter" (/about#support): scroll to Support.
  // The router doesn't go to a #part by itself. Runs again for each visit
  // to the address (key), so a second click from this page works too.
  const { hash, key } = useLocation();
  const supportMounted = useCallback((heading) => {
    if (heading && hash === '#support') heading.scrollIntoView({ block: 'start' });
  }, [hash, key]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page">
      <PageTitle name="About" />
      <Navbar />
      <main className="about-page">
        <h2>About</h2>
        <p>
          The Monumenta Market Directory is a website now! Through community contribution, we can track every plot on the
          market island. Unlike earlier versions of this project, this website was built with maintainability in mind.
          I've worked to make it as easy as possible for anyone to contribute. It is also easier than ever to find shops and
          see what parts of the island are active.
        </p>

        <Fold title="Tips for finding shops">
          <ul className="about-page__tips">
            <Tip icon={Search}>
              The <strong>search bar</strong> will match shop descriptions, names, comments, and all other info found on a
              shop's page.
            </Tip>
            <Tip icon={Tag}>
              <strong>Tags</strong> may show up as you type. Select them to search by a term's aliases. For example, the
              Ephemeral Corridors tag will also search for Corridors, Roguelike, and other variations.
            </Tip>
            <Tip icon={ListFilter}><strong>Filter</strong> by status to only see active shops, unlocked shops, etc.</Tip>
            <Tip icon={ArrowDownUp}>
              <strong>Sort by last update</strong> to see what's changed. Alternatively, see the <strong>What's new</strong> page
              for a better activity log.
            </Tip>
            <Tip icon={Clock}>
              <strong>Reverse the sort</strong> to see oldest updates, if you are looking for neglected plots to contribute info
              to.
            </Tip>
            <Tip icon={Star}>
              <strong>Star</strong> the shops you visit often. You can filter by these shops to create a curated What's new feed!
            </Tip>
            <Tip icon={MapIcon}>
              On the <strong>map</strong>, the shops you searched for are circled. Click a square to open its shop.
            </Tip>
          </ul>
        </Fold>

        <Fold title="Tips for keeping it current">
          <ul className="about-page__tips">
            <Tip icon={Eye}>
              Just visited a shop? <strong>Report</strong> what it looks like now (active, locked, WIP, etc.) from its card.
              More reports help future visitors figure out how active a shop really is.
            </Tip>
            <Tip icon={MessageSquare}>
              With a linked account, you can leave a note on a shop in the form of a <strong>comment</strong>. This is great
              for quick addendums or guidance for other players using this shop.
            </Tip>
            <Tip icon={Pencil}>
              For bigger changes, press <strong>Edit</strong> to suggest new information. These have to be reviewed by the shop
              owner or a moderator before going live.
            </Tip>
            <Tip icon={BadgeCheck}>
              <strong>Shop owners and maintainers</strong> can edit their own shop directly and review suggested edits.
            </Tip>
            <Tip icon={Paintbrush}>
              Shop pages can be <strong>customized</strong> through their icon, image gallery, and message of the day. More
              customization on the way!
            </Tip>
            <Tip icon={History}>
              Closed shops and past edits can be viewed in each plot's <strong>History</strong> tab.
            </Tip>
          </ul>
        </Fold>

        {/* Sparkles, like a supporter's shop (Sparkles.jsx). */}
        <h3 id="support" ref={supportMounted}><Sparkles small>Support</Sparkles></h3>
        <p>
          If the directory has saved you some walking, you can support me on <a href="https://ko-fi.com/carlojm">Ko-fi</a>.
          For $5, you will be marked on the site as a Lofy Supporter. Currently, this means you get sparkles on your shop
          card and shop embed image, and a label next to your name. I will work on more fun effects and customization soon.
        </p>
        <p>
          I would like to expand this project with better data collection, possibly through a client side mod. If you are
          interested in more and want to motivate future development, show your support here! Please attach your Minecraft
          username if you would like to be given the supporter flair.
        </p>
        <a className="about-page__kofi" href="https://ko-fi.com/carlojm">
          <Coffee size={20} aria-hidden="true" />
          Support me on Ko-fi
        </a>

        <h3>Accounts and privacy</h3>
        <p>
          An account is just your Minecraft name and a password. Join this site's URL like you would a Minecraft server to get
          a one-time code and verify your username (see <Link to="/account?tab=link">Link a new account</Link>).
        </p>
        <p>
          The site keeps your Minecraft name and ID, a scrambled, one-way copy of your password, and a history of your comments and
          edits. <strong>IP addresses are not stored.</strong> Deleting your account turns your comments and edit
          attributions anonymous. Votes on comments are not shown publicly.
        </p>
        <p>
          Your Minecraft username will be shown next to your comments and edits. If you are a shop owner, you will
          automatically receive permission to freely edit your own shop and review edits suggested by others.
        </p>
        <p>
          For more details, see the <Link to="/privacy">Privacy policy</Link> and <Link to="/terms">Terms of Service</Link>.
        </p>

        <h3>Credits and Attribution</h3>
        <p>This is a fan project not affiliated with Team Monumenta, Mojang, or Minecraft.</p>
        <p>Stonk page custom item sprites are created by the Monumenta resource pack team. Minecraft vanilla sprites are the property of Mojang Studios / Microsoft and are used here for fan purposes only.</p>
        <p>Stonk data contributed by StonkCo's maintainers in [TCL].</p>
        <p>Thanks to beta testers: weekendtech, Endertective, YezXD, Caelesta, TennoClock, notxcarter, Luhein</p>
        <p>Elements of the landing page inspired by the beautiful <a href="https://insertcredit.com">Insert Credit</a> site and works by <a href="https://www.instagram.com/nohluhn/">Nohluhn</a>.</p>
        <p>Code written with AI assistance. No generative AI used. Designed and orchestrated by ME! carlo_m</p>
      </main>
      <Footer />
    </div>
  );
}

export default AboutPage;
