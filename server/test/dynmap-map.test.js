// The Dynmap map image (12/23), against a fake Dynmap: the island's 63
// tiles stitched, cropped to the Xaero area and brightened; unchanged tiles
// aren't sent again; a failed tile keeps the last image.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { startServer } from './helpers/server.js';
import { apiFor, show } from './helpers/api.js';

const COLORS = JSON.parse(fs.readFileSync(new URL('../lib/dynmapColors.json', import.meta.url)));

// --- The fake Dynmap: every tile one colour, by its position; one never
// rendered; ETags; `broken` makes a tile fail. ---
const colorOf = (tx, ty) => [(tx + 30) * 20, (ty + 40) * 20, 90];
const versions = new Map(); // tile -> a number bumped to "change" it
let broken = null;
const requests = [];
const jpeg = (rgb) => sharp({ create: { width: 128, height: 128, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } })
  .jpeg({ quality: 100 }).toBuffer();

const dynmap = http.createServer(async (req, res) => {
  const m = req.url.match(/^\/tiles\/Project_Epic-plots\/flat\/(-?\d+)_(-?\d+)\/(-?\d+)_(-?\d+)\.jpg$/);
  if (!m) { res.writeHead(404); return res.end(); }
  const [tx, ty] = [Number(m[3]), Number(m[4])];
  requests.push({ tile: `${tx}_${ty}`, ua: req.headers['user-agent'], etag: req.headers['if-none-match'] });
  if (`${tx}_${ty}` === broken) { res.writeHead(500); return res.end(); }
  if (tx === -18 && ty === -38) { res.writeHead(404); return res.end(); } // open sea
  const etag = `"${tx}_${ty}_${versions.get(`${tx}_${ty}`) ?? 0}"`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'image/jpeg', ETag: etag });
  res.end(await jpeg(colorOf(tx, ty)));
});

let server, as;
before(async () => {
  await new Promise((resolve) => { dynmap.listen(0, '127.0.0.1', resolve); });
  server = await startServer({ env: { DYNMAP_URL: `http://127.0.0.1:${dynmap.address().port}` } });
  as = apiFor(server);
});
after(() => { server.stop(); dynmap.close(); });

async function refresh() {
  const r = await as('AdminTester').post('/api/admin/map-image/refresh');
  assert.equal(r.status, 202, show(r));
  for (let i = 0; i < 400; i++) {
    const body = (await as('AdminTester').get('/api/admin/map-image')).body;
    if (!body.job.running) return body;
    await new Promise((resolve) => { setTimeout(resolve, 25); });
  }
  throw new Error('the map job never finished');
}
const pixel = async (png, x, y) => [...(await sharp(png).extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer())];
const download = async (url) => Buffer.from(await (await fetch(server.url + url)).arrayBuffer());
const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 3);

test('no image until the first run; admins only', async () => {
  assert.deepEqual((await as(null).get('/api/map-image')).body, { image: null });
  assert.equal((await as('ModTester').post('/api/admin/map-image/refresh')).status, 403);
});

test('the first run fetches all 63 tiles and saves the island, brightened', async () => {
  const { job, image } = await refresh();
  assert.ok(job.saved && !job.error && job.done === 63, JSON.stringify(job));
  assert.equal(requests.length, 63);
  assert.ok(requests.every((r) => /Monumenta Market Directory/.test(r.ua)), 'a plain user agent');
  const { body } = await as(null).get('/api/map-image');
  assert.equal(body.image.url, image.url);
  const png = await download(image.url);
  const meta = await sharp(png).metadata();
  assert.deepEqual([meta.width, meta.height, meta.format], [896, 1024, 'webp']);
  // Its top-left block is x -768, z 944: tile (-24, -30), 64 pixels down.
  const lut = (rgb) => rgb.map((v, i) => COLORS['rgb'[i]][v]);
  assert.ok(close(await pixel(png, 0, 0), lut(colorOf(-24, -30))), 'top-left: tile -24_-30, brightened');
  // x -576 (tile -18), z 1199 (tile -38): never rendered, so the sea colour.
  const sea = await pixel(png, 895, 1023);
  assert.ok(close(sea, lut([0x1f, 0x21, 0x22])), `never rendered: the background (${sea} vs ${lut([0x1f, 0x21, 0x22])})`);
});

test('nothing changed: only "checked", no new image', async () => {
  const before = (await as(null).get('/api/map-image')).body.image;
  requests.length = 0;
  await new Promise((resolve) => { setTimeout(resolve, 1100); }); // CURRENT_TIMESTAMP is to the second
  const { job, image } = await refresh();
  assert.ok(!job.saved && job.changed === 0, JSON.stringify(job));
  assert.ok(requests.filter((r) => r.etag).length >= 62, 'asked "only if changed"');
  assert.equal(image.url, before.url);
  assert.notEqual(image.checked_at, before.checked_at);
});

test('a changed tile makes a new image; a failed one keeps the last', async () => {
  versions.set('-20_-33', 1);
  const first = (await refresh()).image;
  assert.ok(first.url);
  versions.set('-20_-33', 2);
  broken = '-19_-34';
  const { job, image } = await refresh();
  assert.ok(job.error && !job.saved, JSON.stringify(job));
  assert.equal(image.url, first.url, 'the last good image stays');
  broken = null;
});
