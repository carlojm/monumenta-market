// market_map.png is 224 x 256 at 1 pixel per block. Its top-left pixel is
// in-game x -768, z 944 (north is up, so z grows downward).
const ORIGIN = { x: -768, z: 944 };
const IMG_WIDTH = 224;
const IMG_HEIGHT = 256;

// Plot sizes in blocks, measured from the map image.
export const PLOT_SIZE = 8;
export const GUILD_PLOT_SIZE = 13;

// Guild squares line up better drawn one block up and left of their recorded
// NW corner
const GUILD_DRAW_OFFSET = -1;

// Position and size of a plot (x, z = its NW corner) as CSS percentages
// of the map image.
export function plotRect(x, z, isGuild) {
  const size = isGuild ? GUILD_PLOT_SIZE : PLOT_SIZE;
  const offset = isGuild ? GUILD_DRAW_OFFSET : 0;
  return {
    left: `${((x + offset - ORIGIN.x) / IMG_WIDTH) * 100}%`,
    top: `${((z + offset - ORIGIN.z) / IMG_HEIGHT) * 100}%`,
    width: `${(size / IMG_WIDTH) * 100}%`,
    height: `${(size / IMG_HEIGHT) * 100}%`,
  };
}

// The map image's size in blocks (1 pixel each), and a plot's center on it
// in blocks from the image's top-left (the mini-map centers on it, 12/21).
export const MAP_SIZE = { width: IMG_WIDTH, height: IMG_HEIGHT };
export function plotCenter(x, z, isGuild) {
  const size = isGuild ? GUILD_PLOT_SIZE : PLOT_SIZE;
  const offset = isGuild ? GUILD_DRAW_OFFSET : 0;
  return { x: x + offset - ORIGIN.x + size / 2, z: z + offset - ORIGIN.z + size / 2 };
}

// A block position (a player's, 12/23) as CSS percentages of the map image.
export function blockPercent(x, z) {
  return { left: `${((x - ORIGIN.x) / IMG_WIDTH) * 100}%`, top: `${((z - ORIGIN.z) / IMG_HEIGHT) * 100}%` };
}

// A block position in blocks from the map image's top-left (the Locate
// line's ends, 12/23).
export const blockOffset = (x, z) => ({ x: x - ORIGIN.x, z: z - ORIGIN.z });

// The plot a block is in (its drawn square), or null: a path, the plaza, the
// beach. Follow mode (12/24); the server counts visits the same way
// (server/lib/plotVisits.js).
export function plotAt(plots, x, z) {
  return plots.find((p) => {
    const size = p.is_guild ? GUILD_PLOT_SIZE : PLOT_SIZE;
    const offset = p.is_guild ? GUILD_DRAW_OFFSET : 0;
    return x >= p.x + offset && x < p.x + offset + size && z >= p.z + offset && z < p.z + offset + size;
  }) ?? null;
}
