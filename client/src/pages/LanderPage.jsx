import { useState } from 'react';
import EchoText from '../components/EchoText';
import Footer from '../components/Footer';
import './LanderPage.css';

// The 20 gold-dithered screenshots (12/28; originals in art-src/, made with
// the 480px lossy WebP script in claude.md). One shows per visit.
const ART = Array.from({ length: 20 }, (_, i) => `/art/art-${String(i + 1).padStart(2, '0')}-480.webp`);
const pickArt = () => ART[Math.floor(Math.random() * ART.length)];

// The landing page, being built on an unlinked /lander (12/28) before it
// moves to /. So far: the header (Kdam Thmor Pro wordmark) and the echo text.
function LanderPage() {
  // Picked once when the page opens (a state initializer, not an effect), so
  // it changes on every visit but not while you're here.
  const [art] = useState(pickArt);
  return (
    <div className="lander">
      <header className="lander__header">
        <div className="lander__corner">
          <p className="lander__quote">look out for yourself!</p>
          <img className="lander__art" src={art} alt="Stylized screenshot from Market Island" width="480" height="480" />
        </div>
        <h1 className="lander__wordmark">lofy</h1>
      </header>

      <main className="lander__main">
        {/* Logo test (12/28): the runner-up, Gemunu Libre ExtraBold. */}
        <div className="lander__font-test">
          <p className="lander__font-name">Gemunu Libre ExtraBold</p>
          <p className="lander__font-sample">lofy</p>
        </div>
        <EchoText>look out for yourself!</EchoText>
        <div className="lander__spacer" aria-hidden="true" />
        <EchoText motion="scroll">look out for yourself!</EchoText>
        <div className="lander__spacer" aria-hidden="true" />
        <EchoText motion="scroll" align="start">look out for yourself!</EchoText>
        <div className="lander__spacer" aria-hidden="true" />
        <EchoText motion="scroll" align="end">look out for yourself!</EchoText>
        <div className="lander__spacer" aria-hidden="true" />
      </main>
      <Footer />
    </div>
  );
}

export default LanderPage;
