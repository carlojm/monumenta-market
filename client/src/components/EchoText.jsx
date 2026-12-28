import './EchoText.css';

// The "echo" text (12/28, the lander's Y2K look; .claude/deepdivingtext.md):
// a small, sharp, letter-spaced line with a huge blurred gold copy of itself
// behind it, drifting at a different speed, which reads as depth. Pure CSS.
// The copy is aria-hidden, so screen readers read the line once.
//
// motion: 'once' plays on load (under 5s, so it needs no pause button under
// WCAG 2.2.2) and settles; 'scroll' drifts as the page scrolls, so the
// reader moves it. Reduced motion shows the resting look.
// align: on wide screens the echo is a phone-sized box with faded sides;
// 'center', 'start' or 'end' places that box (phones always center).
function EchoText({ children, motion = 'once', align = 'center', className = '' }) {
  return (
    <div className={`echo echo--${motion} echo--${align} ${className}`}>
      <span className="echo__ghost" aria-hidden="true">{children}</span>
      <p className="echo__front">{children}</p>
    </div>
  );
}

export default EchoText;
