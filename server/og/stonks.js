// A Stonks chart as a link preview image (1/1): /og/stonks/<item>.png with
// the page's own options (?range=90d&size=8h&style=candles, or
// range=custom&from=…&to=…), drawn like the page's chart: a gold line (or
// candles: gold up, hollow copper down) over bought (gold, up) and sold
// (copper, down) volume, under the item, its price and its week.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { INTERVALS, itemChart, listItems } from '../lib/stonks.js';
import { SANS, WORDMARK, esc, textWidth, toPng } from './render.js';

const W = 1200;
const H = 630;
const PAD = 56;
const DAY = 86400;
// The site's colours (client/src/index.css), as plain hex: the renderer
// doesn't know oklch() or color-mix().
const C = { bg: '#14120f', text: '#ece6da', muted: '#8d877c', line: '#383335', gold: '#fab72a', copper: '#c17f5b' };

// The page's ranges and candle sizes (client/src/lib/stonks.js).
const RANGES = [
  { key: '7d', days: 7, size: '1h' },
  { key: '30d', days: 30, size: '4h' },
  { key: '90d', days: 90, size: '8h' },
  { key: '1y', days: 365, size: '1d' },
  { key: 'All', days: null, size: '1d' },
];
const SIZES = ['1h', '4h', '8h', '1d', '1w'];
const DEFAULT_RANGE = '30d';

// A custom range's dates, as UTC days (the page uses the reader's own time
// zone, which a link preview doesn't know: a few hours off at most).
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
function customRange(from, to) {
  if (!isDate(from) || !isDate(to) || from > to) return null;
  const start = Date.parse(`${from}T00:00:00Z`) / 1000;
  const end = Date.parse(`${to}T00:00:00Z`) / 1000 + DAY;
  const days = (end - start) / DAY;
  const size = days <= 10 ? '1h' : days <= 45 ? '4h' : days <= 120 ? '8h' : '1d';
  return { key: 'custom', from, to, span: { start, end }, days, size };
}

// Between 6 and 2,000 candles, like the page (sizeFits).
function sizeFits(size, days, item) {
  const span = days ?? (item.last_trade_at - item.first_trade_at) / DAY;
  const count = (span * DAY) / INTERVALS[size].size;
  return count <= 2000 && count >= 6;
}

// What a link asks for: { range, size, candles, days, span, text }, from
// its query (anything unknown falls back like the page does).
export function chartOptions(item, query) {
  const range = (query.range === 'custom' && customRange(query.from, query.to))
    || RANGES.find((r) => r.key === query.range) || RANGES.find((r) => r.key === DEFAULT_RANGE);
  const size = [query.size, range.size, ...SIZES].find((s) => SIZES.includes(s) && sizeFits(s, range.days, item)) ?? range.size;
  const rangeText = range.key === 'custom' ? `${dayText(range.span.start)} to ${dayText(range.span.end - DAY)}` : range.key;
  return {
    range: range.key, size, candles: query.style === 'candles', days: range.days ?? null, span: range.span ?? null,
    text: `${rangeText}, ${size} candles`,
  };
}

// The options a page link keeps, for the image's address.
export const OPTION_KEYS = ['range', 'size', 'style', 'from', 'to'];

const dayText = (t) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

// The page's number formats (client/src/lib/stonks.js).
export function formatPrice(n) {
  const digits = n >= 1000 ? 0 : n >= 100 ? 1 : 2;
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export function formatChange(fraction) {
  if (fraction == null) return null;
  const pct = fraction * 100;
  return `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%`;
}
export const itemLabel = (item) => item.full ?? item.name;

// The sprites: the built site's copy in production, the client's while
// developing.
const here = path.dirname(fileURLToPath(import.meta.url));
const ICONS = [path.join(here, '..', 'dist', 'stonk-icons'), path.join(here, '..', '..', 'client', 'public', 'stonk-icons')]
  .find((dir) => fs.existsSync(dir));
// A sprite scaled up with sharp pixels, as a data: address for the SVG.
async function sprite(file, size) {
  if (!ICONS || !file || file.includes('/') || file.includes('\\')) return null;
  const full = path.join(ICONS, file);
  if (!fs.existsSync(full)) return null;
  const png = await sharp(full).resize(size, size, { kernel: 'nearest' }).png().toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

// About five round numbers covering lo..hi, for the price grid.
function ticks(lo, hi, count = 4) {
  const raw = (hi - lo) / count || Math.abs(hi) / count || 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

// The chart's SVG: price (line or candles) with its grid and labels, the
// volume under it, and dates along the bottom.
function chartSvg(points, seconds, candles) {
  const box = { x: PAD, w: W - PAD * 2 - 88, top: 236, price: 232, gap: 18, volume: 72 };
  const t0 = points[0].t;
  const t1 = points.at(-1).t + seconds;
  const x = (t) => box.x + ((t - t0) / (t1 - t0)) * box.w;
  const step = box.w / points.length;
  const lows = points.map((p) => (candles ? p.l : p.c));
  const highs = points.map((p) => (candles ? p.h : p.c));
  let lo = Math.min(...lows);
  let hi = Math.max(...highs);
  if (hi === lo) { lo -= Math.abs(lo) * 0.05 || 1; hi += Math.abs(hi) * 0.05 || 1; }
  const grid = ticks(lo, hi);
  lo = Math.min(lo, grid[0]);
  hi = Math.max(hi, grid.at(-1));
  const y = (v) => box.top + box.price - ((v - lo) / (hi - lo)) * box.price;
  const out = [];
  for (const v of grid) {
    out.push(`<line x1="${box.x}" x2="${box.x + box.w}" y1="${y(v)}" y2="${y(v)}" stroke="${C.line}" stroke-width="1.5"/>`);
    out.push(`<text x="${W - PAD}" y="${y(v) + 8}" text-anchor="end" font-family="${SANS}" font-size="22" fill="${C.muted}">${esc(formatPrice(v))}</text>`);
  }
  if (candles) {
    const body = Math.max(1, step * 0.66);
    for (const p of points) {
      const mid = x(p.t) + step / 2;
      const up = p.c >= p.o;
      const color = up ? C.gold : C.copper;
      const top = y(Math.max(p.o, p.c));
      const height = Math.max(1.5, y(Math.min(p.o, p.c)) - top);
      out.push(`<line x1="${mid}" x2="${mid}" y1="${y(p.h)}" y2="${y(p.l)}" stroke="${color}" stroke-width="1.5"/>`);
      out.push(up
        ? `<rect x="${mid - body / 2}" y="${top}" width="${body}" height="${height}" fill="${color}"/>`
        : `<rect x="${mid - body / 2}" y="${top}" width="${body}" height="${height}" fill="${C.bg}" stroke="${color}" stroke-width="1.5"/>`);
    }
  } else {
    const line = points.map((p) => `${(x(p.t) + step / 2).toFixed(1)},${y(p.c).toFixed(1)}`).join(' ');
    out.push(`<polyline points="${line}" fill="none" stroke="${C.gold}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>`);
  }

  // Volume: bought up from the zero line, sold down from it.
  if (points.some((p) => p.buy != null)) {
    const vTop = box.top + box.price + box.gap;
    const most = Math.max(...points.map((p) => p.buy), 0);
    const least = Math.max(...points.map((p) => p.sell), 0);
    const scale = box.volume / (most + least || 1);
    const zero = vTop + most * scale;
    const inset = step > 4 ? 1 : 0;
    for (const p of points) {
      const left = x(p.t) + inset;
      const width = Math.max(0.5, step - inset * 2);
      if (p.buy) out.push(`<rect x="${left}" y="${zero - p.buy * scale}" width="${width}" height="${p.buy * scale}" fill="${C.gold}"/>`);
      if (p.sell) out.push(`<rect x="${left}" y="${zero}" width="${width}" height="${p.sell * scale}" fill="${C.copper}"/>`);
    }
    out.push(`<line x1="${box.x}" x2="${box.x + box.w}" y1="${zero}" y2="${zero}" stroke="${C.line}" stroke-width="1.5"/>`);
  }

  // Dates: the first, the middle and the last.
  const dateY = box.top + box.price + box.gap + box.volume + 34;
  [[t0, 'start'], [(t0 + t1) / 2, 'middle'], [t1 - seconds, 'end']].forEach(([t, anchor]) => {
    const at = anchor === 'start' ? box.x : anchor === 'end' ? box.x + box.w : x(t);
    out.push(`<text x="${at}" y="${dateY}" text-anchor="${anchor}" font-family="${SANS}" font-size="22" fill="${C.muted}">${esc(dayText(t))}</text>`);
  });
  return out.join('');
}

// The PNG for an item and a link's query, or null for an unknown item.
export async function stonkImage(name, query) {
  const { items, as_of: asOf } = listItems();
  const item = items.find((x) => x.name === name && !x.synthetic);
  if (!item) return null;
  const options = chartOptions(item, query);
  const chart = itemChart(name, options.size, options.days, options.span);
  const points = chart?.points ?? [];
  const traded = points.some((p) => p.n > 0);

  const label = itemLabel(item);
  const price = formatPrice(item.price);
  const [icon, unit, priceW] = await Promise.all([sprite(item.icon, 64), sprite(item.currency && `currency-${item.currency}.png`, 36), textWidth(price, 64, 600)]);
  const changes = [[item.change_7d, 'last week'], [item.change_30d, 'last month']]
    .map(([v, than]) => formatChange(v) && `${formatChange(v)} vs ${than}`).filter(Boolean);
  const unitX = PAD + priceW + 12;
  let changeX = unitX + (unit ? 36 + 24 : 12);
  const changeTexts = [];
  for (const text of changes) {
    changeTexts.push(`<text x="${changeX}" y="178" font-family="${SANS}" font-size="26" fill="${C.muted}">${esc(text)}</text>`);
    changeX += (await textWidth(text, 26)) + 24;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  ${icon ? `<image x="${PAD}" y="44" width="64" height="64" href="${icon}"/>` : ''}
  <text x="${PAD + (icon ? 84 : 0)}" y="90" font-family="${SANS}" font-weight="600" font-size="42" fill="${C.text}">${esc(label)}</text>
  <text x="${W - PAD}" y="92" text-anchor="end" font-family="${WORDMARK}" font-weight="800" font-size="52" fill="${C.text}">lofy</text>
  ${asOf ? `<text x="${W - PAD}" y="136" text-anchor="end" font-family="${SANS}" font-size="24" fill="${C.muted}">Last updated ${esc(dayText(asOf))}</text>` : ''}
  <text x="${PAD}" y="182" font-family="${SANS}" font-weight="600" font-size="64" fill="${C.text}">${esc(price)}</text>
  ${unit ? `<image x="${unitX}" y="146" width="36" height="36" href="${unit}"/>` : ''}
  ${changeTexts.join('')}
  <text x="${W - PAD}" y="178" text-anchor="end" font-family="${SANS}" font-size="24" fill="${C.muted}">${esc(options.text)}</text>
  ${traded ? chartSvg(points, INTERVALS[chart.interval].size, options.candles)
    : `<text x="${W / 2}" y="400" text-anchor="middle" font-family="${SANS}" font-size="30" fill="${C.muted}">No trades in this range</text>`}
</svg>`;
  return toPng(svg);
}
