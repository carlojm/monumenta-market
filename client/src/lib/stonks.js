import { createResource } from './resource';

// The Stonks page's data (12/29): StonkCo's trades, worked out by the
// server (server/lib/stonks.js) into a list of items and one chart per item.

const json = (url) => fetch(url).then((res) => (res.ok ? res.json() : Promise.reject(new Error(`Could not load ${url}`))));

// Every item: its price, day and week change, and what it is (full name,
// group, shop tags).
export const stonksResource = createResource(() => json('/api/stonks'));

// One chart per item, range and candle size, kept once loaded: going back
// to one already seen shows it at once. A range is days back from the
// newest trade (null for all of it), or a custom one's start and end.
const charts = new Map();
export function chartResource(name, size, range) {
  const span = range.custom ? { start: range.start, end: range.end } : range.days ? { days: range.days } : {};
  const query = new URLSearchParams({ interval: size, ...span });
  const key = `${name}|${query}`;
  if (!charts.has(key)) {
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
export const CUSTOM = 'custom';

// Custom ranges are whole days in the reader's own time zone, kept in the
// address as dates (?from=2026-11-01&to=2026-12-01, both days included).
const pad = (n) => String(n).padStart(2, '0');
export function dateKey(seconds) {
  const d = new Date(seconds * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
// Midnight starting a date, `after` days on (1: the midnight ending it).
const midnight = (key, after = 0) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d + after).getTime() / 1000;
};
const isDate = (key) => /^\d{4}-\d{2}-\d{2}$/.test(key ?? '') && !Number.isNaN(midnight(key));

// A custom range from the address's dates, or null when they're missing or
// backwards. Its starting candle size suits its length, like the quick
// ranges': hours for a week or so, a day each past four months.
export function customRange(from, to) {
  if (!isDate(from) || !isDate(to) || from > to) return null;
  const start = midnight(from);
  const end = midnight(to, 1);
  const days = (end - start) / DAY;
  const size = days <= 10 ? '1h' : days <= 45 ? '4h' : days <= 120 ? '8h' : '1d';
  return { key: CUSTOM, custom: true, from, to, start, end, days, size };
}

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

// Each region's compressed currency, and its hyper form (worth 64).
export const HYPER = { cxp: 'hxp', ccs: 'hcs', ar: 'har' };
const PER_HYPER = 64;

// An amount in hyper and the compressed rest (483 hxp 34 cxp): { whole,
// rest, unit (the hyper currency) }, or null when it doesn't switch (no
// hyper form, or under 64). A rest under a hundredth counts as none.
export function hyperParts(value, currency) {
  if (!HYPER[currency] || value < PER_HYPER) return null;
  const whole = Math.floor(value / PER_HYPER);
  const rest = value - whole * PER_HYPER;
  return { whole, rest: rest >= 0.005 ? rest : 0, unit: HYPER[currency] };
}

// As words, for screen readers: "483 hxp 34 cxp", or "30,946 cxp".
export function amountText(value, currency, format, hyper) {
  const parts = hyper && hyperParts(value, currency);
  if (!parts) return currency ? `${format(value)} ${currency}` : format(value);
  return `${parts.whole.toLocaleString('en-US')} ${parts.unit}${parts.rest ? ` ${format(parts.rest)} ${currency}` : ''}`;
}

// What the page calls an item: its full name once known, else StonkCo's.
export const itemLabel = (item) => item.full ?? item.name;
