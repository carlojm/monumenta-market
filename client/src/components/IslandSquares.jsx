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

// The lander's abstract island (12/28): every plot as a square where it
// really sits, gold if its latest report says Active, a dark outline
// otherwise. A picture: the label carries the numbers.
function IslandSquares({ plots, label }) {
  const squares = plots.map((p) => ({ ...squareOf(p), id: p.id, active: isReportedActive(p) }));
  return (
    <svg className="island" viewBox={viewOf(squares)} role="img" aria-label={label}>
      {squares.map((q) => (
        <rect key={q.id} x={q.x + GAP / 2} y={q.z + GAP / 2} width={q.size - GAP} height={q.size - GAP}
          className={q.active ? 'island__plot island__plot--active' : 'island__plot'} />
      ))}
    </svg>
  );
}

export default IslandSquares;
