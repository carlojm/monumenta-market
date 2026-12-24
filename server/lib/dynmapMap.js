// server/lib/dynmapMap.js
//
// The Dynmap map image (12/23): once a day, the market island's tiles from
// Monumenta's Dynmap, stitched into one picture and brightened to daytime.
// The site offers it beside the Xaero export (the map's Xaero | Dynmap switch).
//
// The plots world's "flat" map is top-down at 4 pixels a block, in 128-pixel
// tiles (32 blocks). Tile (tx, ty) covers x from 32·tx and z from
// -32·(ty + 1) (its north edge) to -32·ty, and lives at tiles/Project_Epic-plots/flat/{tx>>5}_{ty>>5}/{tx}_{ty}.jpg.
// Tiles never rendered (open sea) are 404s and become Dynmap's background.
//
// The map is always rendered at night (their "monumenta" lighting). Each
// colour channel goes through a fixed table (dynmapColors.json) that maps the
// night colours onto the Xaero export's daytime ones, matched by rank
// (histogram matching), made once from both images on 12/23. Light sources
// still show a faint glow.
//
// Polite by design: one tile at a time with a pause, a plain user agent, and
// each request asks for the tile only if it changed (ETag). All or nothing:
// if any tile fails, the last good image stays.
//
// Tests point DYNMAP_URL at a fake Dynmap; in TEST_MODE nothing reaches the
// real one.

import fs from 'node:fs';
import sharp from 'sharp';
import db from '../db/init.js';
import { TEST_MODE } from './env.js';
import { putFile, removeFiles, urlFor } from './imageStore.js';

const DYNMAP_URL = process.env.DYNMAP_URL ?? (TEST_MODE ? '' : 'https://map.playmonumenta.com');
export const dynmapEnabled = /^https?:\/\//.test(DYNMAP_URL);

// The area of the Xaero export (client/src/lib/coordTransform.js): 224 × 256
// blocks from x -768, z 944. In tiles: 7 across, 9 down, starting 16 blocks
// above the island's top edge.
const ORIGIN = { x: -768, z: 944 };
const BLOCKS = { width: 224, height: 256 };
const PX = 4; // pixels a block
const TILE = 128; // pixels
const TX = { from: Math.floor(ORIGIN.x / 32), to: Math.floor((ORIGIN.x + BLOCKS.width - 1) / 32) }; // -24..-18
const TY = { from: Math.floor(-ORIGIN.z / 32), to: Math.floor(-(ORIGIN.z + BLOCKS.height - 1) / 32) }; // -30..-38
const TOP_Z = -32 * (TY.from + 1); // z at the top (north edge) of the first row: 928
const SEA = { r: 0x1f, g: 0x21, b: 0x22 }; // Dynmap's background, for never-rendered tiles

const PAUSE_MS = TEST_MODE ? 0 : 500; // about 2 tiles a second
const TIMEOUT_MS = 10_000;
const USER_AGENT = 'Monumenta Market Directory (fan site; one fetch of the market island a day)';
const RUN_AT_UTC_HOUR = 5; // after the 4am backup
const KEEP = 2; // images kept in storage (the newest, and the one before in case it's bad)

const COLORS = JSON.parse(fs.readFileSync(new URL('./dynmapColors.json', import.meta.url)));
const LUT = [COLORS.r, COLORS.g, COLORS.b];

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const tileUrl = (tx, ty) => `${DYNMAP_URL}/tiles/Project_Epic-plots/flat/${tx >> 5}_${ty >> 5}/${tx}_${ty}.jpg`;

const latest = db.prepare('SELECT * FROM map_images ORDER BY id DESC LIMIT 1');
const older = db.prepare('SELECT id, storage_key FROM map_images ORDER BY id DESC LIMIT -1 OFFSET ?');
const insert = db.prepare('INSERT INTO map_images (storage_key, checked_at) VALUES (?, CURRENT_TIMESTAMP)');
const checked = db.prepare('UPDATE map_images SET checked_at = CURRENT_TIMESTAMP WHERE id = ?');
const forget = db.prepare('DELETE FROM map_images WHERE id = ?');

// The last tiles fetched, with their ETags, so unchanged ones aren't sent
// again (in memory: after a restart, the first run fetches them all).
const cache = new Map();

// One tile: its JPEG bytes, null when never rendered, and whether it changed.
async function fetchTile(tx, ty) {
  const key = `${tx}_${ty}`;
  const known = cache.get(key);
  const res = await fetch(tileUrl(tx, ty), {
    headers: { 'User-Agent': USER_AGENT, ...(known?.etag && { 'If-None-Match': known.etag }) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'error',
  });
  if (res.status === 304 && known) return { body: known.body, changed: false };
  if (res.status === 404) {
    const changed = known?.body !== null;
    cache.set(key, { etag: null, body: null });
    return { body: null, changed };
  }
  if (!res.ok) throw new Error(`tile ${key}: HTTP ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  cache.set(key, { etag: res.headers.get('etag'), body });
  return { body, changed: true };
}

// The tiles in one picture, cropped to the Xaero export's area and
// brightened (each pixel through the colour table), as lossless WebP.
async function stitch(tiles) {
  const cols = TX.to - TX.from + 1;
  const rows = TY.from - TY.to + 1;
  const layers = [];
  for (const { tx, ty, body } of tiles) {
    if (!body) continue;
    layers.push({ input: await sharp(body).removeAlpha().toBuffer(), left: (tx - TX.from) * TILE, top: (TY.from - ty) * TILE });
  }
  // Two passes: sharp crops before it composites, whatever order they're
  // written in, so the crop needs the pasted tiles as its input.
  // Compositing adds an alpha channel, so the second pass reads the first's
  // real channel count and drops it.
  const canvas = { width: cols * TILE, height: rows * TILE, channels: 3 };
  const grid = await sharp({ create: { ...canvas, background: SEA } }).composite(layers).raw()
    .toBuffer({ resolveWithObject: true });
  const { data, info } = await sharp(grid.data, { raw: grid.info })
    .extract({ left: 0, top: (ORIGIN.z - TOP_Z) * PX, width: BLOCKS.width * PX, height: BLOCKS.height * PX })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 3) {
    data[i] = LUT[0][data[i]];
    data[i + 1] = LUT[1][data[i + 1]];
    data[i + 2] = LUT[2][data[i + 2]];
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ lossless: true }).toBuffer();
}

let job = null; // one at a time; kept in memory (one server)

// The current or last run, for the Tools tab.
export const mapJob = () => job;

// The image the site shows: its address and when it was last checked.
export function mapImage() {
  const row = latest.get();
  return row ? { url: urlFor(`${row.storage_key}.webp`), created_at: row.created_at, checked_at: row.checked_at } : null;
}

// Fetches every tile, and saves a new image if any changed. Returns the
// job, or null if one is already running.
export function startMapJob() {
  if (job?.running) return null;
  job = { running: true, done: 0, total: (TX.to - TX.from + 1) * (TY.from - TY.to + 1), changed: 0, error: null,
    saved: false, started_at: new Date().toISOString(), finished_at: null };
  const run = job;
  (async () => {
    try {
      const tiles = [];
      for (let ty = TY.from; ty >= TY.to; ty--) {
        for (let tx = TX.from; tx <= TX.to; tx++) {
          const { body, changed } = await fetchTile(tx, ty);
          tiles.push({ tx, ty, body });
          if (changed) run.changed++;
          run.done++;
          await pause(PAUSE_MS);
        }
      }
      const current = latest.get();
      if (run.changed || !current) {
        const key = `map/dynmap-${Date.now()}`;
        await putFile(`${key}.webp`, await stitch(tiles), 'image/webp');
        insert.run(key);
        run.saved = true;
        const stale = older.all(KEEP);
        for (const row of stale) forget.run(row.id);
        await removeFiles(stale.map((r) => `${r.storage_key}.webp`)).catch((err) => console.error('Could not delete old map images:', err.message));
      } else {
        checked.run(current.id);
      }
    } catch (err) {
      run.error = err.message;
      console.error('Dynmap map image failed:', err.message);
    }
    run.running = false;
    run.finished_at = new Date().toISOString();
  })();
  return job;
}

// Every day at 5am UTC. A failed run is logged and tomorrow tries again.
export function scheduleMapImage() {
  if (!dynmapEnabled) return;
  const next = new Date();
  next.setUTCHours(RUN_AT_UTC_HOUR, 0, 0, 0);
  if (next <= new Date()) next.setUTCDate(next.getUTCDate() + 1);
  setTimeout(() => {
    startMapJob();
    scheduleMapImage();
  }, next - new Date());
}
