// Revert from the Mod log (7.20): a moderator puts back any applied page
// change (an edit field by field; a new shop or empty plot while it's the
// last change), and a reverted suggestion goes back to Needs review.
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

// 12/21: an edit goes back field by field. Only the fields it changed, and
// only while they still have the values it left; later changes to other
// fields stay. (The head check had made every older edit unrevertable.)
const shopPlots = async () => (await as(null).get('/api/plots')).body
  .filter((p) => p.shop && !p.shop.guild_name && !['corridors-1', 'corridors-2'].includes(p.id) && !p.id.startsWith('lime-'))
  .map((p) => p.id);
let plots;
const nextPlot = async () => { plots ??= await shopPlots(); return plots.shift(); };
const revert = (id) => as('ModTester').post(`/api/revisions/${id}/revert`);

test('an older edit goes back on its own; later changes to other fields stay', async () => {
  const plot = await nextPlot();
  const before = current(plot);
  const first = (await edit(as, 'ModTester', plot, { palette: 'First palette' })).body.id;
  await edit(as, 'ModTester', plot, { stock: 'Later stock' });
  assert.ok((await logEntry(first, 'revision.publish')).undo.ready, 'not waiting for the newer edit');
  assert.equal((await logEntry(first, 'revision.publish')).undo.ready.question,
    'Put back these changes? Later changes to unaffected fields will stay.');
  const r = await revert(first);
  assert.equal(r.status, 201, show(r));
  assert.equal(current(plot).palette, before.palette, 'its change went back');
  assert.equal(current(plot).stock, 'Later stock', 'the later one stayed');
  assert.match((await logEntry(first, 'revision.publish')).undo.done, /^Reverted by #/);
  assert.equal((await revert(first)).status, 409, 'once');
});

test('a field changed since blocks it, and the message names the fields', async () => {
  const plot = await nextPlot();
  const first = (await edit(as, 'ModTester', plot, { stock: 'Mine', palette: 'Mine too' })).body.id;
  await edit(as, 'ModTester', plot, { stock: 'Theirs' });
  const problem = 'Keywords have changed since, so this can no longer be undone. Edit it instead.';
  assert.equal((await logEntry(first, 'revision.publish')).undo.problem, problem);
  const r = await revert(first);
  assert.equal(r.status, 409);
  assert.equal(r.body.error, problem);
  await edit(as, 'ModTester', plot, { palette: 'Theirs too' });
  assert.equal((await logEntry(first, 'revision.publish')).undo.problem,
    'Keywords and appearance have changed since, so this can no longer be undone. Edit it instead.');
});

test('nothing to put back: the fields already have their earlier values', async () => {
  const plot = await nextPlot();
  const before = current(plot);
  const first = (await edit(as, 'ModTester', plot, { palette: 'Briefly' })).body.id;
  await edit(as, 'ModTester', plot, { palette: before.palette });
  assert.equal((await logEntry(first, 'revision.publish')).undo.problem, 'These fields already have their earlier values.');
});

test('tags: only the ones it added come off, and the ones it removed come back', async () => {
  const plot = await nextPlot();
  const tags = (await as('ModTester').get('/api/admin/tags')).body.tags
    .filter((t) => t.kind === 'stock' && t.status === 'approved').slice(0, 3).map((t) => t.id);
  const [a, b, c] = tags;
  await edit(as, 'ModTester', plot, { tag_ids: [c] });
  const first = (await edit(as, 'ModTester', plot, { tag_ids: [a] })).body.id; // adds a, removes c
  await edit(as, 'ModTester', plot, { tag_ids: [a, b] });
  assert.equal((await revert(first)).status, 201);
  const now = (await as(null).get(`/api/plots/${plot}`)).body.shop.tags.map((t) => t.id).sort();
  assert.deepEqual(now, [b, c].sort());
});

test('reverting a revert works with other edits in between', async () => {
  const plot = await nextPlot();
  const first = (await edit(as, 'ModTester', plot, { palette: 'Keep me' })).body.id;
  const undo = (await revert(first)).body.id;
  await edit(as, 'ModTester', plot, { stock: 'Something else' });
  const r = await revert(undo);
  assert.equal(r.status, 201, show(r));
  assert.equal(current(plot).palette, 'Keep me');
  assert.equal(current(plot).stock, 'Something else');
});

test("an owner's Undo follows the same rule", async () => {
  const P = 'corridors-2'; // ShopOwner's
  const before = current(P);
  const mine = (await edit(as, 'ShopOwner', P, { palette: 'Owner palette' })).body.id;
  await edit(as, 'ModTester', P, { stock: 'A moderator was here' });
  const r = await as('ShopOwner').post(`/api/revisions/${mine}/undo`);
  assert.equal(r.status, 201, show(r));
  assert.equal(current(P).palette, before.palette);
  assert.equal(current(P).stock, 'A moderator was here');
  const again = (await edit(as, 'ShopOwner', P, { stock: 'Owner stock' })).body.id;
  await edit(as, 'ModTester', P, { stock: 'Changed again' });
  const blocked = await as('ShopOwner').post(`/api/revisions/${again}/undo`);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, 'Keywords have changed since, so this can no longer be undone. Edit it instead.');
});

test('a closed shop: its edits can no longer be undone', async () => {
  const plot = await nextPlot();
  const first = (await edit(as, 'ModTester', plot, { palette: 'Before closing' })).body.id;
  assert.equal((await as('ModTester').post(`/api/plots/${plot}/vacate`)).status, 200);
  assert.equal((await logEntry(first, 'revision.publish')).undo.problem,
    'The page has changed since, so this can no longer be undone. Edit it instead.');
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

test('a mistaken revert can be reverted', async () => {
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
