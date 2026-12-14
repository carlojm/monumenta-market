// Retiring a tag (7.13): hidden everywhere players see tags, kept on its
// shops, and brought back where it was.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, edit, readDb, show } from './helpers/api.js';

let server, as;
before(async () => { server = await startServer(); as = apiFor(server); });
after(() => server.stop());

const P = 'cyan-1';
const publicTags = async () => (await as(null).get('/api/tags')).body.tags;
const shopTags = async () => (await as(null).get(`/api/plots/${P}`)).body.shop.tags.map((t) => t.id);
const linked = (tagId) => {
  const db = readDb(server);
  try { return !!db.prepare('SELECT 1 FROM shop_tags st JOIN shops s ON s.id = st.shop_id WHERE st.tag_id = ? AND s.plot_id = ? AND s.closed_at IS NULL').get(tagId, P); }
  finally { db.close(); }
};

let tag, other;
test('retiring hides the tag from the tag list and the card, but keeps the link', async () => {
  [tag, other] = (await publicTags()).filter((t) => t.kind === 'stock');
  let r = await edit(as, 'ModTester', P, { tag_ids: [tag.id] });
  assert.equal(r.status, 201, show(r));
  assert.deepEqual(await shopTags(), [tag.id]);

  assert.equal((await as('Tester').post(`/api/admin/tags/${tag.id}/retire`)).status, 403, 'moderators only');
  r = await as('ModTester').post(`/api/admin/tags/${tag.id}/retire`);
  assert.equal(r.status, 200, show(r));
  assert.ok(!(await publicTags()).some((t) => t.id === tag.id), 'not offered');
  assert.deepEqual(await shopTags(), [], 'not on the card');
  assert.ok(linked(tag.id), 'still linked underneath');
  const admin = (await as('ModTester').get('/api/admin/tags')).body.tags.find((t) => t.id === tag.id);
  assert.equal(admin.status, 'retired');
  assert.equal((await edit(as, 'ModTester', P, { tag_ids: [tag.id] })).status, 400, "can't be added");
});

test('editing the shop leaves the retired tag alone; bringing it back restores it', async () => {
  const r = await edit(as, 'ModTester', P, { tag_ids: [other.id] });
  assert.equal(r.status, 201, show(r));
  assert.ok(linked(tag.id), 'kept through an edit');
  assert.equal((await as('ModTester').post(`/api/admin/tags/${tag.id}/restore`)).status, 200);
  assert.deepEqual((await shopTags()).sort(), [tag.id, other.id].sort(), 'back where it was');
  assert.equal((await as('ModTester').post(`/api/admin/tags/${tag.id}/restore`)).status, 404, 'not retired anymore');
  const log = (await as('ModTester').get('/api/admin/modlog')).body.entries.map((e) => e.action);
  assert.ok(log.includes('tag.retire') && log.includes('tag.restore'));
});
