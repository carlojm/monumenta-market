// Player heads as shop icons (7.35), against a fake Mojang: the admin's
// check gives player shops their owner's head (Steve without a skin), saves
// the owner's UUID, then notices new skins and new names, never touches an
// uploaded icon, and stops when Mojang says "too many requests".

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { startServer } from './helpers/server.js';
import { ACCOUNTS } from './helpers/fixtures.js';
import { apiFor, readDb, show, writeDb } from './helpers/api.js';

const STEVE = '/texture/1a4af718455d4aab528e7a61f86fa25e6a369d1768dcb13f7df319a713eb810b';
const plain = (uuid) => uuid.replaceAll('-', '');
const SHOP_OWNER = plain(ACCOUNTS.find((a) => a.name === 'ShopOwner').uuid); // owns corridors-2

// A 64x64 skin: the face one color, the hat layer clear but for its top-left
// pixel (so the head's top-left corner shows the hat).
async function skin(face, hat = [200, 0, 0]) {
  const px = Buffer.alloc(64 * 64 * 4);
  for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) px.set([...face, 255], (y * 64 + x) * 4);
  px.set([...hat, 255], (8 * 64 + 40) * 4);
  return sharp(px, { raw: { width: 64, height: 64, channels: 4 } }).png().toBuffer();
}

// --- The fake Mojang ---
// players: uuid -> { name, skin (a texture id) or null }. Names not listed
// are found too (as players without a skin), except those in `unknown`.
const players = new Map([[SHOP_OWNER, { name: 'ShopOwner', skin: 'green' }]]);
const unknown = new Set(['skelajon']); // corridors-1's owner
const textures = new Map();
let busy = false;
const uuidOf = (name) => crypto.createHash('md5').update(name.toLowerCase()).digest('hex');

const mojang = http.createServer((req, res) => {
  const send = (status, body, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  if (busy) return send(429, { error: 'TooManyRequestsException' });
  const [, kind, ...rest] = req.url.split('/');
  const arg = decodeURIComponent(rest.join('/'));
  if (kind === 'names') {
    if (unknown.has(arg.toLowerCase())) return send(404, { error: 'NOT_FOUND' });
    let known = [...players].find(([, p]) => p.name.toLowerCase() === arg.toLowerCase());
    if (!known) {
      known = [uuidOf(arg), { name: arg, skin: null }];
      players.set(...known);
    }
    return send(200, { id: known[0], name: known[1].name });
  }
  if (kind === 'profiles') {
    const p = players.get(arg);
    if (!p) return send(204, '');
    const tex = p.skin ? { SKIN: { url: `${mojang.url}/texture/${p.skin}` } } : {};
    const value = Buffer.from(JSON.stringify({ profileId: arg, profileName: p.name, textures: tex })).toString('base64');
    return send(200, { id: arg, name: p.name, properties: [{ name: 'textures', value }] });
  }
  if (kind === 'texture') {
    const png = textures.get(`/texture/${arg}`);
    return png ? send(200, png, 'image/png') : send(404, 'no such texture', 'text/plain');
  }
  send(404, {});
});

let server, as;
before(async () => {
  textures.set('/texture/green', await skin([10, 200, 30]));
  textures.set('/texture/blue', await skin([20, 40, 220]));
  textures.set(STEVE, await skin([150, 100, 70], [0, 0, 0]));
  await new Promise((resolve) => { mojang.listen(0, '127.0.0.1', resolve); });
  mojang.url = `http://127.0.0.1:${mojang.address().port}`;
  server = await startServer({ env: {
    MOJANG_NAMES_URL: `${mojang.url}/names`, MOJANG_PROFILES_URL: `${mojang.url}/profiles`, MOJANG_TEXTURES_URL: mojang.url,
  } });
  as = apiFor(server);
});
after(() => { server.stop(); mojang.close(); });

const query = (sql, ...args) => { const db = readDb(server); try { return db.prepare(sql).get(...args); } finally { db.close(); } };
const shopOn = (plot) => query('SELECT * FROM shops WHERE plot_id = ? AND closed_at IS NULL', plot);
const iconOf = (plot) => query(`SELECT i.* FROM images i JOIN shops s ON s.id = i.shop_id WHERE s.plot_id = ? AND s.closed_at IS NULL
  AND i.kind = 'icon' AND i.status = 'approved' ORDER BY i.id DESC LIMIT 1`, plot);
const lastRevision = (plot) => query('SELECT * FROM revisions WHERE plot_id = ? ORDER BY id DESC LIMIT 1', plot);

// Starts a check and waits for it to finish.
async function check() {
  const r = await as('AdminTester').post('/api/admin/heads/check');
  assert.equal(r.status, 202, show(r));
  for (let i = 0; i < 400; i++) {
    const { job } = (await as('AdminTester').get('/api/admin/heads')).body;
    if (!job.running) return job;
    await new Promise((resolve) => { setTimeout(resolve, 25); });
  }
  throw new Error('The head check never finished');
}

// The icon's pixel at (x, y), as [r, g, b].
async function pixel(plot, x, y) {
  const res = await fetch(`${server.url}${iconOf(plot).url}`);
  const { data, info } = await sharp(Buffer.from(await res.arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return [...data.subarray(at, at + 3)];
}

test('only admins can run or watch the check', async () => {
  assert.equal((await as('ModTester').post('/api/admin/heads/check')).status, 403);
  assert.equal((await as('ModTester').get('/api/admin/heads')).status, 403);
  assert.equal((await as(null).get('/api/admin/heads')).status, 401);
  assert.equal((await as('AdminTester').get('/api/admin/heads')).body.job, null, 'none yet');
});

test('the first check gives player shops heads and saves owners\' UUIDs', async () => {
  const job = await check();
  assert.equal(job.done, job.total);
  assert.ok(job.counts.added > 100, JSON.stringify(job.counts));
  assert.equal(job.counts['not-found'], 1, 'skelajon');
  assert.equal(job.counts.failed, 0);

  // ShopOwner has an account: its UUID is used, and their skin.
  assert.equal(shopOn('corridors-2').owner_uuid, SHOP_OWNER);
  assert.equal(iconOf('corridors-2').source, 'head');
  assert.deepEqual(await pixel('corridors-2', 64, 64), [10, 200, 30], 'the face');
  assert.deepEqual(await pixel('corridors-2', 4, 4), [200, 0, 0], 'the hat layer on top');
  const rev = lastRevision('corridors-2');
  assert.equal(rev.summary, 'Player head added');
  assert.equal(rev.direct, 1);

  // No skin of their own: Steve.
  const other = iconOf('cyan-1');
  assert.equal(other.source, 'default-head');
  assert.deepEqual(await pixel('cyan-1', 64, 64), [150, 100, 70]);
  assert.ok(shopOn('cyan-1').owner_uuid, 'found by name');

  assert.equal(iconOf('corridors-1'), undefined, 'not found: no icon');
  assert.ok(shopOn('corridors-1').head_checked_at, 'but checked');
  assert.equal(iconOf('eastguild-1'), undefined, 'guild shops are left out');

  const entry = (await as('AdminTester').get('/api/admin/modlog?kind=staff')).body.entries.find((e) => e.action === 'heads.check');
  assert.ok(entry, 'in the Mod log');
});

test('checking again changes nothing', async () => {
  const job = await check();
  assert.equal(job.counts.added, 0);
  assert.equal(job.counts.updated, 0);
  assert.equal(job.counts.unchanged, job.total - 1);
});

test('a new skin replaces the head; a new name follows; an uploaded icon is left alone', async () => {
  players.set(SHOP_OWNER, { name: 'ShopOwnerNew', skin: 'blue' });
  // cyan-1's owner gets a skin, but its icon now counts as uploaded.
  const cyanUuid = shopOn('cyan-1').owner_uuid;
  players.set(cyanUuid, { name: shopOn('cyan-1').owner, skin: 'blue' });
  const db = writeDb(server);
  db.prepare("UPDATE images SET source = 'upload' WHERE id = ?").run(iconOf('cyan-1').id);
  db.close();

  const job = await check();
  assert.equal(job.counts.updated, 1, JSON.stringify(job.counts));
  assert.equal(job.counts.renamed, 1);
  assert.deepEqual(await pixel('corridors-2', 64, 64), [20, 40, 220]);
  assert.equal(shopOn('corridors-2').owner, 'ShopOwnerNew');
  assert.equal(shopOn('corridors-2').owner_uuid, SHOP_OWNER, 'kept through the rename');
  assert.equal(lastRevision('corridors-2').summary, 'Player head updated (new skin); Owner renamed in Minecraft');
  assert.deepEqual(await pixel('cyan-1', 64, 64), [150, 100, 70], 'still the old one');
});

test('a head change can be reverted like any edit', async () => {
  const rev = lastRevision('corridors-2');
  const r = await as('ModTester').post(`/api/revisions/${rev.id}/revert`);
  assert.equal(r.status, 201, show(r));
  assert.equal(shopOn('corridors-2').owner, 'ShopOwner');
  assert.deepEqual(await pixel('corridors-2', 64, 64), [10, 200, 30]);
});

test('renaming the owner in the plot editor forgets the UUID', async () => {
  const r = await as('ModTester').put('/api/plots/corridors-2/shop', { owner: 'Someone_Else', rename: true });
  assert.equal(r.status, 200, show(r));
  assert.equal(shopOn('corridors-2').owner_uuid, null);
});

test('"too many requests" stops the check', async () => {
  busy = true;
  const job = await check();
  busy = false;
  assert.equal(job.stopped, 'busy');
  assert.equal(job.done, 0);
});
