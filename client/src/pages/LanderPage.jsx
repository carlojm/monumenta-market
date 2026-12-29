import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { AnimatePresence, LazyMotion, MotionConfig, m } from 'motion/react';
import DynmapDemo from '../components/DynmapDemo';
import EchoText from '../components/EchoText';
import Footer from '../components/Footer';
import IslandSquares from '../components/IslandSquares';
import RecentComments from '../components/RecentComments';
import ReportDemo from '../components/ReportDemo';
import SearchDemo from '../components/SearchDemo';
import StonkChart from '../components/StonkChart';
import { useAccount } from '../lib/account';
import { isReportedActive } from '../lib/plots';
import { plotsResource, useResource } from '../lib/resource';
import { parseUtc, timeAgo } from '../lib/reports';
import { SEARCH_SUGGESTIONS } from '../lib/searchSuggestions';
import './LanderPage.css';

// The 20 gold-dithered screenshots (12/28; originals in art-src/, made with
// the 480px lossy WebP script in claude.md). One shows per visit.
const ART = Array.from({ length: 20 }, (_, i) => `/art/art-${String(i + 1).padStart(2, '0')}-480.webp`);
// Two different ones: the header's and the closing's.
const pickArt = () => {
  const first = Math.floor(Math.random() * ART.length);
  const second = (first + 1 + Math.floor(Math.random() * (ART.length - 1))) % ART.length;
  return [ART[first], ART[second]];
};

// The header's lyric (12/28 trial): short lines from "Enemy" (Imagine
// Dragons and JID), where "look out for yourself" comes from, like the
// sister sites' names. One shows per visit, on wide screens only. Plain
// text: lowercase, no quote marks, only the song's own ! and commas.
const LYRICS = [
  'look out for yourself!',
  'i wake up to the sounds of the silence that allows',
  'for my mind to run around with my ear up to the ground',
  'i\'m searching to behold the stories that are told',
  'tell you you\'re the greatest',
  'but once you turn, they hate us',
  'oh, the misery!',
  'everybody wants to be my enemy!',
  'spare the sympathy!',
  'your words up on the wall as you\'re praying for my fall',
  'i stack it in my mind, and i\'m waiting for the time',
  'i\'m staying where nobody \'posed to be',
  'ready to go whenever, just let me know',  
  'the road is long, so put the pedal into the floor',  
  'the enemy on my trail, my energy unavailable',
  'they wanna plot on my trot to the top',  
  'i\'ve been outta shape, thinking out the box',
  'i\'m an astronaut, i blasted off the planet rock'  
];
const pickLyric = () => LYRICS[Math.floor(Math.random() * LYRICS.length)];

// Four different suggestions, picked at random (a partial shuffle).
const TRY_COUNT = 4;
const pickTries = () => {
  const pool = [...SEARCH_SUGGESTIONS];
  for (let i = 0; i < TRY_COUNT; i++) {
    const j = i + Math.floor(Math.random() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, TRY_COUNT);
};

// The big search bar (12/28). Searching opens the market in the List
// layout (12/29) with the search already in its box (App reads both from
// the navigation state); a suggestion searches at once. The input isn't controlled: the form reads it on submit.
function LanderSearch() {
  const navigate = useNavigate();
  const [tries] = useState(pickTries);
  const go = (search) => navigate('/market', { state: { search, layout: 'list' } });
  const submit = (e) => {
    e.preventDefault();
    go(String(new FormData(e.currentTarget).get('q') ?? '').trim());
  };
  return (
    <div className="lander__search">
      <form role="search" className="lander__search-form" onSubmit={submit}>
        <Search size={20} aria-hidden="true" className="lander__search-icon" />
        <label htmlFor="lander-q" className="visually-hidden">Search shops</label>
        <input id="lander-q" name="q" type="search" placeholder="search shops" autoComplete="off" enterKeyHint="search" />
        <m.button type="submit" className="lander__search-go" aria-label="Search" title="Search" whileTap={{ scale: 0.92 }}>
          <ArrowRight size={20} aria-hidden="true" />
        </m.button>
      </form>
      <div className="lander__try">
        <p id="lander-try">try:</p>
        <ul aria-labelledby="lander-try">
          {tries.map((t) => (
            <li key={t}><m.button type="button" onClick={() => go(t)} whileTap={{ scale: 0.95 }}>{t}</m.button></li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const loadMotionFeatures = () => import('../lib/motionFeatures').then((mod) => mod.default);

// Each section fades up as it scrolls into view, once (motion's
// whileInView: it watches with an IntersectionObserver for us). With reduced
// motion, MotionConfig below drops the movement and keeps the fade.
const REVEAL = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.25 },
  transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
};

// The map section (12/28): the abstract island from the real plots, gold for
// Active by the latest report. The counts come from the plots, so the first
// sentence shows once they've loaded.
function LanderMap() {
  const plots = useResource(plotsResource).data;
  const active = plots.filter(isReportedActive).length;
  // More stats (12/29, wide screens): the shops by their latest report's
  // lock, and the plots with no shop.
  const vacant = plots.filter((p) => !p.shop).length;
  const locked = plots.filter((p) => p.shop && p.latest_report?.lock === 'locked').length;
  const unlocked = plots.filter((p) => p.shop && p.latest_report?.lock === 'unlocked').length;
  const label = plots.length
    ? `Map of the market island: ${plots.length} plots, ${active} reported active`
    : 'Map of the market island';
  return (
    <m.section className="lander__section" aria-labelledby="lander-map-title" {...REVEAL}>
      <div className="lander__section-text">
        <h2 id="lander-map-title">Every plot on the island</h2>
        <p>
          {plots.length > 0 && `There are ${plots.length} plots and ${active} of them are currently active. `}
          Use this site to record and look up information about every shop!
        </p>
        {/* Wide screens only, where the island is much taller than the text. */}
        {plots.length > 0 && (
          <p className="lander__wide-only">
            More stats: {locked} plots are marked as locked. {unlocked} are marked as unlocked. {vacant} are marked
            as vacant.
          </p>
        )}
        <Link to="/market" state={{ layout: 'both' }} className="lander__section-link">Open the map</Link>
      </div>
      <div className="lander__section-visual">
        <IslandSquares plots={plots} label={label} />
      </div>
    </m.section>
  );
}

// The search section (12/28): the demo of a misspelled search finding its
// tag. Mirrored from the map section (the demo on the left on wide screens);
// stacked on phones, where the demo needs the width.
function LanderSearchDemo() {
  return (
    <m.section className="lander__section lander__section--demo lander__section--flip" aria-labelledby="lander-search-title" {...REVEAL}>
      <div className="lander__section-text">
        <h2 id="lander-search-title">Fuzzy search</h2>
        <p>
          Search by shop names, owner names, descriptions, keywords, and comments. Fuzzy search and tag
          suggestions help you find all relevant shops.
        </p>
      </div>
      <div className="lander__section-visual">
        <SearchDemo />
      </div>
    </m.section>
  );
}

// The shop that has gone longest without a report: the one whose latest
// report is the oldest (shops never reported aren't counted). null before
// the plots load.
function leastRecentlyChecked(plots) {
  return plots.filter((p) => p.shop && p.latest_report)
    .reduce((oldest, p) => (!oldest || parseUtc(p.latest_report.created_at) < parseUtc(oldest.latest_report.created_at) ? p : oldest), null);
}

// The report section (12/28): the demo of the plot page's report form. Its
// line first invites a test report; after one, it points to the shop most in
// need of a real one (fading in, so it's noticed).
function LanderReport() {
  const plots = useResource(plotsResource).data;
  const [tested, setTested] = useState(false);
  const stale = tested ? leastRecentlyChecked(plots) : null;
  return (
    <m.section className="lander__section lander__section--demo lander__section--wide lander__section--below" aria-labelledby="lander-report-title" {...REVEAL}>
      <div className="lander__section-text">
        <h2 id="lander-report-title">Report your own findings</h2>
        <p>
          When you visit a shop, leave a quick status report on its page. If you find a locked shop, you can use the
          past reports to figure out if this is a one-off closing or if the shop has been inactive for a long time.
        </p>
        {/* Read out when it changes. The old line fades out, then the new
            one fades in and up (mode="wait": one after the other). */}
        <div aria-live="polite" className="lander__below">
          <AnimatePresence mode="wait" initial={false}>
            {stale ? (
              <m.p key="stale" className="lander__section-aside"
                initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
                Least recently checked: <Link to={`/plot/${stale.id}`}>{stale.id}</Link>,{' '}
                {timeAgo(stale.latest_report.created_at)}. Want to update it?
              </m.p>
            ) : (
              <m.p key="invite" className="lander__section-aside" exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                Test the report feature in this demo
              </m.p>
            )}
          </AnimatePresence>
        </div>
      </div>
      <div className="lander__section-visual">
        <ReportDemo onReport={() => setTested(true)} />
      </div>
    </m.section>
  );
}

// Comments (12/28): the newest few, on the left (the sections zig-zag).
function LanderComments() {
  return (
    <m.section className="lander__section lander__section--demo lander__section--flip lander__section--below" aria-labelledby="lander-comments-title" {...REVEAL}>
      <div className="lander__section-text">
        <h2 id="lander-comments-title">Leave messages</h2>
        <p>
          Does this shop differ from its description? Have a tip for future visitors? Just have something nice to
          say? Use the comment section to leave a quick note.
        </p>
        <p className="lander__section-aside lander__below">
          See all recent comments and edits on the <Link to="/new" state={{ layout: 'list' }}>What's new</Link> page
        </p>
      </div>
      <div className="lander__section-visual">
        <RecentComments />
      </div>
    </m.section>
  );
}

// StonkCo (12/28): their price data, coming to the site. The chart gets a
// wider column (--wide), with more to show than the other demos. "the
// Stonks page" becomes a link once that page exists.
function LanderStonks() {
  return (
    <m.section className="lander__section lander__section--demo lander__section--wide" aria-labelledby="lander-stonks-title" {...REVEAL}>
      <div className="lander__section-text">
        <h2 id="lander-stonks-title">StonkCo integration</h2>
        <p>
          TCL has been collecting price data for years, and now we can see it all in one place. Explore graphs on
          the Stonks page.
        </p>
      </div>
      <div className="lander__section-visual">
        <StonkChart />
      </div>
    </m.section>
  );
}

// An echo line between sections (12/28), animated like the top one, flare
// and all: its line plays in, but only once it scrolls into view (it waits,
// paused, till then), and its glow breathes and drifts as you scroll. The
// glow and flare take the side bars' sky color (LanderPage.css).
function LanderEcho({ children }) {
  const [seen, setSeen] = useState(false);
  return (
    <m.div className={seen ? 'lander__between lander__between--seen' : 'lander__between'}
      viewport={{ once: true, amount: 0.6 }} onViewportEnter={() => setSeen(true)}>
      <EchoText motion="ambient" flare>{children}</EchoText>
    </m.div>
  );
}

// Dynmap (12/28): live players, Locate and Follow mode, with the demo on the
// left (the sections zig-zag).
function LanderDynmap() {
  return (
    <m.section className="lander__section lander__section--demo lander__section--flip" aria-labelledby="lander-dynmap-title" {...REVEAL}>
      <div className="lander__section-text">
        <h2 id="lander-dynmap-title">Dynmap integration</h2>
        <p>
          Lofy fetches Dynmap data every thirty seconds, showing your live location on the market island. If you are
          logged in to the site and on the island, tap the map on any shop's page to see a live route to it. You can
          also enable Follow mode and Lofy will auto-open shop pages as you walk around.
        </p>
      </div>
      <div className="lander__section-visual">
        <DynmapDemo />
      </div>
    </m.section>
  );
}

// The closing (12/28): a last word on accounts beside another screenshot
// (on the right, 12/29, so the zig-zag carries on),
// with the two ways in. Side by side on every screen, like the mockup.
// The second button is your account once you're logged in, else Log in
// (it says Account while that's loading, so Log in doesn't flash).
function LanderClosing({ art }) {
  const { account } = useAccount();
  return (
    <m.section className="lander__closing" aria-labelledby="lander-closing-title" {...REVEAL}>
      <div className="lander__closing-body">
        <h2 id="lander-closing-title">Get started</h2>
        <p>
          Link your Minecraft account and start contributing to the directory. Or check out the market and start making
          reports without an account.
        </p>
        <div className="lander__closing-actions">
          <Link to="/market" state={{ layout: 'both' }} className="lander__cta lander__cta--primary">Open the market</Link>
          <Link to="/account" className="lander__cta">{account === null ? 'Log in' : 'Account'}</Link>
        </div>
      </div>
      <img className="lander__closing-art" src={art} alt="Stylized screenshot from Market Island" width="480" height="480" />
    </m.section>
  );
}

// A 4x4 Bayer matrix (ordered dithering's thresholds), as a tiny SVG image:
// each cell's grey is its threshold. 3px cells, so the dots read as chunky
// pixels like the screenshots' shader.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const CELL = 3;
const BAYER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL * 4}" height="${CELL * 4}" shape-rendering="crispEdges">${
  BAYER.map((v, i) => {
    const grey = Math.round(((v + 0.5) / 16) * 255);
    return `<rect x="${(i % 4) * CELL}" y="${Math.floor(i / 4) * CELL}" width="${CELL}" height="${CELL}" fill="rgb(${grey},${grey},${grey})"/>`;
  }).join('')}</svg>`;

// The side bars' dither falloff (12/28 unslop), as two mask images: a strip
// STRIP cells wide and 4 tall (one matrix repeat, so it tiles down the
// page). A cell is on where the falloff, densest by the bar and gone by the
// strip's far edge, beats its Bayer threshold. LanderPage.css .lander::after
// paints the bars' color through them.
const STRIP = 40;
const ditherStrip = (fromRight) => {
  const cells = [];
  for (let row = 0; row < 4; row++) {
    for (let c = 0; c < STRIP; c++) {
      const density = 0.55 * (1 - c / STRIP) ** 2;
      if ((BAYER[row * 4 + (c % 4)] + 0.5) / 16 < density) {
        const x = (fromRight ? STRIP - 1 - c : c) * CELL;
        cells.push(`<rect x="${x}" y="${row * CELL}" width="${CELL}" height="${CELL}"/>`);
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${STRIP * CELL}" height="${CELL * 4}" shape-rendering="crispEdges">${cells.join('')}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};
// Set as custom properties through React's style (CSSOM, which the CSP allows).
const DITHER_MASKS = { '--dither-left': ditherStrip(false), '--dither-right': ditherStrip(true) };

// The router keeps the window's scroll when the page changes, so a link
// near the bottom here opened the next page partway down. A ref callback's
// cleanup runs when the lander leaves the page: it scrolls to the top
// there, before the next page is drawn and before anything on it (like a
// phone shop card, which remembers the scroll to put it back) reads it.
// Defined out here so React sees the same function every render and only
// calls it on mount and unmount.
const startNextPageAtTop = () => () => window.scrollTo(0, 0);

// The dither filter (12/28), for blurred glows: blur the shape, then keep a
// solid accent pixel wherever its fade beats the Bayer threshold there and
// drop it elsewhere, so a soft fade becomes a dot pattern. Used with CSS
// `filter: url(#lander-dither)`.
function DitherDefs() {
  return (
    <svg className="visually-hidden" aria-hidden="true" focusable="false">
      <filter id="lander-dither" x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceAlpha" stdDeviation="8" result="fade" />
        <feImage href={`data:image/svg+xml,${encodeURIComponent(BAYER_SVG)}`} width={CELL * 4} height={CELL * 4} result="cell" />
        <feTile in="cell" result="bayer" />
        {/* The matrix's grey becomes alpha, so it can be taken from the fade's alpha. */}
        <feColorMatrix in="bayer" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0" result="threshold" />
        <feComposite in="fade" in2="threshold" operator="arithmetic" k2="1" k3="-1" result="above" />
        <feComponentTransfer in="above" result="dots">
          <feFuncA type="linear" slope="1000" />
        </feComponentTransfer>
        <feFlood style={{ floodColor: 'var(--accent)' }} />
        <feComposite in2="dots" operator="in" />
      </filter>
    </svg>
  );
}

// The landing page, being built on an unlinked /lander (12/28) before it
// moves to /. So far: the header (wordmark font in LanderPage.css), the
// search bar and the echo text.
function LanderPage() {
  // Picked once when the page opens (a state initializer, not an effect), so
  // it changes on every visit but not while you're here.
  const [[art, closingArt]] = useState(pickArt);
  const [lyric] = useState(pickLyric);
  // LazyMotion: the m.* components below are small, and motion's features
  // (lib/motionFeatures.js) download separately, only for this page.
  // MotionConfig: every animation follows the system's reduce-motion setting.
  return (
    <LazyMotion features={loadMotionFeatures} strict>
    <MotionConfig reducedMotion="user">
    <div className="lander" style={DITHER_MASKS} ref={startNextPageAtTop}>
      <DitherDefs />
      {/* One grid: phones put the links under the wordmark, level with the
          image's bottom; wider screens put them in a row across the top. */}
      <header className="lander__header">
        <img className="lander__art" src={art} alt="Stylized screenshot from Market Island" width="480" height="480" />
        {/* map: the market in the Map layout (12/29). */}
        <nav className="lander__nav" aria-label="Main">
          <ul>
            <li><Link to="/market" state={{ layout: 'map' }}>map</Link></li>
            <li><Link to="/about">info</Link></li>
            <li><Link to="/account">account</Link></li>
          </ul>
        </nav>
        <p className="lander__lyric">{lyric}</p>
        <div className="lander__logo">
          <div className="lander__logo-mark">
            <span className="lander__logo-echo" aria-hidden="true">lofy</span>
            <h1 className="lander__wordmark">lofy</h1>
          </div>
          <p className="lander__tagline">monumenta market directory</p>
        </div>
        <EchoText motion="ambient" flare className="lander__echo">look out for yourself!</EchoText>
      </header>

      <main className="lander__main">
        <LanderSearch />
        <LanderMap />
        <LanderSearchDemo />
        <LanderEcho>find out for yourself!</LanderEcho>
        <LanderReport />
        <LanderComments />
        <LanderEcho>look out for more!</LanderEcho>
        <LanderStonks />
        <LanderDynmap />
        <LanderClosing art={closingArt} />
      </main>
      <Footer />
    </div>
    </MotionConfig>
    </LazyMotion>
  );
}

export default LanderPage;
