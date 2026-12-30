// The Stonks page's data (12/29): StonkCo's trades as candles (their own
// chart code, ported, with its quiet-hours close fixed), each candle's
// buys and sells, synthetic items from recipes, and the item list.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers/server.js';
import { apiFor, show, writeDb } from './helpers/api.js';

let server, as;
before(async () => { server = await startServer(); as = apiFor(server); });
after(() => server.stop());

const H = 3600;
const T = 20000 * 24 * H; // midnight UTC, so hour and day slots start here

// Adds trades ([item, ts, price, volume] each) to the test database.
function addTrades(rows) {
  const db = writeDb(server);
  const insert = db.prepare('INSERT INTO stonk_trades (item, ts, price, volume) VALUES (?, ?, ?, ?)');
  db.transaction(() => rows.forEach((row) => insert.run(...row)))();
  db.close();
}

test('trades become hour candles: buys and sells split, quiet hours flat, closes at the last trade', async () => {
  addTrades([
    ['Thing', T + 0.5 * H, 10, 1], // the first hour: only the price to open at
    ['Thing', T + 1.2 * H, 12, 2], // up: a buy
    ['Thing', T + 1.5 * H, 11, 3], // down: a sell
    // nothing in the third hour
    ['Thing', T + 3.5 * H, 9, 4], // after a quiet hour (StonkCo's code kept 11 as the close)
    ['Thing', T + 4.1 * H, 9.5, 1], // the newest hour, still in progress
  ]);
  const r = await as(null).get('/api/stonks/Thing?interval=1h');
  assert.equal(r.status, 200, show(r));
  assert.equal(r.body.synthetic, false);
  assert.deepEqual(r.body.points, [
    { t: T + H, o: 10, h: 12, l: 10, c: 11, v: 5, buy: 2, sell: 3, n: 2 },
    { t: T + 2 * H, o: 11, h: 11, l: 11, c: 11, v: 0, buy: 0, sell: 0, n: 0 },
    { t: T + 3 * H, o: 11, h: 11, l: 9, c: 9, v: 4, buy: 0, sell: 4, n: 1 },
    { t: T + 4 * H, o: 9, h: 9.5, l: 9, c: 9.5, v: 1, buy: 1, sell: 0, n: 1 },
  ]);
  assert.equal(r.body.as_of, T + 4.1 * H, 'as of the newest trade');
});

test('synthetics follow their recipe, and drop out when a part has no trades', async () => {
  // Mythic Dust = 4 P-dust + a Hyperexperience (64).
  addTrades([['P-dust', T + 0.5 * H, 2, 1], ['P-dust', T + 1.5 * H, 3, 1]]);
  const r = await as(null).get('/api/stonks/Mythic%20Dust?interval=1h');
  assert.equal(r.status, 200, show(r));
  assert.equal(r.body.synthetic, true);
  assert.deepEqual(r.body.points, [{ t: T + H, c: 4 * 3 + 64 }], 'closes only');

  const list = (await as(null).get('/api/stonks')).body.items;
  const dust = list.find((x) => x.name === 'Mythic Dust');
  assert.equal(dust.price, 76);
  assert.deepEqual(dust.parts, ['P-dust', 'Hyperexperience']);
  assert.ok(!list.some((x) => x.name === 'White Epic'), 'White has no trades yet');
});

test('the list has each item\'s price and its week, measured back from the newest trade', async () => {
  const r = await as(null).get('/api/stonks');
  assert.equal(r.status, 200, show(r));
  const thing = r.body.items.find((x) => x.name === 'Thing');
  assert.deepEqual(thing, {
    name: 'Thing', full: null, group: 'Other', currency: null, tags: [], order: 999, icon: null, synthetic: false, price: 9.5,
    change_1d: null, change_7d: null, change_30d: null, // nothing a day before
    trades_7d: 5, volume_7d: 11, first_trade_at: T + 0.5 * H, last_trade_at: T + 4.1 * H,
  });
});

test('new trades show up, and sending one again changes nothing', async () => {
  addTrades([['Thing', T + 26 * H, 22, 2]]); // a day on: the day's change has something to compare to
  let thing = (await as(null).get('/api/stonks')).body.items.find((x) => x.name === 'Thing');
  assert.equal(thing.price, 22);
  assert.equal(thing.change_1d, 1, 'up 100% from 11, the price a day before (hour 2)');

  const db = writeDb(server);
  const again = db.prepare('INSERT OR IGNORE INTO stonk_trades (item, ts, price, volume) VALUES (?, ?, ?, ?)')
    .run('Thing', T + 26 * H, 22, 2);
  db.close();
  assert.equal(again.changes, 0);
  thing = (await as(null).get('/api/stonks')).body.items.find((x) => x.name === 'Thing');
  assert.equal(thing.trades_7d, 6);
});

test('days limits how far back, and bad requests say why', async () => {
  const day = await as(null).get('/api/stonks/Thing?interval=1h&days=1');
  assert.equal(day.status, 200, show(day));
  assert.ok(day.body.points.every((p) => p.t >= day.body.as_of - 24 * H));
  assert.ok(day.body.points.length < 27);

  assert.equal((await as(null).get('/api/stonks/Nothing')).status, 404);
  assert.equal((await as(null).get('/api/stonks/Thing?interval=2h')).status, 400);
  assert.equal((await as(null).get('/api/stonks/Thing?days=0')).status, 400);
  assert.equal((await as(null).get('/api/stonks/Thing?days=1.5')).status, 400);
});

test('start and end show a window, end not included', async () => {
  const all = (await as(null).get('/api/stonks/Thing?interval=1h')).body.points;
  const [start, end] = [all[1].t, all.at(-2).t];
  const span = await as(null).get(`/api/stonks/Thing?interval=1h&start=${start}&end=${end}`);
  assert.equal(span.status, 200, show(span));
  assert.deepEqual(span.body.points.map((p) => p.t), all.slice(1, -2).map((p) => p.t));

  assert.equal((await as(null).get(`/api/stonks/Thing?start=${start}`)).status, 400);
  assert.equal((await as(null).get(`/api/stonks/Thing?start=${end}&end=${start}`)).status, 400);
  assert.equal((await as(null).get('/api/stonks/Thing?start=1.5&end=9')).status, 400);
});

test('an exchange item shows as two hyper-currency views, and the item itself is hidden', async () => {
  addTrades([
    ['R2R3 Currency', T + 30 * H, 2, 10], // the first hour: only the price to open at
    ['R2R3 Currency', T + 31.5 * H, 2.5, 20], // up: a buy (turned over, a sell)
  ]);
  const list = (await as(null).get('/api/stonks')).body.items;
  assert.equal(list.find((x) => x.name === 'R2R3 Currency'), undefined);
  assert.equal(list.find((x) => x.name === 'HCS to AR').price, 160); // 64 x 2.5
  assert.equal(list.find((x) => x.name === 'HAR to CCS').price, 25.6); // 64 / 2.5

  const times = (await as(null).get('/api/stonks/HCS%20to%20AR?interval=1h')).body.points.at(-1);
  assert.deepEqual([times.o, times.h, times.l, times.c, times.buy, times.sell], [128, 160, 128, 160, 20, 0]);
  // Turned over: the high comes from the low, and the buy is a sell.
  const into = (await as(null).get('/api/stonks/HAR%20to%20CCS?interval=1h')).body.points.at(-1);
  assert.deepEqual([into.o, into.h, into.l, into.c, into.buy, into.sell], [32, 32, 25.6, 25.6, 0, 20]);
});
