// Deleting comments (2.10): a moderator's delete hides the comment, and the
// Mod log can restore it, votes and all; a player deleting their own erases it.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, readDb, show } from './helpers/api.js';

let server, as;
before(async () => { server = await startServer(); as = apiFor(server); });
after(() => server.stop());

const P = 'corridors-1';
const comments = async () => (await as(null).get(`/api/plots/${P}`)).body.shop.comments;
const post = async (name, body) => (await as(name).post(`/api/plots/${P}/comments`, { body })).body.id;
const deleteEntries = async () => (await as('ModTester').get('/api/admin/modlog?kind=comments')).body.entries
  .filter((e) => e.action === 'comment.delete');
const rowOf = (id) => {
  const db = readDb(server);
  try { return db.prepare('SELECT * FROM comments WHERE id = ?').get(id); } finally { db.close(); }
};

let id;
test("a moderator's delete hides the comment everywhere", async () => {
  id = await post('Tester', 'Sells glowberries cheap');
  assert.equal((await as('ModTester').post(`/api/comments/${id}/vote`, { vote: 'accurate' })).status, 200);
  const r = await as('ModTester').delete(`/api/admin/comments/${id}`);
  assert.equal(r.status, 200, show(r));
  assert.ok(rowOf(id).deleted_at, 'kept, marked deleted');

  assert.ok(!(await comments()).some((c) => c.id === id), 'not on the card');
  assert.ok(!(await as('Tester').get('/api/auth/me/comments')).body.some((c) => c.id === id), "not in the author's list");
  const admin = (await as('ModTester').get('/api/admin/comments?q=glowberries')).body.comments;
  assert.equal(admin.length, 0, 'not in the admin list');
  const listed = (await as(null).get('/api/plots')).body.find((p) => p.id === P);
  assert.ok(!listed.shop.comment_text?.includes('glowberries'), 'not searchable');
  assert.equal((await as('Tester').post(`/api/comments/${id}/vote`, { vote: 'outdated' })).status, 404, 'no votes');
  assert.equal((await as('ModTester').delete(`/api/admin/comments/${id}`)).status, 404, 'already deleted');
});

test('the Mod log entry offers Restore, which brings it back with its votes', async () => {
  const [entry] = await deleteEntries();
  assert.equal(entry.data.comment_id, id);
  assert.equal(entry.restorable, true);
  assert.equal((await as('Tester').post(`/api/admin/comments/${id}/restore`)).status, 403, 'moderators only');
  const r = await as('ModTester').post(`/api/admin/comments/${id}/restore`);
  assert.equal(r.status, 200, show(r));
  const back = (await comments()).find((c) => c.id === id);
  assert.equal(back.accuracy, 'accurate', 'votes kept');
  assert.equal((await deleteEntries())[0].restorable, undefined, 'nothing left to restore');
  assert.equal((await as('ModTester').post(`/api/admin/comments/${id}/restore`)).status, 409);
  const log = (await as('ModTester').get('/api/admin/modlog?kind=comments')).body.entries;
  assert.equal(log[0].action, 'comment.restore');
});

test("a player deleting their own comment erases it", async () => {
  const own = await post('Tester', 'Oops, wrong shop');
  assert.equal((await as('Tester').delete(`/api/comments/${own}`)).status, 200);
  assert.equal(rowOf(own), undefined, 'gone from the database');
  assert.equal((await as('ModTester').post(`/api/admin/comments/${own}/restore`)).status, 404);
});

// 7.5: tapping your pressed vote again takes it back.
test('a player can take back their own latest vote, and only that', async () => {
  const c = await post('Tester', 'Has a beacon');
  const mine = async (name) => (await as(name).get(`/api/plots/${P}`)).body.shop.comments.find((x) => x.id === c);

  let r = await as('Tester').post(`/api/comments/${c}/vote`, { vote: 'accurate' });
  assert.equal(r.body.accuracy_mine, true);
  assert.equal((await mine('Tester')).accuracy_mine, true, 'the card says it was you');
  assert.equal((await mine('ModTester')).accuracy_mine, false, "and not someone else's");
  assert.equal((await mine(null)).accuracy_account_id, undefined, 'never who voted');

  // A later vote by someone else stands.
  await as('ModTester').post(`/api/comments/${c}/vote`, { vote: 'outdated' });
  assert.equal((await as('Tester').delete(`/api/comments/${c}/vote`)).status, 409, "can't undo someone else's");

  // ModTester takes theirs back: the status returns to Tester's vote.
  r = await as('ModTester').delete(`/api/comments/${c}/vote`);
  assert.equal(r.status, 200, show(r));
  assert.equal(r.body.accuracy, 'accurate');
  assert.equal(r.body.accuracy_mine, false);

  // Tester takes theirs back: no status at all.
  r = await as('Tester').delete(`/api/comments/${c}/vote`);
  assert.equal(r.body.accuracy, null);
  assert.equal((await as(null).delete(`/api/comments/${c}/vote`)).status, 401);
});
