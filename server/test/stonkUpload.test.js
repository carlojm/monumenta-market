// StonkCo's uploads (1/1, routes/stonkUpload.js): their trades, sent with a
// token, gzipped or not; ones already saved are skipped, and a bad trade
// saves nothing.

import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { writeDb } from './helpers/api.js';

const TOKEN = 'test-stonkco-token';
let server;
before(async () => {
  server = await startServer({ env: { STONKCO_TOKEN: TOKEN } });
});
after(() => server.stop());

const now = Math.floor(Date.now() / 1000);
const upload = (body, { token = TOKEN, gzip = false } = {}) => {
  const json = typeof body === 'string' ? body : JSON.stringify(body);
  return fetch(`${server.url}/api/stonks/trades`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(gzip && { 'Content-Encoding': 'gzip' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: gzip ? gzipSync(json) : json,
  }).then(async (res) => ({ status: res.status, body: await res.json() }));
};
const saved = (item) => {
  const db = writeDb(server);
  const n = db.prepare('SELECT COUNT(*) AS n FROM stonk_trades WHERE item = ?').get(item).n;
  db.close();
  return n;
};

test('no token, or a wrong one: refused, nothing saved', async () => {
  const body = { 'Test-a': [[now - 3600, 10, 5]] };
  assert.equal((await upload(body, { token: null })).status, 401);
  assert.equal((await upload(body, { token: 'nope' })).status, 401);
  assert.equal(saved('Test-a'), 0);
});

test('trades are saved, gzipped too; sending them again adds nothing; a 4th number is ignored', async () => {
  const body = {
    'Test-b': [[now - 7200, 10, 5], [now - 3600, 11, 6, 99]],
    'Test-c': [[now - 3600, 2.5, 1]],
  };
  const first = await upload(body, { gzip: true });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { items: 2, trades: 3, added: 3, already_saved: 0 });
  // The whole history again, plus one new trade.
  body['Test-b'].push([now - 60, 12, 7]);
  const again = await upload(body);
  assert.deepEqual(again.body, { items: 2, trades: 4, added: 1, already_saved: 3 });
  assert.equal(saved('Test-b'), 3);

  // On the page's list straight away.
  const list = await fetch(`${server.url}/api/stonks`).then((res) => res.json());
  assert.ok(list.items.some((item) => item.name === 'Test-b'));
});

test('a bad trade: 400 naming it, and nothing from the upload saved', async () => {
  for (const [trades, says] of [
    [[[now, 10]], /Test-d\[0\]: expected \[unix seconds, price, volume\]/],
    [[[now, '10', 5]], /Test-d\[0\]/],
    [[[now * 1000, 10, 5]], /isn't a time in unix seconds/],
    [[[now, 0, 5]], /above 0/],
    ['nope', /expected a list of trades/],
  ]) {
    const res = await upload({ 'Test-ok': [[now - 10, 1, 1]], 'Test-d': trades });
    assert.equal(res.status, 400, JSON.stringify(trades));
    assert.match(res.body.error, says);
  }
  assert.equal((await upload([1, 2])).status, 400);
  assert.equal((await upload('{not json')).status, 400);
  assert.equal(saved('Test-ok'), 0);
});
