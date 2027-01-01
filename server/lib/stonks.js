// server/lib/stonks.js
//
// The Stonks page's numbers (12/29), from StonkCo's trades (stonk_trades).
// A ported version of StonkCo's own chart code (their synthetics.py), so our
// charts match theirs, with two changes:
//   - a candle after quiet hours closes at its last trade (theirs could
//     keep the old price as the close)
//   - each candle also splits its volume into buys and sells. A stonk's
//     price rises when someone buys and falls when someone sells, so a
//     trade that moved the price up was a buy, and down, a sell.
//
// Items are StonkCo's own (real trades) or synthetic: a recipe over other
// items (data/stonk-synthetics.json), like an Epic's crafting cost or a
// price index. Synthetics only have closing prices; their highs and lows
// would only be guesses.
//
// Reading trades out of SQLite is the slow part (a few µs each), so all of
// them are read once into compact arrays (24 bytes a trade: 4.5 MB for the
// first 14 months) and everything is worked out from those. They're read
// again when the trades change, about once a day.

import fs from 'node:fs';
import db from '../db/init.js';

const readData = (file) => JSON.parse(fs.readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8'));
const RECIPES = readData('stonk-synthetics.json');
// What each item is (12/29, checked against the game and its wiki): its
// full in-game name, its group on the page and its place in it (order),
// the region currency it's priced in (cxp, ccs, ar), the shop tags it ties
// to, and its icon (client/public/stonk-icons). An item missing here still
// shows, under Other.
const ABOUT = readData('stonk-items.json');
const about = (name) => {
  const { full = null, group = 'Other', currency = null, tags = [], order = 999, icon = null } = ABOUT[name] ?? {};
  return { full, group, currency, tags, order, icon };
};

// Currency exchange views (12/29). Each of StonkCo's exchange items is one
// price: the higher region's money per the lower's (R2R3 at 2.27 is 2.27 AR
// for each CCS). The barrels trade hyper currency, so each item shows as
// two views: a hyper currency priced in the other region's money, 64 times
// the price (1 HCS = 145 AR) or 64 over it (1 HAR = 28 CCS). The second
// turns the chart over, so a candle's high and low, and its buys and
// sells, swap. The items themselves aren't listed, only their views.
const VIEWS = Object.entries(ABOUT).filter(([, x]) => x.from).map(([name, x]) => ({ name, from: x.from, invert: x.invert }));
const VIEW_SOURCES = new Set(VIEWS.map((v) => v.from));
const HYPER = 64;
const viewPrice = (p, invert) => (invert ? HYPER / p : HYPER * p);
const viewCandle = (d, invert) => (invert
  ? { ...d, o: HYPER / d.o, h: HYPER / d.l, l: HYPER / d.h, c: HYPER / d.c, buy: d.sell, sell: d.buy }
  : { ...d, o: HYPER * d.o, h: HYPER * d.h, l: HYPER * d.l, c: HYPER * d.c });

// Recipe parts that are fixed amounts of a region's currency, not traded
// items (from synthetics.py): the hyper form is worth 64, the compressed 1,
// the base 1/8.
const FIXED = {
  Hyperexperience: 64, 'Hypercrystalline Shard': 64, 'Hyperchromatic Archos Ring': 64,
  'Concentrated Experience': 1, 'Compressed Crystalline Shard': 1, 'Archos Ring': 1,
  'Experience Bottle': 0.125, 'Crystalline Shard': 0.125,
};

const HOUR = 3600;
const DAY = 24 * HOUR;
// Candle sizes. Weeks start on Monday (the unix epoch was a Thursday).
export const INTERVALS = {
  '1h': { size: HOUR, offset: 0 },
  '4h': { size: 4 * HOUR, offset: 0 },
  '8h': { size: 8 * HOUR, offset: 0 },
  '1d': { size: DAY, offset: 0 },
  '1w': { size: 7 * DAY, offset: 4 * DAY },
};

// The most points one chart sends (the newest; a year of hours is 8,760).
export const MAX_POINTS = 2000;

const everyTrade = db.prepare('SELECT item, ts, price, volume FROM stonk_trades ORDER BY item, ts, id').raw();
const tradeCounts = db.prepare('SELECT item, count(*) FROM stonk_trades GROUP BY item ORDER BY item').raw();
const insertTrade = db.prepare('INSERT OR IGNORE INTO stonk_trades (item, ts, price, volume) VALUES (?, ?, ?, ?)');

// --- What's worked out, dropped when the trades change. data_version
// changes when another connection writes (the tests, an import script);
// our own writes (addTrades) drop it themselves.
//   trades: item -> { ts, price, volume } (Float64Arrays, oldest first)
//   closes: closing prices (see Closes), for synthetics and the list; a
//     year of hours is 70 kB, so they're all kept
//   charts: real items' full candles; a year of hours is about 1.5 MB, so
//     only the most recently used MAX_CHARTS (a Map keeps insertion order:
//     a hit moves its entry to the end, so the first is the oldest)
const MAX_CHARTS = 20;
let state = null;
let seenVersion = null;

function current() {
  const version = db.pragma('data_version', { simple: true });
  if (version !== seenVersion) {
    seenVersion = version;
    state = null;
  }
  if (!state) state = { trades: readTrades(), closes: new Map(), charts: new Map(), list: null };
  return state;
}

// Every item's trades, straight into Float64Arrays. 1/1: rows are read one
// at a time (iterate), not all at once (all): 186k trades as row arrays were
// 44 MB of throwaway objects for 4.5 MB of numbers, and with an upload on
// top that ran the 512 MB server out of memory. The counts come first, to
// size the arrays; both in one read transaction, so they agree.
const readTrades = db.transaction(() => {
  const trades = new Map();
  for (const [item, n] of tradeCounts.iterate()) {
    trades.set(item, { ts: new Float64Array(n), price: new Float64Array(n), volume: new Float64Array(n) });
  }
  let series = null;
  let k = 0;
  for (const [item, ts, price, volume] of everyTrade.iterate()) {
    if (series !== trades.get(item)) {
      series = trades.get(item);
      k = 0;
    }
    series.ts[k] = ts;
    series.price[k] = price;
    series.volume[k] = volume;
    k++;
  }
  return trades;
});

// --- Candles ---

// One item's trades as candles of `interval`, oldest first:
//   { t, o, h, l, c, v, buy, sell, n }
// t: when the candle opens (unix seconds, on the interval's grid). Every
// slot from the second one on gets a candle, quiet ones too (flat, at the
// last price): the first slot is skipped, as it has no price to open at.
// The newest candle may still be in progress. `onlyCloses` skips the rest
// (Closes, below).
function buildCandles({ ts, price: prices, volume }, interval, onlyCloses = false) {
  const { size, offset } = INTERVALS[interval];
  const total = ts.length;
  if (total < 2) return onlyCloses ? { start: 0, size, c: new Float64Array(0) } : [];
  const slotOf = (t) => Math.floor((t - offset) / size) * size + offset;
  const start = slotOf(ts[0]) + size;
  const count = Math.max(0, (slotOf(ts[total - 1]) - start) / size + 1);
  let i = 0;
  let price = prices[0];
  for (; i < total && ts[i] < start; i++) price = prices[i];

  if (onlyCloses) {
    const c = new Float64Array(count);
    for (let k = 0; k < count; k++) {
      const end = start + (k + 1) * size;
      for (; i < total && ts[i] < end; i++) price = prices[i];
      c[k] = price;
    }
    return { start, size, c };
  }

  const candles = [];
  for (let k = 0; k < count; k++) {
    const t = start + k * size;
    const candle = { t, o: price, h: price, l: price, c: price, v: 0, buy: 0, sell: 0, n: 0 };
    for (; i < total && ts[i] < t + size; i++) {
      const p = prices[i];
      if (p > price) candle.buy += volume[i];
      else if (p < price) candle.sell += volume[i];
      candle.v += volume[i];
      candle.n++;
      price = p;
      if (p > candle.h) candle.h = p;
      if (p < candle.l) candle.l = p;
    }
    candle.c = price;
    candles.push(candle);
  }
  return candles;
}

// --- Closes and synthetics ---

// Closing prices on an interval's grid, compactly: every slot has one, so
// a series is just when it starts, the slot size and the prices in order.
// { start, size, c: Float64Array }
const map = (a, f) => ({ ...a, c: a.c.map(f) });

// Two series combined where both have a price: from the later start to the
// earlier end.
function combine(a, b, op) {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.start + a.c.length * a.size, b.start + b.c.length * b.size);
  const n = Math.max(0, (end - start) / a.size);
  const ia = (start - a.start) / a.size;
  const ib = (start - b.start) / b.size;
  const c = new Float64Array(n);
  for (let k = 0; k < n; k++) c[k] = op(a.c[ia + k], b.c[ib + k]);
  return { start, size: a.size, c };
}

// A recipe, part by part, in order: a number adds that many of the item
// (negative: takes it away), "multiply"/"divide" combine the running total
// with the item, a FIXED part adds a fixed amount. Unlike StonkCo's code, a
// fixed amount listed first isn't lost: it's added once there's a total.
// Throws if a part has no trades (or the recipe loops).
function buildSynthetic(name, interval, seen) {
  if (seen.has(name)) throw new Error(`Stonk recipe loop at ${name}`);
  const inner = new Set(seen).add(name);
  let total = null;
  let pending = 0;
  for (const [part, amount] of Object.entries(RECIPES[name])) {
    if (part in FIXED) {
      if (total) total = map(total, (x) => x + FIXED[part] * amount);
      else pending += FIXED[part] * amount;
      continue;
    }
    const series = closesOf(part, interval, inner);
    if (amount === 'multiply' || amount === 'divide') {
      if (!total) throw new Error(`Stonk recipe ${name} starts with ${amount}`);
      total = combine(total, series, amount === 'multiply' ? (x, y) => x * y : (x, y) => x / y);
    } else {
      const scaled = map(series, (x) => x * amount);
      total = total ? combine(total, scaled, (x, y) => x + y) : scaled;
    }
  }
  if (!total) return { start: 0, size: INTERVALS[interval].size, c: new Float64Array(0) };
  return pending ? map(total, (x) => x + pending) : total;
}

function closesOf(name, interval, seen = new Set()) {
  const { trades, closes } = current();
  const key = `${name}|${interval}`;
  if (!closes.has(key)) {
    if (name in RECIPES) closes.set(key, buildSynthetic(name, interval, seen));
    else if (trades.has(name)) closes.set(key, buildCandles(trades.get(name), interval, true));
    else throw new Error(`No stonk trades for ${name}`);
  }
  return closes.get(key);
}

// A real item's full candles.
function candlesOf(name, interval) {
  const { trades, charts } = current();
  const key = `${name}|${interval}`;
  let value = charts.get(key);
  if (value) charts.delete(key);
  else value = buildCandles(trades.get(name), interval);
  charts.set(key, value);
  if (charts.size > MAX_CHARTS) charts.delete(charts.keys().next().value);
  return value;
}

// Closes as chart points, { t, c }.
const points = ({ start, size, c }) => Array.from(c, (x, k) => ({ t: start + k * size, c: x }));

// --- The item list ---

// The index of the last entry in a sorted array at or before `time`, or -1.
function lastAtOrBefore(sorted, time) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// Every item with its latest price and how it moved over the last day,
// week and 30 days, measured back from the newest trade (StonkCo sends a day at a time,
// so "now" is as of their last round). Real items also get their trades
// and volume over the week. Synthetics use their hourly closes, and ones
// whose parts have no trades yet are left out.
export function listItems() {
  const state = current();
  if (state.list) return state.list;
  const { trades } = state;
  let asOf = 0;
  for (const { ts } of trades.values()) asOf = Math.max(asOf, ts[ts.length - 1]);
  const change = (now, then) => (then ? (now - then) / then : null);

  const items = [];
  const sources = new Map(); // exchange items, for their views
  for (const [name, { ts, price, volume }] of trades) {
    const at = (time) => price[lastAtOrBefore(ts, time)] ?? null;
    const now = price[price.length - 1];
    const weekStart = lastAtOrBefore(ts, asOf - 7 * DAY) + 1;
    let volume7d = 0;
    for (let i = weekStart; i < ts.length; i++) volume7d += volume[i];
    const entry = {
      name, ...about(name), synthetic: false, price: now,
      change_1d: change(now, at(asOf - DAY)),
      change_7d: change(now, at(asOf - 7 * DAY)),
      change_30d: change(now, at(asOf - 30 * DAY)),
      trades_7d: ts.length - weekStart, volume_7d: volume7d,
      first_trade_at: ts[0], last_trade_at: ts[ts.length - 1],
    };
    if (VIEW_SOURCES.has(name)) sources.set(name, { entry, at });
    else items.push(entry);
  }
  for (const { name, from, invert } of VIEWS) {
    const source = sources.get(from);
    if (!source) continue;
    const { entry, at } = source;
    const now = viewPrice(entry.price, invert);
    const then = (time) => { const p = at(time); return p ? viewPrice(p, invert) : null; };
    items.push({
      ...entry, name, ...about(name), price: now,
      change_1d: change(now, then(asOf - DAY)), change_7d: change(now, then(asOf - 7 * DAY)),
      change_30d: change(now, then(asOf - 30 * DAY)),
    });
  }
  for (const name of Object.keys(RECIPES)) {
    let series;
    try {
      series = points(closesOf(name, '1h'));
    } catch {
      continue;
    }
    if (!series.length) continue;
    const closeAt = (time) => series.findLast((x) => x.t <= time)?.c ?? null;
    const now = series.at(-1).c;
    items.push({
      name, ...about(name), group: 'Indexes and spreads', synthetic: true, price: now,
      change_1d: change(now, closeAt(asOf - DAY)),
      change_7d: change(now, closeAt(asOf - 7 * DAY)),
      change_30d: change(now, closeAt(asOf - 30 * DAY)),
      parts: Object.keys(RECIPES[name]),
    });
  }
  state.list = { as_of: asOf || null, items };
  return state.list;
}

// One item's chart: candles (real) or closes (synthetic) of `interval`,
// the last `days` of them (counted back from the newest trade), or all, up
// to MAX_POINTS (the newest; `trimmed` says some were left off). null if
// there's no such item.
//   days: how far back from the newest trade; or span { start, end } (unix
//   seconds, end not included) for a window of the reader's choosing
export function itemChart(name, interval, days, span = null) {
  const { items, as_of: asOf } = listItems();
  const item = items.find((x) => x.name === name);
  if (!item) return null;
  const view = VIEWS.find((v) => v.name === name);
  const all = item.synthetic ? points(closesOf(name, interval))
    : view ? candlesOf(view.from, interval).map((d) => viewCandle(d, view.invert))
      : candlesOf(name, interval);
  const from = span ? span.start : days ? asOf - days * DAY : -Infinity;
  const to = span ? span.end : Infinity;
  const shown = all.filter((x) => x.t >= from && x.t < to);
  return {
    name, synthetic: item.synthetic, interval, as_of: asOf,
    trimmed: shown.length > MAX_POINTS, points: shown.slice(-MAX_POINTS),
  };
}

// Saves trades ([item, ts, price, volume] each); ones already saved are
// skipped. Returns how many were new. `trades` may be any iterable, like
// the upload's generator (1/1: each trade is checked as it's saved, with no
// second copy of the upload); if it throws, nothing from it is saved.
export function addTrades(trades) {
  const added = db.transaction(() => {
    let n = 0;
    for (const row of trades) n += insertTrade.run(...row).changes;
    return n;
  })();
  state = null;
  return added;
}
