// Old comments (1/1): Admin → Tools lists comments over a year old that
// aren't outdated yet, and marks the ticked ones outdated (a vote from the
// admin on each, so each can still be taken back on its page).

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, show, writeDb } from './helpers/api.js';

let server, as;
before(async () => {
  server = await startServer();
  as = apiFor(server);
});
after(() => server.stop());

const P = 'corridors-1';
function addComment(body, age) {
  const db = writeDb(server);
  try {
    const shop = db.prepare('SELECT id FROM shops WHERE plot_id = ? AND closed_at IS NULL').get(P).id;
    return db.prepare(`INSERT INTO comments (shop_id, author, body, status, created_at)
      VALUES (?, 'Old_Typer', ?, 'approved', datetime('now', ?))`).run(shop, body, age).lastInsertRowid;
  } finally { db.close(); }
}
function latestVote(id) {
  const db = writeDb(server);
  try {
    return db.prepare('SELECT vote, account_id FROM comment_votes WHERE comment_id = ? ORDER BY id DESC LIMIT 1').get(id);
  } finally { db.close(); }
}
const oldList = async () => (await as('AdminTester').get('/api/admin/comments/old')).body.comments;

test('only an admin can list or mark old comments', async () => {
  for (const who of [null, 'Player2', 'ModTester']) {
    assert.notEqual((await as(who).get('/api/admin/comments/old')).status, 200, String(who));
    assert.notEqual((await as(who).post('/api/admin/comments/outdated', { ids: [1] })).status, 200, String(who));
  }
  for (const ids of [undefined, [], ['1'], [1.5]]) {
    assert.equal((await as('AdminTester').post('/api/admin/comments/outdated', { ids })).status, 400, JSON.stringify(ids));
  }
});

test('comments over a year old are listed, marked outdated by the admin, then gone from the list', async () => {
  const old = addComment('Sells maps, 2 years ago', '-2 years');
  const recent = addComment('Sells maps, last month', '-1 month');
  const list = await oldList();
  const row = list.find((c) => c.id === old);
  assert.ok(row, 'the old one is listed');
  assert.equal(row.author, 'Old_Typer');
  assert.equal(row.plot_id, P);
  assert.ok(!list.some((c) => c.id === recent), 'not the recent one');

  const r = await as('AdminTester').post('/api/admin/comments/outdated', { ids: [old, recent] });
  assert.equal(r.status, 200, show(r));
  assert.equal(r.body.marked, 1, 'only the old one');
  assert.equal(latestVote(old).vote, 'outdated');
  assert.equal(latestVote(recent), undefined);
  assert.ok(!(await oldList()).some((c) => c.id === old), 'no longer listed');

  const again = await as('AdminTester').post('/api/admin/comments/outdated', { ids: [old] });
  assert.equal(again.body.marked, 0, 'not voted twice');
  const entry = (await as('AdminTester').get('/api/admin/modlog?kind=comments')).body.entries.find((e) => e.action === 'comment.outdated');
  assert.equal(entry.details, 'Marked 1 old comments as outdated');
  assert.equal(entry.actor, 'AdminTester');
});
