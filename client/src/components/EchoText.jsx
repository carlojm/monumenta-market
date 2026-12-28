import './EchoText.css';

// The "echo" text (12/28, the lander's Y2K look; .claude/deepdivingtext.md):
// a small, sharp, letter-spaced line with a huge blurred gold copy of itself
// behind it, drifting at a different speed, which reads as depth. Pure CSS.
// The copy is aria-hidden, so screen readers read the line once.
//
// motion: 'once' plays on load (under 5s, so it needs no pause button under
// WCAG 2.2.2) and settles; 'scroll' drifts as the page scrolls, so the
// reader moves it. Reduced motion shows the resting look.
// 'ambient' (12/28): the line plays in once; the ghost (decorative, behind)
// slowly breathes and drifts on its own, and scrolling adds a push on top.
// flare: lens-flare circles of telescoping sizes, drifting at different
// speeds and directions (parallax).
// align: on wide screens the echo is a phone-sized box with faded sides;
// 'center', 'start' or 'end' places that box (phones always center).
function EchoText({ children, motion = 'once', align = 'center', flare = false, className = '' }) {
  return (
    <div className={`echo echo--${motion} echo--${align}${flare ? ' echo--flare' : ''} ${className}`}>
      <span className="echo__ghost" aria-hidden="true">{children}</span>
      {flare && (
        <span className="echo__flare" aria-hidden="true">
          <span /><span /><span /><span />
        </span>
      )}
      <p className="echo__front">{children}</p>
    </div>
  );
}

export default EchoText;
