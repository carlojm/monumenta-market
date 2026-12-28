import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import EchoText from '../components/EchoText';
import Footer from '../components/Footer';
import { SEARCH_SUGGESTIONS } from '../lib/searchSuggestions';
import './LanderPage.css';

// The 20 gold-dithered screenshots (12/28; originals in art-src/, made with
// the 480px lossy WebP script in claude.md). One shows per visit.
const ART = Array.from({ length: 20 }, (_, i) => `/art/art-${String(i + 1).padStart(2, '0')}-480.webp`);
const pickArt = () => ART[Math.floor(Math.random() * ART.length)];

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

// The big search bar (12/28). Searching opens the shop list with the search
// already in its box (App reads it from the navigation state); a suggestion
// searches at once. The input isn't controlled: the form reads it on submit.
function LanderSearch() {
  const navigate = useNavigate();
  const [tries] = useState(pickTries);
  const go = (search) => navigate('/', { state: { search } });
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
        <button type="submit" className="lander__search-go" aria-label="Search" title="Search">
          <ArrowRight size={20} aria-hidden="true" />
        </button>
      </form>
      <div className="lander__try">
        <p id="lander-try">try:</p>
        <ul aria-labelledby="lander-try">
          {tries.map((t) => (
            <li key={t}><button type="button" onClick={() => go(t)}>{t}</button></li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// The landing page, being built on an unlinked /lander (12/28) before it
// moves to /. So far: the header (wordmark font in LanderPage.css), the
// search bar and the echo text.
function LanderPage() {
  // Picked once when the page opens (a state initializer, not an effect), so
  // it changes on every visit but not while you're here.
  const [art] = useState(pickArt);
  return (
    <div className="lander">
      {/* One grid: phones put the links under the wordmark, level with the
          image's bottom; wider screens put them in a row across the top. */}
      <header className="lander__header">
        <img className="lander__art" src={art} alt="Stylized screenshot from Market Island" width="480" height="480" />
        {/* map goes to the shop list and map at / until the lander takes / over. */}
        <nav className="lander__nav" aria-label="Main">
          <ul>
            <li><Link to="/">map</Link></li>
            <li><Link to="/about">info</Link></li>
            <li><Link to="/account">account</Link></li>
          </ul>
        </nav>
        <div className="lander__logo">
          <div className="lander__logo-mark">
            <span className="lander__logo-echo" aria-hidden="true">lofy</span>
            <h1 className="lander__wordmark">lofy</h1>
          </div>
          <p className="lander__tagline">monumenta market directory</p>
        </div>
      </header>

      <main className="lander__main">
        <EchoText motion="ambient" flare>look out for yourself!</EchoText>
        <LanderSearch />
        <div className="lander__spacer" aria-hidden="true" />
        <EchoText motion="scroll">look out for yourself!</EchoText>
        <div className="lander__spacer" aria-hidden="true" />
        <EchoText motion="scroll" align="start">look out for yourself!</EchoText>
        <div className="lander__spacer" aria-hidden="true" />
        <EchoText motion="scroll" align="end">look out for yourself!</EchoText>
        <div className="lander__spacer" aria-hidden="true" />
        {/* Logo test (12/28): the other wordmark font, Kdam Thmor Pro. */}
        <div className="lander__font-test">
          <p className="lander__font-name">Kdam Thmor Pro</p>
          <p className="lander__font-sample">lofy</p>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default LanderPage;
