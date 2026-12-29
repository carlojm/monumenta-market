// The lander's abstract island (12/28): where each plot's square sits, in
// blocks from the map image's top-left, and the view that fits them all.
// Used by IslandSquares and DynmapDemo.

import { GUILD_PLOT_SIZE, MAP_SIZE, PLOT_SIZE, blockOffset } from './coordTransform';

// Guild squares are drawn a block up and left of their recorded corner, like
// the big map (coordTransform.js). Each square is drawn a little smaller than
// its plot, so neighbours stay apart.
const GUILD_OFFSET = -1;
export const GAP = 1.5;

// A plot's square in blocks from the map image's top-left.
export function squareOf(p) {
  const size = p.is_guild ? GUILD_PLOT_SIZE : PLOT_SIZE;
  const offset = p.is_guild ? GUILD_OFFSET : 0;
  const { x, z } = blockOffset(p.x + offset, p.z + offset);
  return { x, z, size };
}

// The view: the plots' own bounds plus a block of room, so the picture
// follows the plots if more are added (no island bounds written down). The
// whole map image until they load.
export function viewOf(squares) {
  if (!squares.length) return `0 0 ${MAP_SIZE.width} ${MAP_SIZE.height}`;
  const left = Math.min(...squares.map((q) => q.x)) - 1;
  const top = Math.min(...squares.map((q) => q.z)) - 1;
  const right = Math.max(...squares.map((q) => q.x + q.size)) + 1;
  const bottom = Math.max(...squares.map((q) => q.z + q.size)) + 1;
  return `${left} ${top} ${right - left} ${bottom - top}`;
}
