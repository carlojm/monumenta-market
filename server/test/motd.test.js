// A shop's MOTD (7.31): posted by its owner, maintainers or a moderator
// without review; on the card for 7 days; an "Active" status; in History
// and the Mod log, but never in the way of an owner's Undo; taken down
// (text kept) or removed by a moderator (Undo puts it back).

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, edit, readDb, show, writeDb } from './helpers/api.js';

let server, as;
before(async () => { server = await startServer(); as = apiFor(server); });
after(() => server.stop());

const P = 'corridors-2'; // ShopOwner's
const listed = async () => (await as(null).get('/api/plots')).body.find((p) => p.id === P);
const page = async (name = null) => (await as(name).get(`/api/plots/${P}`)).body;
const history = async () => (await as(null).get(`/api/plots/${P}/history`)).body.changes;
const post = (name, text) => as(name).post(`/api/plots/${P}/motd`, { text });

test('only the shop\'s people and moderators post', async () => {
  assert.equal((await post(null, 'hi')).status, 401);
  assert.equal((await post('Tester', 'hi')).status, 403);
  assert.equal((await post('ShopOwner', '')).status, 400);
  const long = await post('ShopOwner', 'x'.repeat(41));
  assert.equal(long.status, 400);
  assert.equal(long.body.error, 'MOTDs can be at most 40 characters.');
});

test('a post shows on the card and the page, counts as Active, and is in History and the Mod log', async () => {
  const text = '  ✨ Holiday Sale! 50% off   (ﾉ◕ヮ◕)ﾉ  ';
  const r = await post('ShopOwner', `${text}\n`);
  assert.equal(r.status, 201, show(r));
  const clean = text.trim();
  assert.equal(r.body.motd.text, clean, 'one line, ends trimmed, inner spaces kept');
  assert.equal((await listed()).shop.motd, clean);
  assert.ok((await listed()).shop.motd_at, 'with its time, for the card');
  const shop = (await page()).shop;
  assert.equal(shop.motd, clean);
  assert.equal(shop.motd_info.live, true);
  assert.equal((await listed()).latest_report.activity, 'active');

  const [latest] = await history();
  assert.equal(latest.action, 'motd');
  assert.equal(latest.summary, `Posted MOTD: "${clean}"`);
  assert.equal(latest.author, 'ShopOwner');
  const log = (await as('ModTester').get('/api/admin/modlog?kind=edits')).body.entries;
  assert.ok(log.some((e) => e.action === 'shop.motd' && e.details === `Posted MOTD: "${clean}"`));
  assert.equal((await listed()).shop.last_edit_at, null, 'not a page edit: "Edited" stays');
});

test('a MOTD never stands in the way of the owner\'s Undo', async () => {
  const e = await edit(as, 'ShopOwner', P, { palette: 'Undo me' });
  assert.equal(e.status, 201, show(e));
  assert.equal((await post('ShopOwner', 'Still here')).status, 201);
  const u = await as('ShopOwner').post(`/api/revisions/${e.body.id}/undo`);
  assert.equal(u.status, 201, show(u));
});

test('after 7 days it\'s gone from the card; the owner can post it again', async () => {
  const db = writeDb(server);
  db.prepare("UPDATE shops SET motd_posted_at = datetime('now', '-8 days') WHERE plot_id = ? AND closed_at IS NULL").run(P);
  db.close();
  assert.equal((await listed()).shop.motd, null);
  const info = (await page('ShopOwner')).shop.motd_info;
  assert.equal(info.live, false);
  assert.equal(info.text, 'Still here');
  assert.equal((await post('ShopOwner', info.text)).status, 201);
  assert.equal((await listed()).shop.motd, 'Still here');
});

test('the owner takes it down (the text stays); a moderator removes one, and Undo puts it back', async () => {
  let r = await as('ShopOwner').delete(`/api/plots/${P}/motd`);
  assert.equal(r.status, 200, show(r));
  assert.equal((await listed()).shop.motd, null);
  assert.equal((await page('ShopOwner')).shop.motd_info.text, 'Still here', 'kept for Post again');
  assert.equal((await history())[0].summary, 'Took down the MOTD');

  assert.equal((await post('ShopOwner', 'Rude words')).status, 201);
  r = await as('ModTester').delete(`/api/plots/${P}/motd`);
  assert.equal(r.status, 200, show(r));
  assert.equal((await page('ShopOwner')).shop.motd_info, null, 'the text goes too');
  assert.equal((await history())[0].summary, 'MOTD removed by a moderator');

  const entry = (await as('ModTester').get('/api/admin/modlog?kind=edits')).body.entries.find((e) => e.action === 'shop.motd_remove');
  assert.equal(entry.details, 'Removed ShopOwner\'s MOTD: "Rude words"');
  assert.equal(entry.undo.ready.question, 'Put this MOTD back?');
  r = await as('ModTester').post(entry.undo.ready.url, entry.undo.ready.body);
  assert.equal(r.status, 200, show(r));
  assert.equal((await listed()).shop.motd, 'Rude words');
  assert.equal((await history())[0].summary, 'MOTD put back by a moderator');
  const again = (await as('ModTester').get('/api/admin/modlog?kind=edits')).body.entries.find((e) => e.id === entry.id);
  assert.deepEqual(again.undo, { done: 'Put back since' });
});

test('five posts a day per shop', async () => {
  const db = readDb(server);
  const today = db.prepare("SELECT count(*) AS n FROM revisions WHERE action = 'motd' AND summary LIKE 'Posted MOTD:%'").get().n;
  db.close();
  for (let i = today; i < 5; i++) assert.equal((await post('ShopOwner', `post ${i}`)).status, 201);
  const r = await post('ShopOwner', 'one more');
  assert.equal(r.status, 429);
  assert.equal(r.body.error, 'This shop has posted 5 MOTDs today. Try again tomorrow.');
});
