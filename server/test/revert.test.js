// Revert from the Mod log (7.20): a moderator puts back any applied page
// change, newest first, and a reverted suggestion goes back to Needs review.
// The case that asked for it: a move was approved before an edit to the same
// shop, which left the edit for a shop that had moved away.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, edit, readDb, show } from './helpers/api.js';

let server, as, db;
before(async () => { server = await startServer(); as = apiFor(server); db = readDb(server); });
after(() => { db.close(); return server.stop(); });

const HOME = 'corridors-1'; // skelajon's shop
const current = (plot) => db.prepare('SELECT * FROM shops WHERE plot_id = ? AND closed_at IS NULL').get(plot);
const pending = async () => (await as('ModTester').get('/api/revisions/pending')).body;
const logEntry = async (revisionId, action) => (await as('ModTester').get('/api/admin/modlog?kind=edits')).body.entries
  .find((e) => e.revision_id === revisionId && e.action === action);

let editId, moveId, vacant;
test('the mix-up: approving the move first strands the edit', async () => {
  vacant = (await as(null).get('/api/plots')).body.find((p) => !p.shop).id;
  editId = (await edit(as, 'Tester', HOME, { description: 'Now sells cooked cod' })).body.id;
  const r = await as('Player2').post(`/api/plots/${vacant}/revisions`, { action: 'open', proposed: { owner: 'skelajon', tag_ids: [] } });
  assert.equal(r.status, 201, show(r));
  moveId = r.body.id;
  assert.equal((await as('ModTester').post(`/api/revisions/${moveId}/approve`, {})).status, 200);
  assert.equal(current(HOME), undefined, 'moved away');
  assert.equal((await as('ModTester').post(`/api/revisions/${editId}/approve`, {})).status, 409, 'the edit is stranded');
});

test('the approval can be reverted from the Mod log; the move goes back to Needs review', async () => {
  const entry = await logEntry(moveId, 'revision.approve');
  assert.deepEqual(entry.revert, { ready: true });
  assert.equal((await as('Tester').post(`/api/revisions/${moveId}/revert`)).status, 403, 'moderators only');
  const r = await as('ModTester').post(`/api/revisions/${moveId}/revert`);
  assert.equal(r.status, 201, show(r));
  assert.equal(current(HOME).owner, 'skelajon', 'the shop is back');
  assert.equal(current(vacant), undefined, 'and the other plot is empty again');
  const queue = await pending();
  const again = queue.find((x) => x.id === r.body.requeued);
  assert.ok(again && again.action === 'open' && again.plot_id === vacant, 'the move waits for review again');
  assert.equal(queue.find((x) => x.id === editId).stale, false, 'the edit applies again');
  assert.equal((await logEntry(moveId, 'revision.approve')).revert.done, r.body.id, 'the entry says it was reverted');
  const revertEntry = (await as('ModTester').get('/api/admin/modlog?kind=edits')).body.entries[0];
  assert.match(revertEntry.details, /^Reverted #\d+, closing skelajon again and reopening the shop at corridors-1; the suggestion is back in Needs review$/);

  // Now in the right order: the edit, then the move.
  assert.equal((await as('ModTester').post(`/api/revisions/${editId}/approve`, {})).status, 200);
  assert.equal((await as('ModTester').post(`/api/revisions/${r.body.requeued}/approve`, {})).status, 200);
  assert.equal(current(vacant).owner, 'skelajon');
});

test('newest first: an older change waits until the newer ones are reverted', async () => {
  const first = (await edit(as, 'ModTester', 'lime-1', { palette: 'First' })).body.id;
  const second = (await edit(as, 'ModTester', 'lime-1', { palette: 'Second' })).body.id;
  assert.match((await logEntry(first, 'revision.publish')).revert.problem, /changed since/);
  assert.equal((await as('ModTester').post(`/api/revisions/${first}/revert`)).status, 409);
  assert.equal((await as('ModTester').post(`/api/revisions/${second}/revert`)).status, 201);
  assert.deepEqual((await logEntry(first, 'revision.publish')).revert, { ready: true }, 'now it can go');
  assert.equal((await as('ModTester').post(`/api/revisions/${first}/revert`)).status, 201);
  assert.equal(db.prepare("SELECT palette FROM shops WHERE plot_id = 'lime-1' AND closed_at IS NULL").pluck().get(),
    (await as(null).get('/api/plots/lime-1')).body.shop.palette);
});

test("the plot editor's saves can be reverted too", async () => {
  const before = current('lime-2');
  const r = await as('ModTester').put('/api/plots/lime-2/shop', { palette: 'Editor palette' });
  assert.equal(r.status, 200, show(r));
  const entry = (await as('ModTester').get('/api/admin/modlog?kind=all')).body.entries.find((e) => e.action === 'shop.edit');
  assert.deepEqual(entry.revert, { ready: true });
  assert.equal((await as('ModTester').post(`/api/revisions/${entry.revision_id}/revert`)).status, 201);
  assert.equal(current('lime-2').palette, before.palette);
});

test('a mistaken revert can be reverted while it is the last change', async () => {
  const r = (await edit(as, 'ModTester', 'lime-3', { palette: 'Keep me' })).body.id;
  const undo = (await as('ModTester').post(`/api/revisions/${r}/revert`)).body.id;
  assert.notEqual(current('lime-3').palette, 'Keep me');
  const again = await as('ModTester').post(`/api/revisions/${undo}/revert`);
  assert.equal(again.status, 201, show(again));
  assert.equal(current('lime-3').palette, 'Keep me', 'back again');
});
