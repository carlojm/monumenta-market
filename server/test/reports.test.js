// Status reports (anonymous) can be taken back for a few minutes with the
// one-time undo code the report answered with (7.5).

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, readDb, show, writeDb } from './helpers/api.js';

let server, as;
before(async () => { server = await startServer(); as = apiFor(server); });
after(() => server.stop());

const P = 'lime-1';
const status = async () => (await as(null).get(`/api/plots/${P}`)).body.latest_report;
const report = async (body) => (await as(null).post(`/api/plots/${P}/report`, body)).body;

test('a report can be undone with its code, and the status goes back', async () => {
  const before = await status();
  const r = await report({ activity: 'inactive', lock: 'locked' });
  assert.ok(r.id && r.undo, 'answers with an id and an undo code');
  assert.equal((await status()).activity, 'inactive');

  assert.equal((await as(null).delete(`/api/reports/${r.id}`, { undo: 'wrong' })).status, 404, 'wrong code');
  assert.equal((await as(null).delete(`/api/reports/${r.id}`)).status, 404, 'no code');
  const ok = await as(null).delete(`/api/reports/${r.id}`, { undo: r.undo });
  assert.equal(ok.status, 200, show(ok));
  assert.deepEqual(await status(), before, 'back to the status before');
  assert.equal((await as(null).delete(`/api/reports/${r.id}`, { undo: r.undo })).status, 404, 'only once');
});

test('the code is stored only as a hash, and stops working after 10 minutes', async () => {
  const r = await report({ activity: 'active', lock: 'unlocked' });
  const db = readDb(server);
  try {
    const row = db.prepare('SELECT undo_hash FROM reports WHERE id = ?').get(r.id);
    assert.ok(row.undo_hash && row.undo_hash !== r.undo, 'hashed');
  } finally { db.close(); }
  // Age it past the window (test database only).
  const w = writeDb(server);
  try { w.prepare("UPDATE reports SET created_at = datetime('now', '-11 minutes') WHERE id = ?").run(r.id); } finally { w.close(); }
  assert.equal((await as(null).delete(`/api/reports/${r.id}`, { undo: r.undo })).status, 404);
});
