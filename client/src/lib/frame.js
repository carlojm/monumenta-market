// The site's frame (12/29, from the lander): the side lines down both
// edges of the window, and on wide screens their dither falloff
// (index.css, body::before and body::after); also the shop card's default
// banner (PlotDetail.css).

// A 4x4 Bayer matrix (ordered dithering's thresholds). 3px cells, so the
// dots read as chunky pixels like the screenshots' shader. The lander's
// dither filter uses them too.
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const CELL = 3;

// The dither falloff, as two mask images: a strip STRIP cells wide and 4
// tall (one matrix repeat, so it tiles down the page). A cell is on where
// the falloff, densest by the line and gone by the strip's far edge, beats
// its Bayer threshold. CSS paints the lines' color through them.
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

// The same falloff from the top down (12/29): a strip 4 cells wide (one
// matrix repeat, so it tiles across) and DOWN cells tall, densest at the
// top and gone by the bottom. For the shop card's default banner.
const DOWN = 32;
const ditherDown = () => {
  const cells = [];
  for (let r = 0; r < DOWN; r++) {
    for (let col = 0; col < 4; col++) {
      const density = 0.55 * (1 - r / DOWN) ** 2;
      if ((BAYER[(r % 4) * 4 + col] + 0.5) / 16 < density) {
        cells.push(`<rect x="${col * CELL}" y="${r * CELL}" width="${CELL}" height="${CELL}"/>`);
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL * 4}" height="${DOWN * CELL}" shape-rendering="crispEdges">${cells.join('')}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};

// The sky fade's whole cycle (index.css: 60s each way).
const SKY_CYCLE = 120_000; // ms

// When the app starts: the masks, set on the page's root as custom
// properties through the CSSOM (which the CSP allows, unlike a <style>
// tag); and the sky fade moved to where the clock says it is in its cycle,
// so a reload (or another tab) carries on with the same color instead of
// jumping back to the start. (No fade with reduced motion: nothing to move.)
export function setUpFrame() {
  const root = document.documentElement;
  root.style.setProperty('--dither-left', ditherStrip(false));
  root.style.setProperty('--dither-right', ditherStrip(true));
  root.style.setProperty('--dither-down', ditherDown());
  const sky = root.getAnimations().find((a) => a.animationName === 'sky');
  if (sky) sky.currentTime = Date.now() % SKY_CYCLE;
}
