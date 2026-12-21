// What's new (7.33): GET /api/feed. Public; every plot's saved changes and
// people's comments from the last 90 days in one timeline, newest first, 50
// a page, each page starting after the last entry of the one before.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, edit, show, writeDb } from './helpers/api.js';

let server, as;
before(async () => { server = await startServer(); as = apiFor(server); });
after(() => server.stop());

const P = 'corridors-2'; // ShopOwner's
const feed = async (next) => {
  const q = next ? `?${new URLSearchParams(next)}` : '';
  const r = await as(null).get(`/api/feed${q}`);
  assert.equal(r.status, 200, show(r));
  return r.body;
};

test('saved changes, MOTDs and comments, newest first, with who made them', async () => {
  const e = await edit(as, 'ShopOwner', P, { palette: 'Fresh stock' });
  assert.equal(e.status, 201, show(e));
  assert.equal((await as('ShopOwner').post(`/api/plots/${P}/motd`, { text: 'Sale!' })).status, 201);
  const c = await as('Tester').post(`/api/plots/${P}/comments`, { body: 'Great prices' });
  assert.equal(c.status, 201, show(c));

  const { entries } = await feed();
  const [comment, motd, change] = entries;
  assert.deepEqual([comment.kind, comment.plot_id], ['comment', P]);
  assert.equal(comment.comment.body, 'Great prices');
  assert.equal(comment.comment.author, 'Tester');
  assert.equal(comment.comment.verified, true);
  assert.equal(motd.change.action, 'motd');
  assert.equal(motd.change.summary, 'Posted MOTD: "Sale!"');
  assert.equal(change.change.action, 'edit');
  assert.equal(change.change.author, 'ShopOwner');
  assert.ok(change.change.changes.some((f) => f.field === 'palette' && f.to === 'Fresh stock'), "with what changed, like History");
});

test('not suggestions waiting for review, deleted comments or Update lines', async () => {
  const pending = await edit(as, 'Tester', P, { palette: 'Not yet' });
  assert.equal(pending.status, 201, show(pending));
  const c = await as('Tester').post(`/api/plots/${P}/comments`, { body: 'Oops' });
  assert.equal((await as('ModTester').delete(`/api/admin/comments/${c.body.id}`)).status, 200);
  const db = writeDb(server);
  const shop = db.prepare('SELECT id FROM shops WHERE plot_id = ? AND closed_at IS NULL').pluck().get(P);
  db.prepare("INSERT INTO comments (shop_id, author, body, is_system, status) VALUES (?, 'carlo_m', 'stock updated', 1, 'approved')").run(shop);
  db.close();

  const { entries } = await feed();
  assert.ok(!entries.some((e) => e.change?.id === pending.body.id));
  assert.ok(!entries.some((e) => ['Oops', 'stock updated'].includes(e.comment?.body)));
});

test('pages of 50 follow on without gaps or repeats, even when many share a time; 90 days back', async () => {
  // Like the imported comments: many at the same moment.
  const db = writeDb(server);
  const shop = db.prepare('SELECT id FROM shops WHERE plot_id = ? AND closed_at IS NULL').pluck().get(P);
  const add = db.prepare("INSERT INTO comments (shop_id, author, body, status, created_at) VALUES (?, 'Someone', ?, 'approved', datetime('now', ?))");
  for (let i = 0; i < 70; i++) add.run(shop, `same time ${i}`, '-3 days');
  add.run(shop, 'too old', '-91 days');
  db.close();

  const first = await feed();
  assert.equal(first.entries.length, 50);
  const all = [...first.entries];
  for (let next = first.next; next;) {
    const page = await feed(next);
    all.push(...page.entries);
    next = page.next;
  }
  const keys = all.map((e) => `${e.kind}:${e.change?.id ?? e.comment.id}`);
  assert.equal(new Set(keys).size, keys.length, 'no repeats');
  assert.equal(all.filter((e) => e.comment?.body.startsWith('same time')).length, 70, 'none skipped');
  assert.ok(!all.some((e) => e.comment?.body === 'too old'));
});

test('only the plots and kinds asked for, 50 of those a page', async () => {
  const other = 'corridors-1';
  const c = await as('Tester').post(`/api/plots/${other}/comments`, { body: 'Elsewhere' });
  assert.equal(c.status, 201, show(c));
  const mine = await feed({ plots: other });
  assert.ok(mine.entries.length > 0);
  assert.ok(mine.entries.every((e) => e.plot_id === other));
  const both = await feed({ plots: `${P},${other}`, kinds: 'motds' });
  assert.ok(both.entries.length > 0);
  assert.ok(both.entries.every((e) => e.change?.action === 'motd'), 'only MOTDs');
  // Pages stay inside the subset (P has 70+ comments from the test above).
  const page1 = await feed({ plots: P, kinds: 'comments' });
  assert.equal(page1.entries.length, 50);
  const page2 = await feed({ plots: P, kinds: 'comments', ...page1.next });
  assert.ok(page2.entries.every((e) => e.plot_id === P && e.kind === 'comment'));
  assert.equal((await feed({ plots: '' })).entries.length, 0, 'no plots: nothing');
});

test('one person\'s same edit at 5+ plots counts as one entry, and is never split across pages', async () => {
  const all = (await as(null).get('/api/plots')).body.filter((p) => p.shop && p.id !== P);
  const many = all.slice(0, 60).map((p) => p.id);
  for (const plot of many) {
    const r = await edit(as, 'ModTester', plot, { palette: 'Bulk fix' }, { summary: 'Same everywhere' });
    assert.equal(r.status, 201, show(r));
  }
  const first = await feed();
  const bulk = first.entries.filter((e) => e.change?.summary === 'Same everywhere');
  assert.equal(bulk.length, 60, 'the whole run on one page');
  assert.ok(first.entries.length > 60, 'and 49 more entries with it');
  const second = await feed(first.next);
  assert.ok(!second.entries.some((e) => e.change?.summary === 'Same everywhere'));
});
