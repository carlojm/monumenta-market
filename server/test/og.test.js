// Link previews (1/1, og/): a Stonks page's and a shop's og: tags, filled
// in by the server for chat apps, and their images, drawn on request.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { startServer } from './helpers/server.js';
import { writeDb } from './helpers/api.js';

// A stand-in for the built site: just the page the tags go into.
const site = fs.mkdtempSync(path.join(os.tmpdir(), 'og-site-'));
fs.writeFileSync(path.join(site, 'index.html'),
  '<!doctype html><html><head><title>lofy | Monumenta market directory</title></head><body></body></html>');

let server;
before(async () => {
  server = await startServer({ env: { CLIENT_DIST: site } });
  // A month of Pulsating Gold trades, up and down.
  const db = writeDb(server);
  const insert = db.prepare('INSERT INTO stonk_trades (item, ts, price, volume) VALUES (?, ?, ?, ?)');
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < 120; i += 1) insert.run('P-gold', now - (120 - i) * 6 * 3600, 30 + Math.sin(i / 5) * 2, 10 + (i % 7));
  // corridors-3 with no shop; a report for corridors-2's.
  db.prepare("UPDATE shops SET closed_at = CURRENT_TIMESTAMP WHERE plot_id = 'corridors-3' AND closed_at IS NULL").run();
  db.prepare(`INSERT INTO reports (plot_id, shop_id, activity, lock, created_at)
    SELECT 'corridors-2', id, 'active', 'unlocked', CURRENT_TIMESTAMP FROM shops WHERE plot_id = 'corridors-2' AND closed_at IS NULL`).run();
  db.close();
});
after(() => server.stop());

const page = (url) => fetch(`${server.url}${url}`).then(async (res) => ({ status: res.status, html: await res.text() }));
const meta = (html, property) => html.match(new RegExp(`<meta property="${property}" content="([^"]*)">`))?.[1];

test("a Stonks page's tags: only the site's name, and an image with the page's options", async () => {
  const { status, html } = await page('/stonks/P-gold?range=7d&style=line&colors=green&size=4h');
  assert.equal(status, 200);
  assert.equal(meta(html, 'og:site_name'), 'lofy x StonkCo');
  assert.equal(meta(html, 'og:title'), undefined);
  assert.equal(meta(html, 'og:description'), undefined);
  const image = new URL(meta(html, 'og:image').replaceAll('&amp;', '&'));
  assert.equal(image.pathname, '/og/stonks/P-gold.png');
  assert.equal(image.searchParams.get('range'), '7d');
  assert.equal(image.searchParams.get('style'), 'line');
  assert.equal(image.searchParams.get('colors'), 'green');
  // From the newest trade's time and the design date: new trades or a new
  // layout make a new address. Short, like a shop's.
  assert.match(image.searchParams.get('v'), /^[\w-]{10}$/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  // No <title> either: with no og:title, chat apps would show it instead.
  assert.doesNotMatch(html, /<title>/);

  // /stonks on its own shows Pulsating Gold, like the page.
  assert.match(meta((await page('/stonks')).html, 'og:image'), /\/og\/stonks\/P-gold\.png/);
});

test('pages without a preview keep the plain page', async () => {
  for (const url of ['/market', '/stonks/No-such-item', '/plot/corridors-3', '/plot/no-such-plot']) {
    const { status, html } = await page(url);
    assert.equal(status, 200, url);
    assert.equal(meta(html, 'og:image'), undefined, url);
    assert.match(html, /<title>lofy \| Monumenta market directory<\/title>/, url);
  }
});

test('the image: a 1200x630 PNG for line or candles; an unknown item is a 404', async () => {
  for (const query of ['', '?range=7d&style=line&size=4h', '?colors=green', '?colors=constructor', '?range=custom&from=2020-01-01&to=2020-01-31']) {
    const res = await fetch(`${server.url}/og/stonks/P-gold.png${query}`);
    assert.equal(res.status, 200, query);
    assert.equal(res.headers.get('content-type'), 'image/png', query);
    const { width, height, format } = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
    assert.deepEqual({ width, height, format }, { width: 1200, height: 630, format: 'png' }, query);
  }
  assert.equal((await fetch(`${server.url}/og/stonks/No-such-item.png`)).status, 404);
});

test("a shop's tags: the site's name and its postcard, whose address changes when the shop does", async () => {
  const { status, html } = await page('/plot/corridors-2');
  assert.equal(status, 200);
  assert.equal(meta(html, 'og:site_name'), 'lofy');
  assert.equal(meta(html, 'og:title'), undefined);
  assert.doesNotMatch(html, /<title>/);
  const image = new URL(meta(html, 'og:image'));
  assert.equal(image.pathname, '/og/plot/corridors-2.png');
  const version = image.searchParams.get('v');
  assert.match(version, /^[\w-]{10}$/);

  // An edit: a new address, so chat apps fetch the new postcard.
  const db = writeDb(server);
  db.prepare("UPDATE shops SET description = 'Now with more slime' WHERE plot_id = 'corridors-2' AND closed_at IS NULL").run();
  db.close();
  const after = new URL(meta((await page('/plot/corridors-2')).html, 'og:image'));
  assert.notEqual(after.searchParams.get('v'), version);
});

test("the postcard: a 1200x630 PNG; a plot with no shop, or none at all, is a 404", async () => {
  const res = await fetch(`${server.url}/og/plot/corridors-2.png`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const { width, height, format } = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
  assert.deepEqual({ width, height, format }, { width: 1200, height: 630, format: 'png' });
  for (const id of ['corridors-3', 'no-such-plot']) assert.equal((await fetch(`${server.url}/og/plot/${id}.png`)).status, 404, id);
});
