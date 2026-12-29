import { GAP, squareOf, viewOf } from '../lib/island';
import { isReportedActive } from '../lib/plots';
import './IslandSquares.css';

// The ripple (12/28): when the island scrolls into view, the squares appear
// from the middle out: each outline fades in, and each gold square grows
// into place a moment later. Each square's --d is its distance from the
// middle (0 to 1), which sets its delay in IslandSquares.css.
//
// 12/29: this was motion's whileInView handing "shown" down to all 168
// squares, and after going back to the page that hand-off was sometimes
// lost, leaving every square invisible. Now the browser's own
// IntersectionObserver watches the island (started from this ref callback)
// and adds one class, island--shown; CSS does the rest. The cleanup stops watching if the island leaves the
// page first.
function showWhenSeen(svg) {
  const watch = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    svg.classList.add('island--shown');
    watch.disconnect();
  }, { threshold: 0.4 });
  watch.observe(svg);
  return () => watch.disconnect();
}

// How far each square is from the middle of them all, 0 to 1.
function distances(squares) {
  if (!squares.length) return [];
  const cx = squares.reduce((n, q) => n + q.x + q.size / 2, 0) / squares.length;
  const cz = squares.reduce((n, q) => n + q.z + q.size / 2, 0) / squares.length;
  const far = squares.map((q) => Math.hypot(q.x + q.size / 2 - cx, q.z + q.size / 2 - cz));
  const max = Math.max(...far) || 1;
  return far.map((f) => f / max);
}

// The lander's abstract island (12/28): every plot as a square where it
// really sits, gold if its latest report says Active, a dark outline
// otherwise. A picture: the label carries the numbers.
function IslandSquares({ plots, label }) {
  const squares = plots.map((p) => ({ ...squareOf(p), id: p.id, active: isReportedActive(p) }));
  const away = distances(squares);
  return (
    // key: a fresh svg once the plots arrive, so the watching (and the
    // ripple) starts over then instead of the squares just popping in.
    <svg key={squares.length ? 'plots' : 'empty'} ref={showWhenSeen} className="island" viewBox={viewOf(squares)} role="img" aria-label={label}>
      {squares.map((q, i) => (
        <rect key={q.id} x={q.x + GAP / 2} y={q.z + GAP / 2} width={q.size - GAP} height={q.size - GAP}
          style={{ '--d': away[i] }} className={q.active ? 'island__plot island__plot--active' : 'island__plot'} />
      ))}
    </svg>
  );
}

export default IslandSquares;
