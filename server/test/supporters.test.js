// Supporters (1/1, lib/supporters.js): the admin marks an account in
// Accounts; their shops (owner, or a maintainer on a guild plot) and their
// comments say so. Banned accounts don't count.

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

const accountId = async (name) => (await as('AdminTester').get(`/api/admin/accounts?q=${name}`)).body.accounts.find((a) => a.name === name).id;
const setSupporter = async (name, supporter) => as('AdminTester').put(`/api/admin/accounts/${await accountId(name)}/supporter`, { supporter });
const listed = async (id) => (await as(null).get('/api/plots')).body.find((p) => p.id === id).shop.supporter;
const detail = async (id) => (await as(null).get(`/api/plots/${id}`)).body.shop;

test('only an admin can make someone a supporter, and it shows in Accounts and the Mod log with an Undo', async () => {
  const id = await accountId('ShopOwner');
  for (const who of ['Player2', 'ModTester']) {
    assert.equal((await as(who).put(`/api/admin/accounts/${id}/supporter`, { supporter: true })).status, 403, who);
  }
  assert.equal((await as('AdminTester').put(`/api/admin/accounts/${id}/supporter`, { supporter: 'yes' })).status, 400);

  const r = await setSupporter('ShopOwner', true);
  assert.equal(r.status, 200, show(r));
  assert.equal(r.body.supporter, true);
  const entry = (await as('AdminTester').get('/api/admin/modlog')).body.entries.find((e) => e.action === 'account.supporter');
  assert.equal(entry.details, 'Made ShopOwner a supporter');
  assert.equal(entry.undo?.ready?.body?.supporter, false, JSON.stringify(entry.undo));
  await setSupporter('ShopOwner', false);
});

test("a supporter's shop and comments say so; banned or removed, they don't", async () => {
  assert.equal(await listed('corridors-2'), false);
  await setSupporter('ShopOwner', true); // owns corridors-2
  assert.equal(await listed('corridors-2'), true);
  assert.equal((await detail('corridors-2')).supporter, true);
  assert.equal(await listed('corridors-1'), false, 'only their shop');

  const posted = await as('ShopOwner').post('/api/plots/corridors-1/comments', { body: 'Nice shop' });
  assert.equal(posted.status, 201, show(posted));
  const mine = (await detail('corridors-1')).comments.find((c) => c.id === posted.body.id);
  assert.equal(mine.author_supporter, 1);
  const theirs = await as('Player2').post('/api/plots/corridors-1/comments', { body: 'Agreed' });
  assert.equal((await detail('corridors-1')).comments.find((c) => c.id === theirs.body.id).author_supporter, 0);

  const db = writeDb(server);
  db.prepare("UPDATE accounts SET banned_at = CURRENT_TIMESTAMP WHERE name = 'ShopOwner'").run();
  db.close();
  assert.equal(await listed('corridors-2'), false, 'banned');
  const db2 = writeDb(server);
  db2.prepare("UPDATE accounts SET banned_at = NULL WHERE name = 'ShopOwner'").run();
  db2.close();

  await setSupporter('ShopOwner', false);
  assert.equal(await listed('corridors-2'), false);
});

test('on a guild plot, a supporter among the maintainers counts; on a player plot, only the owner', async () => {
  const db = writeDb(server);
  db.prepare("UPDATE shops SET maintainers = 'Someone, player2' WHERE plot_id IN ('eastguild-1', 'corridors-1') AND closed_at IS NULL").run();
  db.close();
  await setSupporter('Player2', true);
  assert.equal(await listed('eastguild-1'), true, 'guild plot, any capitals');
  assert.equal((await detail('eastguild-1')).supporter, true);
  assert.equal(await listed('corridors-1'), false, 'a maintainer of a player shop');
  await setSupporter('Player2', false);
});
