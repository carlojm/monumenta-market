// Foot traffic per plot (12/23), from a fake Dynmap: a visitor and the
// shop's owner stand in corridors-1, someone else on the beach. Counted per
// day and for all time, with and without owners; never by name.

import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, readDb } from './helpers/api.js';

// corridors-1 is skelajon's, its NW corner at -694, 977 (8 x 8).
const players = [
  { name: 'Visitor', x: -690, z: 980, y: 60, world: 'Project_Epic-plots' },
  { name: 'Skelajon', x: -689, z: 981, y: 60, world: 'Project_Epic-plots' },
  { name: 'OnTheBeach', x: -760, z: 1100, y: 60, world: 'Project_Epic-plots' },
];
const dynmap = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ players }));
});
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

let server, as;
before(async () => {
  await new Promise((resolve) => { dynmap.listen(0, '127.0.0.1', resolve); });
  server = await startServer({ env: {
    DYNMAP_URL: `http://127.0.0.1:${dynmap.address().port}`, PLAYERS_POLL_MS: '150', VISITS_SAMPLE_MS: '1',
  } });
  as = apiFor(server);
  await wait(1000); // several polls, each one a sample here
});
after(() => { server.stop(); dynmap.close(); });

const query = (sql) => { const db = readDb(server); try { return db.prepare(sql).all(); } finally { db.close(); } };

test('one visitor a day, however long they stay; time adds up', async () => {
  const plot = (await as(null).get('/api/plots')).body.find((p) => p.id === 'corridors-1');
  const v = plot.visits;
  assert.equal(v.day, 1, JSON.stringify(v)); // different people in the last 24 hours (the visit history)
  assert.equal(v.recent, 1);
  assert.equal(v.total, 1);
  assert.ok(v.recent_seconds >= 90 && v.recent_seconds % 30 === 0, `30 seconds a sample: ${v.recent_seconds}`);
  assert.equal(v.total_seconds, v.recent_seconds);
});

test('the owner counts only in the _all numbers', () => {
  const [day] = query("SELECT * FROM plot_visits WHERE plot_id = 'corridors-1'");
  assert.equal(day.visitors, 1);
  assert.equal(day.visitors_all, 2);
  assert.equal(day.seconds_all, day.seconds * 2);
  const [total] = query("SELECT * FROM plot_visits_total WHERE plot_id = 'corridors-1'");
  assert.equal(total.visitors_all, 2);
});

test('paths and beaches count for nothing; plots nobody visited have no numbers', async () => {
  assert.equal(query('SELECT * FROM plot_visits').length, 1, 'only corridors-1');
  const plots = (await as(null).get('/api/plots')).body;
  assert.equal(plots.filter((p) => p.visits).length, 1);
});

test('no names stored', () => {
  const tables = query("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name);
  for (const t of tables) {
    const rows = JSON.stringify(query(`SELECT * FROM ${t}`));
    assert.ok(!/Visitor|OnTheBeach/.test(rows), `no player names in ${t}`);
  }
});
