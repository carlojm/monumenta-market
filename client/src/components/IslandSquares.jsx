import { m } from 'motion/react';
import { GUILD_PLOT_SIZE, MAP_SIZE, PLOT_SIZE, blockOffset } from '../lib/coordTransform';
import { isReportedActive } from '../lib/plots';
import './IslandSquares.css';

// Guild squares are drawn a block up and left of their recorded corner, like
// the big map (coordTransform.js). Each square is drawn a little smaller than
// its plot, so neighbours stay apart.
const GUILD_OFFSET = -1;
const GAP = 1.5;

// A plot's square in blocks from the map image's top-left.
function squareOf(p) {
  const size = p.is_guild ? GUILD_PLOT_SIZE : PLOT_SIZE;
  const offset = p.is_guild ? GUILD_OFFSET : 0;
  const { x, z } = blockOffset(p.x + offset, p.z + offset);
  return { x, z, size };
}

// The view: the plots' own bounds plus a block of room, so the picture
// follows the plots if more are added (no island bounds written down). The
// whole map image until they load.
function viewOf(squares) {
  if (!squares.length) return `0 0 ${MAP_SIZE.width} ${MAP_SIZE.height}`;
  const left = Math.min(...squares.map((q) => q.x)) - 1;
  const top = Math.min(...squares.map((q) => q.z)) - 1;
  const right = Math.max(...squares.map((q) => q.x + q.size)) + 1;
  const bottom = Math.max(...squares.map((q) => q.z + q.size)) + 1;
  return `${left} ${top} ${right - left} ${bottom - top}`;
}

// The ripple (12/28): when the island scrolls into view, the squares appear
// from the middle out: each outline fades in, and each gold square grows
// into place a moment later. `custom` is a square's distance from the
// middle (0 to 1), which sets its delay. Variants: the svg's whileInView
// picks "shown", and every square follows.
const RIPPLE = 0.9; // seconds from the middle to the far edge
const SQUARE = {
  hidden: { opacity: 0, scale: 0.4 },
  shown: (d) => ({ opacity: 1, scale: 1, transition: { delay: d * RIPPLE, type: 'spring', stiffness: 380, damping: 22 } }),
};
const OUTLINE = {
  hidden: { opacity: 0 },
  shown: (d) => ({ opacity: 1, transition: { delay: d * RIPPLE * 0.8, duration: 0.3 } }),
};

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
    // key: a fresh svg once the plots arrive, so the in-view check starts
    // then. (If the island was already on screen, it fired before there
    // were squares, and squares added later don't pick it up.)
    <m.svg key={squares.length ? 'plots' : 'empty'} className="island" viewBox={viewOf(squares)} role="img" aria-label={label}
      initial="hidden" whileInView="shown" viewport={{ once: true, amount: 0.4 }}>
      {squares.map((q, i) => (
        <m.rect key={q.id} x={q.x + GAP / 2} y={q.z + GAP / 2} width={q.size - GAP} height={q.size - GAP}
          variants={q.active ? SQUARE : OUTLINE} custom={away[i]}
          className={q.active ? 'island__plot island__plot--active' : 'island__plot'} />
      ))}
    </m.svg>
  );
}

export default IslandSquares;
