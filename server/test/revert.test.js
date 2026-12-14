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
  assert.equal(entry.undo.ready.url, `/api/revisions/${moveId}/revert`);
  assert.equal((await as('Tester').post(`/api/revisions/${moveId}/revert`)).status, 403, 'moderators only');
  const r = await as('ModTester').post(`/api/revisions/${moveId}/revert`);
  assert.equal(r.status, 201, show(r));
  assert.equal(current(HOME).owner, 'skelajon', 'the shop is back');
  assert.equal(current(vacant), undefined, 'and the other plot is empty again');
  const queue = await pending();
  const again = queue.find((x) => x.id === r.body.requeued);
  assert.ok(again && again.action === 'open' && again.plot_id === vacant, 'the move waits for review again');
  assert.equal(queue.find((x) => x.id === editId).stale, false, 'the edit applies again');
  assert.equal((await logEntry(moveId, 'revision.approve')).undo.done, `Reverted by #${r.body.id}`, 'the entry says it was reverted');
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
  assert.match((await logEntry(first, 'revision.publish')).undo.problem, /changed since/);
  assert.equal((await as('ModTester').post(`/api/revisions/${first}/revert`)).status, 409);
  assert.equal((await as('ModTester').post(`/api/revisions/${second}/revert`)).status, 201);
  assert.ok((await logEntry(first, 'revision.publish')).undo.ready, 'now it can go');
  assert.equal((await as('ModTester').post(`/api/revisions/${first}/revert`)).status, 201);
  assert.equal(db.prepare("SELECT palette FROM shops WHERE plot_id = 'lime-1' AND closed_at IS NULL").pluck().get(),
    (await as(null).get('/api/plots/lime-1')).body.shop.palette);
});

test("the plot editor's saves can be reverted too", async () => {
  const before = current('lime-2');
  const r = await as('ModTester').put('/api/plots/lime-2/shop', { palette: 'Editor palette' });
  assert.equal(r.status, 200, show(r));
  const entry = (await as('ModTester').get('/api/admin/modlog?kind=all')).body.entries.find((e) => e.action === 'shop.edit');
  assert.ok(entry.undo.ready);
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

// 7.20b: a rejected suggestion can be reopened once, with its images while
// they're kept (48 hours).
test('Reopen sends a rejected suggestion back to Needs review, once', async () => {
  const id = (await edit(as, 'Tester', 'lime-4', { palette: 'Rejected too soon' })).body.id;
  await as('ModTester').post(`/api/revisions/${id}/reject`, { note: 'oops' });
  const entry = await logEntry(id, 'revision.reject');
  assert.equal(entry.undo.ready.label, 'Reopen');
  assert.equal((await as('Tester').post(`/api/revisions/${id}/reopen`)).status, 403);
  const r = await as('ModTester').post(`/api/revisions/${id}/reopen`);
  assert.equal(r.status, 201, show(r));
  const again = (await pending()).find((x) => x.id === r.body.id);
  assert.ok(again, 'waits for review');
  assert.equal((await logEntry(id, 'revision.reject')).undo.done, `Reopened as #${r.body.id}`);
  assert.equal((await as('ModTester').post(`/api/revisions/${id}/reopen`)).status, 409, 'only once');
  assert.equal((await as('ModTester').post(`/api/revisions/${r.body.id}/approve`, {})).status, 200);
  assert.equal(current('lime-4').palette, 'Rejected too soon');
});

// 7.20c: tags and accounts.
const lastEntry = async (action, name = 'AdminTester') => (await as(name).get('/api/admin/modlog?kind=staff')).body.entries
  .find((e) => e.action === action);
const call = (name, { method, url, body }) => as(name)[method.toLowerCase()](url, body);

test('a tag edit, a new tag and a group color can be undone', async () => {
  const tag = (await as('ModTester').get('/api/admin/tags')).body.tags.find((t) => t.kind === 'stock' && t.status === 'approved');
  const r = await as('ModTester').put(`/api/admin/tags/${tag.id}`, { name: `${tag.name} (typo)`, aliases: [], group_id: tag.group_id, color: '' });
  assert.equal(r.status, 200, show(r));
  const edited = await lastEntry('tag.edit');
  assert.equal((await call('ModTester', edited.undo.ready)).status, 200);
  assert.equal((await as(null).get('/api/tags')).body.tags.find((t) => t.id === tag.id).name, tag.name, 'name back');

  const added = (await as('ModTester').post('/api/admin/tags', { kind: 'category', name: 'Mistake Tag' })).body.id;
  const add = await lastEntry('tag.add');
  assert.equal(add.undo.ready.label, 'Retire tag');
  await call('ModTester', add.undo.ready);
  assert.ok(!(await as(null).get('/api/tags')).body.tags.some((t) => t.id === added), 'retired');
  assert.equal((await lastEntry('tag.retire')).undo.ready.label, 'Bring back');

  const group = (await as('ModTester').get('/api/admin/tags')).body.groups[0];
  await as('ModTester').put(`/api/admin/tag-groups/${group.id}`, { color: '#123456' });
  const color = await lastEntry('tag.group_color');
  await call('ModTester', color.undo.ready);
  assert.equal((await as('ModTester').get('/api/admin/tags')).body.groups[0].color, group.color);
});

test('bans and role changes: admins can undo them; a rejected tag says it cannot', async () => {
  const player = (await as('AdminTester').get('/api/admin/accounts')).body.accounts.find((a) => a.name === 'Player2');
  await as('AdminTester').put(`/api/admin/accounts/${player.id}/role`, { role: 'moderator' });
  const role = await lastEntry('account.role');
  assert.equal((await lastEntry('account.role', 'ModTester')).undo.problem, 'Only an admin can undo this.');
  assert.equal((await call('AdminTester', role.undo.ready)).status, 200);
  assert.equal((await as('AdminTester').get('/api/admin/accounts')).body.accounts.find((a) => a.id === player.id).role, 'player');

  await as('AdminTester').put(`/api/admin/accounts/${player.id}/ban`, { reason: 'test' });
  const ban = await lastEntry('account.ban');
  assert.equal(ban.undo.ready.label, 'Unban');
  await call('AdminTester', ban.undo.ready);
  assert.equal((await lastEntry('account.unban')).undo.ready.label, 'Ban again');
  assert.deepEqual((await lastEntry('account.ban')).undo, { done: 'Unbanned since' });

  const suggested = await as('Tester').post('/api/tags/suggest', { kind: 'category', name: 'Nope' });
  assert.equal(suggested.status, 201, show(suggested));
  await as('ModTester').post(`/api/admin/tags/${suggested.body.id}/reject`);
  assert.match((await lastEntry('tag.reject')).undo.problem, /can't be brought back/);
});
