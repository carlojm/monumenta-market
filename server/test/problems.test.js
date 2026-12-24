// Report a problem (12/23): anonymous, an optional shop and email; staff see
// them in Problems; only admins see the email, and resolving clears it.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, readDb, show } from './helpers/api.js';

let server, as;
before(async () => { server = await startServer(); as = apiFor(server); });
after(() => server.stop());

const send = (body, name = null) => as(name).post('/api/problems', body);
const listAs = async (name) => (await as(name).get('/api/admin/problems')).body;

test('anyone can send one; it never records an account', async () => {
  let r = await send({ message: 'That screenshot is mine', plot_id: 'corridors-1', email: 'me@example.com' }, 'Tester');
  assert.equal(r.status, 201, show(r));
  r = await send({ message: 'Map is off by one' });
  assert.equal(r.status, 201, show(r));
  const db = readDb(server);
  try {
    const columns = db.prepare('PRAGMA table_info(problems)').all().map((c) => c.name);
    assert.ok(!columns.some((c) => /account|ip/.test(c)), `no account or IP column: ${columns}`);
  } finally { db.close(); }
});

test('bad input is turned down', async () => {
  assert.equal((await send({ message: '  ' })).status, 400);
  assert.equal((await send({ message: 'x'.repeat(2001) })).status, 400);
  assert.equal((await send({ message: 'Hi', plot_id: 'nowhere-9' })).status, 400);
  assert.equal((await send({ message: 'Hi', email: 'not an email' })).status, 400);
});

test('staff only; admins see the email, moderators only that there is one', async () => {
  assert.equal((await as(null).get('/api/admin/problems')).status, 401);
  assert.equal((await as('Tester').get('/api/admin/problems')).status, 403);
  const admin = await listAs('AdminTester');
  const withEmail = admin.open.find((p) => p.has_email);
  assert.equal(withEmail.email, 'me@example.com');
  assert.equal(withEmail.owner != null || withEmail.shop_name != null, true, 'names the shop');
  const mod = await listAs('ModTester');
  const seen = mod.open.find((p) => p.id === withEmail.id);
  assert.ok(seen.has_email && !('email' in seen), JSON.stringify(seen));
});

test('resolving clears the email and logs no text; un-resolving keeps it cleared', async () => {
  const { id } = (await listAs('AdminTester')).open.find((p) => p.has_email);
  let r = await as('ModTester').post(`/api/admin/problems/${id}/resolve`);
  assert.equal(r.status, 200, show(r));
  let list = await listAs('AdminTester');
  const done = list.resolved.find((p) => p.id === id);
  assert.ok(done && !done.has_email && done.email === null, JSON.stringify(done));
  assert.equal((await as('ModTester').post(`/api/admin/problems/${id}/resolve`)).status, 404, 'already resolved');
  r = await as('ModTester').post(`/api/admin/problems/${id}/unresolve`);
  assert.equal(r.status, 200, show(r));
  list = await listAs('AdminTester');
  assert.ok(list.open.some((p) => p.id === id && !p.has_email));
  const log = (await as('ModTester').get('/api/admin/modlog?kind=staff')).body.entries;
  assert.ok(log.some((e) => e.action === 'problem.resolve'), 'in the staff log');
  assert.ok(!log.some((e) => /screenshot is mine/.test(e.details ?? '')), 'never the message');
});

// The limit (5 an hour per IP, lib/rateLimits.js) isn't tested here: limits are off
// in the test server, like every other limit.
