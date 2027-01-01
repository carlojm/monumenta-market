// A Stonks chart as a link preview image (1/1): /og/stonks/<item>.png with
// the page's own options (?range=90d&size=8h&style=line, or
// range=custom&from=…&to=…), drawn like the page's chart: a gold line (or
// candles: gold up, hollow copper down) over bought (gold, up) and sold
// (copper, down) volume, under the item, its price and its week.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { INTERVALS, itemChart, listItems } from '../lib/stonks.js';
import { SANS, WORDMARK, esc, inkLeft, textWidth, toPng } from './render.js';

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
// The page's color schemes (StonksPage.jsx, ?colors=green): up and bought,
// down and sold. The line stays gold in both.
const SCHEMES = {
  gold: { up: C.gold, down: C.copper },
  // The page's oklch(0.76 0.16 150) and oklch(0.66 0.19 25). Down candles
  // filled, not hollow, like the page.
  green: { up: '#58cd78', down: '#f05653', fillDown: true },
};

export function chartOptions(item, query) {
  const range = (query.range === 'custom' && customRange(query.from, query.to))
    || RANGES.find((r) => r.key === query.range) || RANGES.find((r) => r.key === DEFAULT_RANGE);
  const size = [query.size, range.size, ...SIZES].find((s) => SIZES.includes(s) && sizeFits(s, range.days, item)) ?? range.size;
  const rangeText = range.key === 'custom' ? `${dayText(range.span.start)} to ${dayText(range.span.end - DAY)}` : range.key;
  return {
    range: range.key, size, candles: query.style !== 'line', colors: Object.hasOwn(SCHEMES, query.colors ?? '') ? SCHEMES[query.colors] : SCHEMES.gold, days: range.days ?? null, span: range.span ?? null,
    text: `${rangeText}, ${size} candles`,
  };
}

// The options a page link keeps, for the image's address.
export const OPTION_KEYS = ['range', 'size', 'style', 'colors', 'from', 'to'];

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
// A sprite scaled so its whole square would be `size` wide, with its
// transparent edges cut off, so its visible pixels can be lined up exactly
// (each sprite has its own padding). { href, w, h }.
async function sprite(file, size) {
  if (!ICONS || !file || file.includes('/') || file.includes('\\')) return null;
  const full = path.join(ICONS, file);
  if (!fs.existsSync(full)) return null;
  const { width } = await sharp(full).metadata();
  const scale = size / width;
  const { data, info } = await sharp(full).trim({ background: '#00000000', threshold: 0 }).png().toBuffer({ resolveWithObject: true });
  const w = Math.round(info.width * scale);
  const h = Math.round(info.height * scale);
  const png = await sharp(data).resize(w, h, { kernel: 'nearest' }).png().toBuffer();
  return { href: `data:image/png;base64,${png.toString('base64')}`, w, h };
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
function chartSvg(points, seconds, candles, { up: upColor, down: downColor, fillDown }) {
  // Starts 56px under the header's price row; its dates end on the bottom
  // margin (H - PAD), like the name starts on the top one.
  const box = { x: PAD, w: W - PAD * 2 - 88, top: 224, price: 226, gap: 18, volume: 72 };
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
    out.push(`<text x="${W - PAD}" y="${y(v) + 9}" text-anchor="end" font-family="${SANS}" font-size="24" fill="${C.muted}">${esc(formatPrice(v))}</text>`);
  }
  if (candles) {
    const body = Math.max(1, step * 0.66);
    for (const p of points) {
      // No trades: the price carried across in gray, like the page.
      if (!p.n) {
        out.push(`<line x1="${x(p.t)}" x2="${x(p.t) + step}" y1="${y(p.c)}" y2="${y(p.c)}" stroke="${C.muted}" stroke-width="2"/>`);
        continue;
      }
      const mid = x(p.t) + step / 2;
      const up = p.c >= p.o;
      const color = up ? upColor : downColor;
      const top = y(Math.max(p.o, p.c));
      const height = Math.max(1.5, y(Math.min(p.o, p.c)) - top);
      out.push(`<line x1="${mid}" x2="${mid}" y1="${y(p.h)}" y2="${y(p.l)}" stroke="${color}" stroke-width="1.5"/>`);
      out.push(up
        ? `<rect x="${mid - body / 2}" y="${top}" width="${body}" height="${height}" fill="${color}"/>`
        : `<rect x="${mid - body / 2}" y="${top}" width="${body}" height="${height}" fill="${fillDown ? color : C.bg}" stroke="${color}" stroke-width="1.5"/>`);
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
      if (p.buy) out.push(`<rect x="${left}" y="${zero - p.buy * scale}" width="${width}" height="${p.buy * scale}" fill="${upColor}"/>`);
      if (p.sell) out.push(`<rect x="${left}" y="${zero}" width="${width}" height="${p.sell * scale}" fill="${downColor}"/>`);
    }
    out.push(`<line x1="${box.x}" x2="${box.x + box.w}" y1="${zero}" y2="${zero}" stroke="${C.line}" stroke-width="1.5"/>`);
  }

  // Dates: the first, the middle and the last.
  const dateY = box.top + box.price + box.gap + box.volume + 34;
  [[t0, 'start'], [(t0 + t1) / 2, 'middle'], [t1 - seconds, 'end']].forEach(([t, anchor]) => {
    const at = anchor === 'start' ? box.x : anchor === 'end' ? box.x + box.w : x(t);
    out.push(`<text x="${at}" y="${dateY}" text-anchor="${anchor}" font-family="${SANS}" font-size="24" fill="${C.muted}">${esc(dayText(t))}</text>`);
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

  // Sizes: the name above the price. The sprites are 16px: whole multiples
  // keep their pixels even (the coin, 2.5x, matches the digits instead).
  const NAME = 52, ICON = 80, PRICE = 48, UNIT = 40;
  // The wordmark's "l" as tall as the name's capitals, on the same baseline
  // (measured: 55px Gemunu Libre's l = 52px Open Runde's capitals).
  const LOGO = 55, LOGO_BASE = Math.round(PAD + NAME * 0.72);
  const label = itemLabel(item);
  const price = formatPrice(item.price);
  const [icon, unit, priceW, priceIn, wordW] = await Promise.all([
    sprite(item.icon, ICON), sprite(item.currency && `currency-${item.currency}.png`, UNIT),
    textWidth(price, PRICE, 600), inkLeft(price, PRICE, 600), textWidth('lofy', LOGO, 800, WORDMARK),
  ]);

  // Two rows on the left, each lined up by its ink: the name's capitals
  // start at the top margin (PAD), with the sprite centred on them; the
  // price shares one baseline with the changes and the chart options.
  // Long names shrink to stay clear of the wordmark.
  const CAP = 0.72; // Open Runde's capital height, per font size
  const nameX = PAD + (icon ? icon.w + 24 : 0);
  const room = W - PAD - wordW - 48 - nameX;
  const nameW = await textWidth(label, NAME, 600);
  const nameSize = nameW > room ? Math.floor((NAME * room) / nameW) : NAME;
  const nameBase = Math.round(PAD + nameSize * CAP);
  const capMid = PAD + (nameSize * CAP) / 2;
  // The price's digits 40px under the name's capitals: closer than the
  // chart below (56px), so name and price read as one group.
  const BASE = 168;

  // The coin centred on the price's digits.
  const unitX = PAD + priceW + 12;
  let changeX = unitX + (unit ? unit.w + 24 : 12);
  const changeTexts = [];
  const changes = [[item.change_7d, 'last week'], [item.change_30d, 'last month']]
    .map(([v, than]) => formatChange(v) && `${formatChange(v)} vs ${than}`).filter(Boolean);
  for (const text of changes) {
    changeTexts.push(`<text x="${changeX}" y="${BASE}" font-family="${SANS}" font-size="24" fill="${C.muted}">${esc(text)}</text>`);
    changeX += (await textWidth(text, 24)) + 24;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  ${icon ? `<image x="${PAD}" y="${Math.round(capMid - icon.h / 2)}" width="${icon.w}" height="${icon.h}" href="${icon.href}"/>` : ''}
  <text x="${nameX}" y="${nameBase}" font-family="${SANS}" font-weight="600" font-size="${nameSize}" fill="${C.text}">${esc(label)}</text>
  <text x="${W - PAD + 2}" y="${LOGO_BASE}" text-anchor="end" font-family="${WORDMARK}" font-weight="800" font-size="${LOGO}" fill="${C.text}">lofy</text>
  ${asOf ? `<text x="${W - PAD}" y="${BASE - 30}" text-anchor="end" font-family="${SANS}" font-size="24" fill="${C.muted}">Last updated ${esc(dayText(asOf))}</text>` : ''}
  <text x="${PAD - priceIn}" y="${BASE}" font-family="${SANS}" font-weight="600" font-size="${PRICE}" fill="${C.text}">${esc(price)}</text>
  ${unit ? `<image x="${unitX}" y="${Math.round(BASE - (PRICE * CAP) / 2 - unit.h / 2)}" width="${unit.w}" height="${unit.h}" href="${unit.href}"/>` : ''}
  ${changeTexts.join('')}
  <text x="${W - PAD}" y="${BASE}" text-anchor="end" font-family="${SANS}" font-size="24" fill="${C.muted}">${esc(options.text)}</text>
  ${traded ? chartSvg(points, INTERVALS[chart.interval].size, options.candles, options.colors)
    : `<text x="${W / 2}" y="400" text-anchor="middle" font-family="${SANS}" font-size="30" fill="${C.muted}">No trades in this range</text>`}
</svg>`;
  return toPng(svg);
}
