// Visit history (12/31, lib/visitLog.js), from a fake Dynmap: visits with a
// random visitor ID, joined while someone stays, split when they leave for
// more than two minutes; a new ID after a long break or once an ID is a
// "day" old; the owner's visits flagged; never names.
// Each sample stands for 30 seconds here (VISITS_TEST_CLOCK), and the
// break and the day are shortened: 15 and 50 samples.

import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { readDb } from './helpers/api.js';

// corridors-1 is skelajon's, its NW corner at -694, 977 (8 x 8).
const VISITOR = { name: 'Visitor', x: -690, z: 980, y: 60, world: 'Project_Epic-plots' };
const players = [
  VISITOR,
  { name: 'Skelajon', x: -689, z: 981, y: 60, world: 'Project_Epic-plots' },
  { name: 'OnTheBeach', x: -760, z: 1100, y: 60, world: 'Project_Epic-plots' },
  { name: 'AlsoOnTheBeach', x: -760, z: 1101, y: 60, world: 'Project_Epic-plots' },
];
const dynmap = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ players }));
});
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

let server;
before(async () => {
  await new Promise((resolve) => { dynmap.listen(0, '127.0.0.1', resolve); });
  server = await startServer({ env: {
    DYNMAP_URL: `http://127.0.0.1:${dynmap.address().port}`, PLAYERS_POLL_MS: '100', VISITS_SAMPLE_MS: '1',
    VISITS_TEST_CLOCK: '1', VISITS_ID_GAP: String(15 * 30), VISITS_ID_MAX: String(50 * 30),
  } });
  await samples(4);
});
after(() => { server.stop(); dynmap.close(); });

const query = (sql, ...args) => { const db = readDb(server); try { return db.prepare(sql).all(...args); } finally { db.close(); } };
// The latest sample's time: each one moves the latest visit's end on 30 seconds.
const latest = () => query('SELECT MAX(end) AS t FROM visits')[0].t ?? 0;
// Waits for n more samples.
async function samples(n) {
  for (let i = 0; i < 400 && !latest(); i++) await wait(25); // the first one
  const from = latest();
  for (let i = 0; i < 400 && latest() < from + n * 30; i++) await wait(25);
}
// Visitor's visits to corridors-1 (the one there who doesn't run it).
const visitorsVisits = () => query("SELECT * FROM visits WHERE place = 'corridors-1' AND own = 0 ORDER BY start");

test('one visit per place while someone stays, with one ID; time is 30 seconds a sample', () => {
  const [plot] = visitorsVisits();
  const island = query("SELECT * FROM visits WHERE place = '_island' AND visitor = ?", plot.visitor);
  assert.equal(island.length, 1, 'the same ID on the island');
  for (const v of [plot, island[0]]) {
    assert.ok(v.seconds >= 90 && v.seconds % 30 === 0, `seconds: ${v.seconds}`);
    assert.equal(v.end - v.start, v.seconds, 'no gaps, so the visit spans exactly its time');
  }
});

test("the owner's visit to their own shop is flagged; nobody else's", () => {
  const owners = query("SELECT * FROM visits WHERE place = 'corridors-1' AND own = 1");
  assert.equal(owners.length, 1);
  assert.notEqual(owners[0].visitor, visitorsVisits()[0].visitor);
  assert.equal(query("SELECT COUNT(*) AS n FROM visits WHERE place = '_island' AND own = 1")[0].n, 0);
});

test('everyone on the island is there, each with their own random ID; only plot squares count as plots', () => {
  const ids = query("SELECT DISTINCT visitor FROM visits WHERE place = '_island'").map((r) => r.visitor);
  assert.equal(ids.length, 4);
  assert.deepEqual(query('SELECT DISTINCT place FROM visits ORDER BY place').map((r) => r.place), ['_island', 'corridors-1']);
  assert.ok(ids.every((id) => Number.isInteger(id) && id > 0 && id < 2 ** 48));
  assert.ok(ids.some((id) => id > 1000), 'random, not counted up from 1');
});

test('a short break (over two minutes) starts a new visit, same ID', async () => {
  players.splice(players.indexOf(VISITOR), 1);
  await samples(6); // 3 minutes
  players.push(VISITOR);
  await samples(2);
  const [first, second] = visitorsVisits();
  assert.ok(second, 'two visits');
  assert.ok(second.start - first.end > 120);
  assert.equal(second.visitor, first.visitor);
});

test('a long break gets a new ID', async () => {
  players.splice(players.indexOf(VISITOR), 1);
  await samples(17); // longer than the break
  players.push(VISITOR);
  await samples(2);
  const visits = visitorsVisits();
  assert.equal(visits.length, 3);
  assert.notEqual(visits[2].visitor, visits[1].visitor);
});

test('an ID lasts a "day" at most, even while someone stays', async () => {
  await samples(30); // past 50 samples since the start
  const beach = query(`SELECT visitor, MIN(start) AS start, MAX(end) AS end FROM visits WHERE place = '_island'
    AND visitor NOT IN (SELECT visitor FROM visits WHERE place = 'corridors-1') GROUP BY visitor ORDER BY start`);
  assert.equal(beach.length, 4, `two beach players, two IDs each: ${JSON.stringify(beach)}`);
});

test('no names stored anywhere', () => {
  const tables = query("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name);
  for (const t of tables) {
    const rows = JSON.stringify(query(`SELECT * FROM ${t}`));
    assert.ok(!/Visitor|OnTheBeach/.test(rows), `no player names in ${t}`);
  }
});
