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

// 12/21: reports belong to the shop they were about. A new shop on the plot
// starts with none; bringing the old shop back brings its reports back.
test("a new shop doesn't inherit the old shop's reports", async () => {
  const plot = (await as(null).get('/api/plots')).body.find((p) => p.shop && !p.shop.guild_name && p.id !== P && p.id.startsWith('lime-')).id;
  const report = await as(null).post(`/api/plots/${plot}/report`, { activity: 'inactive', lock: 'locked' });
  assert.equal(report.status, 201, show(report));
  const detail = async () => (await as(null).get(`/api/plots/${plot}`)).body;
  assert.equal((await detail()).latest_report.activity, 'inactive');

  assert.equal((await as('ModTester').post(`/api/plots/${plot}/vacate`)).status, 200);
  assert.equal((await detail()).latest_report, null, 'an empty plot has no status');
  assert.equal((await as('ModTester').put(`/api/plots/${plot}/shop`, { owner: 'Next_Owner' })).status, 201);
  let now = await detail();
  assert.equal(now.latest_report, null, 'the new shop starts fresh');
  assert.deepEqual(now.reports, []);
  assert.equal((await as(null).get('/api/plots')).body.find((p) => p.id === plot).latest_report, null, 'in the list too');

  // Undo the new shop, then the closing: the old shop and its report are back.
  const log = (await as('ModTester').get('/api/admin/modlog?kind=all')).body.entries;
  const opened = log.find((e) => e.action === 'shop.open' && e.target === `plot:${plot}`);
  const closed = log.find((e) => e.action === 'shop.vacate' && e.target === `plot:${plot}`);
  assert.equal((await as('ModTester').post(`/api/revisions/${opened.revision_id}/revert`)).status, 201);
  assert.equal((await as('ModTester').post(`/api/revisions/${closed.revision_id}/revert`)).status, 201);
  now = await detail();
  assert.equal(now.latest_report.activity, 'inactive');
  assert.equal(now.reports.length > 0, true);
});

// 12/21: the status carries a reliability score (lib/reliability.js) for colors.
test('the status has a score from recent reports, in the list and on the card', async () => {
  const plot = (await as(null).get('/api/plots')).body.find((p) => p.shop && p.id.startsWith('lime-') && p.id !== P).id;
  assert.equal((await as(null).post(`/api/plots/${plot}/report`, { activity: 'active', lock: 'unlocked' })).status, 201);
  const listed = (await as(null).get('/api/plots')).body.find((p) => p.id === plot).latest_report;
  assert.equal(typeof listed.score, 'number');
  assert.ok(listed.score > 0.5, `${listed.score}`);
  assert.equal((await as(null).get(`/api/plots/${plot}`)).body.latest_report.score, listed.score);
});
