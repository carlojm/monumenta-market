import { createResource } from './resource';

// The Stonks page's data (12/29): StonkCo's trades, worked out by the
// server (server/lib/stonks.js) into a list of items and one chart per item.

const json = (url) => fetch(url).then((res) => (res.ok ? res.json() : Promise.reject(new Error(`Could not load ${url}`))));

// Every item: its price, day and week change, and what it is (full name,
// group, shop tags).
export const stonksResource = createResource(() => json('/api/stonks'));

// One chart per item, range and candle size, kept once loaded: going back
// to one already seen shows it at once.
const charts = new Map();
export function chartResource(name, size, days) {
  const key = `${name}|${size}|${days ?? 'all'}`;
  if (!charts.has(key)) {
    const query = new URLSearchParams({ interval: size, ...(days && { days }) });
    charts.set(key, createResource(() => json(`/api/stonks/${encodeURIComponent(name)}?${query}`)));
  }
  return charts.get(key);
}

const HOUR = 3600;
const DAY = 24 * HOUR;

// How far back the chart goes. `size`: the candle size it starts with.
export const RANGES = [
  { key: '7d', days: 7, size: '1h' },
  { key: '30d', days: 30, size: '4h' },
  { key: '90d', days: 90, size: '8h' },
  { key: '1y', days: 365, size: '1d' },
  { key: 'All', days: null, size: '1d' },
];
export const SIZES = [
  { key: '1h', seconds: HOUR },
  { key: '4h', seconds: 4 * HOUR },
  { key: '8h', seconds: 8 * HOUR },
  { key: '1d', seconds: DAY },
  { key: '1w', seconds: 7 * DAY },
];
export const DEFAULT_RANGE = '30d';

// The server sends at most 2,000 candles (MAX_POINTS), and a handful is too
// few to read as a chart, so a candle size only works for some ranges: a
// year of hours is too many, a week of weeks too few.
const MOST = 2000;
const FEWEST = 6;
export function sizeFits(size, range, item) {
  const days = range.days ?? (item ? (item.last_trade_at - item.first_trade_at) / DAY : 365);
  const count = (days * DAY) / SIZES.find((s) => s.key === size).seconds;
  return count <= MOST && count >= FEWEST;
}

// Prices run from a few hundredths to thousands: two decimals for small
// ones, fewer as they grow, so each shows about four digits.
export function formatPrice(n) {
  if (n == null) return '';
  const digits = n >= 1000 ? 0 : n >= 100 ? 1 : 2;
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// +3.2%, -0.4%, or nothing when there's no earlier price to compare to.
export function formatChange(fraction) {
  if (fraction == null) return null;
  const pct = fraction * 100;
  return `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%`;
}

export const formatCount = (n) => Math.round(n).toLocaleString('en-US');

// What the page calls an item: its full name once known, else StonkCo's.
export const itemLabel = (item) => item.full ?? item.name;
