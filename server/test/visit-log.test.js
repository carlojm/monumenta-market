// Visit history (12/31, lib/visitLog.js), from a fake Dynmap and a fake
// Mojang: visits by UUID, joined while someone stays, split when they leave
// for longer than two minutes; the owner's visits flagged; never names.
// Each sample stands for 30 seconds here (VISITS_TEST_CLOCK).

import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, readDb } from './helpers/api.js';

// corridors-1 is skelajon's, its NW corner at -694, 977 (8 x 8).
const VISITOR = { name: 'Visitor', x: -690, z: 980, y: 60, world: 'Project_Epic-plots' };
const players = [
  VISITOR,
  { name: 'Skelajon', x: -689, z: 981, y: 60, world: 'Project_Epic-plots' },
  { name: 'OnTheBeach', x: -760, z: 1100, y: 60, world: 'Project_Epic-plots' },
  { name: 'NoSuchPlayer', x: -760, z: 1101, y: 60, world: 'Project_Epic-plots' },
  { name: 'Tester', x: -760, z: 1102, y: 60, world: 'Project_Epic-plots' }, // a linked account
];
const UUIDS = { visitor: 'a'.repeat(32), skelajon: 'b'.repeat(32), onthebeach: 'c'.repeat(32) };
const TESTER = '00000000000000000000000000000001'; // test/helpers/fixtures.js, without dashes

const dynmap = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ players }));
});
const asked = []; // names Mojang was asked about
const mojang = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.split('/').pop());
  asked.push(name);
  const id = UUIDS[name.toLowerCase()];
  res.writeHead(id ? 200 : 404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(id ? { id, name } : { error: 'not found' }));
});
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const listen = (srv) => new Promise((resolve) => { srv.listen(0, '127.0.0.1', resolve); });

let server, as;
before(async () => {
  await listen(dynmap);
  await listen(mojang);
  server = await startServer({ env: {
    DYNMAP_URL: `http://127.0.0.1:${dynmap.address().port}`, PLAYERS_POLL_MS: '100', VISITS_SAMPLE_MS: '1',
    MOJANG_NAMES_URL: `http://127.0.0.1:${mojang.address().port}/names`, VISITS_TEST_CLOCK: '1',
  } });
  as = apiFor(server);
  await wait(1000); // several samples
});
after(() => { server.stop(); dynmap.close(); mojang.close(); });

const query = (sql, ...args) => { const db = readDb(server); try { return db.prepare(sql).all(...args); } finally { db.close(); } };
const visitsOf = (uuid) => query(`SELECT v.* FROM visits v JOIN people p ON p.id = v.person_id
  WHERE p.uuid = ? ORDER BY v.place, v.start`, uuid);

test('one visit per place while someone stays; time is 30 seconds a sample', () => {
  const visits = visitsOf(UUIDS.visitor);
  assert.deepEqual(visits.map((v) => v.place), ['_island', 'corridors-1'], JSON.stringify(visits));
  for (const v of visits) {
    assert.ok(v.seconds >= 90 && v.seconds % 30 === 0, `seconds: ${v.seconds}`);
    assert.equal(v.end - v.start, v.seconds, 'no gaps, so the visit spans exactly its time');
  }
});

test("the owner's visit to their own shop is flagged; nobody else's", () => {
  const [, own] = visitsOf(UUIDS.skelajon);
  assert.equal(own.place, 'corridors-1');
  assert.equal(own.own, 1);
  assert.ok(visitsOf(UUIDS.visitor).every((v) => v.own === 0));
  assert.ok(visitsOf(UUIDS.skelajon).find((v) => v.place === '_island').own === 0);
});

test('outside any plot: only the island; unknown players are not recorded', () => {
  assert.deepEqual(visitsOf(UUIDS.onthebeach).map((v) => v.place), ['_island']);
  assert.equal(query('SELECT COUNT(*) AS n FROM people')[0].n, 4, 'visitor, owner, beach, Tester');
});

test("a linked account's UUID is used without asking Mojang; Mojang is asked once per name", () => {
  assert.deepEqual(visitsOf(TESTER).map((v) => v.place), ['_island']);
  assert.ok(!asked.includes('Tester'), `asked: ${asked}`);
  for (const name of ['Visitor', 'Skelajon', 'OnTheBeach', 'NoSuchPlayer']) {
    assert.equal(asked.filter((n) => n === name).length, 1, `${name} asked once: ${asked}`);
  }
});

test('leaving for more than two minutes ends the visit; coming back starts a new one', async () => {
  players.splice(players.indexOf(VISITOR), 1);
  await wait(800); // several samples, 30 seconds each
  players.push(VISITOR);
  await wait(500);
  const plotVisits = visitsOf(UUIDS.visitor).filter((v) => v.place === 'corridors-1');
  assert.equal(plotVisits.length, 2, JSON.stringify(plotVisits));
  assert.ok(plotVisits[1].start - plotVisits[0].end > 120);
});

test('turning visit history off deletes it and stops recording; on starts again', async () => {
  assert.equal((await as('Tester').get('/api/auth/me')).body.account.visit_history, true);
  assert.ok(visitsOf(TESTER).length > 0);
  assert.equal((await as('Tester').put('/api/auth/me/visit-history', { on: 'no' })).status, 400);
  assert.equal((await as(null).put('/api/auth/me/visit-history', { on: false })).status, 401);

  const off = await as('Tester').put('/api/auth/me/visit-history', { on: false });
  assert.deepEqual(off.body, { visit_history: false });
  assert.equal(visitsOf(TESTER).length, 0, 'deleted');
  await wait(500); // samples go on, Tester still on the island
  assert.equal(visitsOf(TESTER).length, 0, 'not recorded again');
  assert.equal((await as('Tester').get('/api/auth/me')).body.account.visit_history, false);

  await as('Tester').put('/api/auth/me/visit-history', { on: true });
  await wait(500);
  assert.ok(visitsOf(TESTER).length > 0, 'recorded again');
});

test('deleting an account keeps its visit history unless asked to delete it too', async () => {
  // Player2 (uuid ...02) joins the island; ShopOwner (...03) too.
  players.push({ name: 'Player2', x: -760, z: 1103, y: 60, world: 'Project_Epic-plots' },
    { name: 'ShopOwner', x: -760, z: 1104, y: 60, world: 'Project_Epic-plots' });
  await wait(500);
  const p2 = '00000000000000000000000000000002';
  const owner = '00000000000000000000000000000003';
  assert.ok(visitsOf(p2).length && visitsOf(owner).length);

  assert.equal((await as('Player2').delete('/api/auth/me', { confirm_name: 'Player2' })).status, 200);
  assert.ok(visitsOf(p2).length > 0, 'kept by default');
  assert.equal((await as('ShopOwner').delete('/api/auth/me', { confirm_name: 'ShopOwner', delete_visits: true })).status, 200);
  assert.equal(visitsOf(owner).length, 0, 'deleted when asked');
  assert.ok(query('SELECT opted_out_at FROM people WHERE uuid = ?', owner)[0].opted_out_at, 'and not recorded again');
});

test('no names stored anywhere', () => {
  const tables = query("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name);
  for (const t of tables) {
    const rows = JSON.stringify(query(`SELECT * FROM ${t}`));
    assert.ok(!/Visitor|OnTheBeach|NoSuchPlayer/.test(rows), `no player names in ${t}`);
  }
});
