// Players on the market island (12/23), against a fake Dynmap: only those
// on the island, by name; the Locate boost polls faster; faces come through
// this server; nothing is stored.

import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, readDb } from './helpers/api.js';

let players = [];
let polls = 0;
let lastPoll = 0;
const face = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

const dynmap = http.createServer((req, res) => {
  if (req.url === '/standalone/dynmap_Project_Epic-plots.json') {
    polls++;
    lastPoll = Date.now();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ players, currentcount: players.length }));
  }
  if (req.url === '/tiles/faces/16x16/Renko_Usami.png') {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return res.end(face);
  }
  res.writeHead(404);
  res.end();
});

const at = (name, x, z, world = 'Project_Epic-plots') => ({ name, x, z, y: 60, world, type: 'player', account: name });
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

let server, as;
before(async () => {
  players = [at('Renko_Usami', -642, 1067), at('zed', -600, 1000), at('SpawnPerson', -2454, 1109),
    at('Elsewhere', -642, 1067, 'Project_Epic-valley'), at('bad name!', -650, 1000)];
  await new Promise((resolve) => { dynmap.listen(0, '127.0.0.1', resolve); });
  server = await startServer({ env: {
    DYNMAP_URL: `http://127.0.0.1:${dynmap.address().port}`, PLAYERS_POLL_MS: '1500', PLAYERS_BOOST_MS: '100',
    PLAYERS_REFRESH_MS: '500',
  } });
  as = apiFor(server);
});
after(() => { server.stop(); dynmap.close(); });

test('only players on the island, sorted by name', async () => {
  let body;
  for (let i = 0; i < 50 && !body?.at; i++) { body = (await as(null).get('/api/players')).body; await wait(50); }
  assert.deepEqual(body.players, [{ name: 'Renko_Usami', x: -642, z: 1067 }, { name: 'zed', x: -600, z: 1000 }]);
  assert.ok(body.at);
});

// Follow mode (12/24): a read now, answered with its list; not again within
// the limit (10 seconds; 0.5 here), however many ask.
test('?refresh=1 reads now, at most once per limit', async () => {
  while (Date.now() - lastPoll > 300) await wait(20); // just after a regular read
  await wait(600);
  players.push(at('Newcomer', -650, 1000));
  const before = polls;
  const body = (await as(null).get('/api/players?refresh=1')).body;
  assert.equal(polls - before, 1, 'one read');
  assert.ok(body.players.some((p) => p.name === 'Newcomer'), 'answered with the new list');
  await Promise.all([1, 2, 3].map(() => as(null).get('/api/players?refresh=1')));
  assert.equal(polls - before, 1, 'none again so soon');
  players.pop();
});

test('?live=1 polls faster for a while', async () => {
  await wait(200);
  const before = polls;
  // Several popups opening at once: still one chain of reads, every 0.1s.
  await Promise.all([1, 2, 3, 4, 5].map(() => as(null).get('/api/players?live=1')));
  await wait(700);
  const n = polls - before;
  assert.ok(n >= 4 && n <= 9, `boosted, one chain: ${n} polls in 0.7s`);
});

test('faces come through this server; a grey one when Dynmap has none; odd names are 404s', async () => {
  const res = await fetch(`${server.url}/api/players/face/Renko_Usami`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), face);
  const none = await fetch(`${server.url}/api/players/face/Nobody`);
  assert.equal(none.status, 200, 'no face on Dynmap: a plain grey one, never a broken image');
  assert.equal(none.headers.get('content-type'), 'image/png');
  assert.match(none.headers.get('cache-control'), /max-age=300/);
  assert.equal((await fetch(`${server.url}/api/players/face/..%2Fsecret`)).status, 404);
});

test('nothing about players is stored', () => {
  const db = readDb(server);
  try {
    const hits = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
      .filter(({ name }) => db.prepare(`SELECT * FROM ${name}`).all().some((row) => JSON.stringify(row).includes('Renko_Usami')));
    assert.deepEqual(hits, []);
  } finally { db.close(); }
});
