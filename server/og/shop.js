// Link previews (1/1): a shop's postcard, for /plot/:id links. Drawn as SVG
// and turned into a 1200x630 PNG on request (render.js); nothing is stored.
//
// Left, the picture: the shop's first screenshot, or else the Xaero map
// around its plot with the plot circled in white pen and an arrow from a
// sticker with its coordinates. Either way it's redrawn in the lander art's
// dither palette and dissolves into the card on its right edge. Right, the
// address side: the shop's icon as the stamp, a postmark with its latest
// status and date (gray after 30 days), its name, owner, as much of its
// description as fits on ruled lines, and its tags (each by its first alias
// when that's shorter), with the wordmark.
//
// The circle, arrow and sticker corner are picked by a random number seeded
// with the plot's id: each shop gets its own, the same every time.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import db from '../db/init.js';
import { TEST_MODE } from '../lib/env.js';
import { TEST_UPLOADS } from '../lib/imageStore.js';
import { R2_PUBLIC_URL } from '../lib/r2.js';
import { isSupporterShop } from '../lib/supporters.js';
import { tagsForShop } from '../lib/tags.js';
import { SANS, WORDMARK, esc, textWidth, toPng, versionOf } from './render.js';

const W = 1200;
const H = 630;
const PAD = 56;
const C = {
  bg: '#14120f', raised: '#1c1915', text: '#ece6da', soft: '#c4bdb1', muted: '#8d877c', line: '#383335',
  dusk: '#5e5569', sky: '#c5819b', // the chip's border, and --sky at plum (the lander's hard shadows)
};
// The map squares' colors for the postmark (client/src/lib/plots.js: the
// score steps' green, middle and red).
const STATUS = { active: '#8be78f', locked: '#eaa82b', inactive: '#ed756e', quiet: C.muted };
const ACTIVITY = { active: 'Active', inactive: 'Inactive', wip: 'WIP', vacant: 'Vacant', unclear: 'Unclear' };
const STALE = 30 * 86400 * 1000;

// The lander art's palette, dark to light (sampled from its screenshots),
// and the 4x4 Bayer matrix the site's dither uses (client/src/lib/frame.js).
const ART = ['#0c2c44', '#544c64', '#8c6c7c', '#cc845c', '#fcd4a4', '#fcecd4'];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const CELL = 3;

// The picture: its width, and how much of its right edge dissolves (cells).
const PIC = 580;
const FADE = 24;
const AX = PIC + PAD; // the address side's left edge

// The Xaero map (client/src/lib/coordTransform.js): 224 x 256 blocks, 1 px
// each, its top left at x -768, z 944. In the built site it has a hashed
// name; while developing it's in the client's sources.
const ORIGIN = { x: -768, z: 944 };
const MAP_SIZE = { w: 224, h: 256 };
const BLOCK = 6; // px a block: 2 dither cells
const here = path.dirname(fileURLToPath(import.meta.url));
function mapFile() {
  const assets = path.join(here, '..', 'dist', 'assets');
  const built = fs.existsSync(assets) && fs.readdirSync(assets).find((f) => /^market_map-.*\.png$/.test(f));
  if (built) return path.join(assets, built);
  const source = path.join(here, '..', '..', 'client', 'src', 'assets', 'market_map.png');
  return fs.existsSync(source) ? source : null;
}

const dataUrl = (buf) => `data:image/png;base64,${buf.toString('base64')}`;
const utc = (at) => Date.parse(`${at.replace(' ', 'T')}Z`);
const dateText = (at) => new Date(utc(at)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

// --- What goes on the card ---

const plotRow = db.prepare('SELECT * FROM plots WHERE id = ?');
const shopRow = db.prepare('SELECT * FROM shops WHERE plot_id = ? AND closed_at IS NULL');
const firstImage = db.prepare(`
  SELECT url FROM images WHERE shop_id = ? AND kind = 'gallery' AND status = 'approved' ORDER BY sort_order, id LIMIT 1
`).pluck();
const iconUrl = db.prepare(`
  SELECT url FROM images WHERE shop_id = ? AND kind = 'icon' AND status = 'approved' ORDER BY id DESC LIMIT 1
`).pluck();
const lastActivity = db.prepare(
  'SELECT activity FROM reports WHERE shop_id = ? AND activity IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT 1',
).pluck();
const lastLock = db.prepare(
  'SELECT lock FROM reports WHERE shop_id = ? AND lock IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT 1',
).pluck();
const lastReportAt = db.prepare('SELECT MAX(created_at) FROM reports WHERE shop_id = ?').pluck();

// Everything the card shows for a plot's current shop, or null (no such
// plot, or no shop on it), with `version`: a short fingerprint of it all,
// for the image's address, so an edit makes a new one.
export function shopCard(plotId) {
  const plot = plotRow.get(plotId);
  const shop = plot && shopRow.get(plot.id);
  if (!shop) return null;
  const size = plot.is_guild ? 13 : 8;
  const activity = lastActivity.get(shop.id) ?? null;
  const lock = lastLock.get(shop.id) ?? null;
  const card = {
    plot: { id: plot.id, x: plot.x, z: plot.z, guild: !!plot.is_guild },
    supporter: isSupporterShop(shop, !!plot.is_guild), // sparkles by the stamp
    name: shop.shop_name || shop.guild_name || shop.owner,
    owner: shop.guild_name ? `[${shop.owner}] ${shop.guild_name}` : shop.owner,
    showOwner: !!(shop.shop_name || shop.guild_name),
    about: shop.description ?? '',
    coords: [plot.x + Math.floor(size / 2), plot.z + Math.floor(size / 2)],
    tags: tagsForShop(shop.id).map((t) => {
      const alias = t.aliases?.[0];
      return alias && alias.length < t.name.length ? alias : t.name;
    }),
    report: { activity, lock, at: lastReportAt.get(shop.id) ?? null },
    picture: firstImage.get(shop.id) ?? null,
    icon: iconUrl.get(shop.id) ?? null,
  };
  // Whether the postmark has gone gray: in the fingerprint too, so the
  // image's address changes the day it does.
  card.report.stale = !!card.report.at && Date.now() - utc(card.report.at) > STALE;
  card.version = versionOf(card);
  return card;
}

// One of the site's own images: from the test uploads folder in tests, or
// the image host (R2_PUBLIC_URL); nothing from anywhere else. Null if it
// can't be had in a few seconds: the card draws without it.
async function siteImage(url) {
  if (!url) return null;
  try {
    if (TEST_MODE && url.startsWith('/test-uploads/')) {
      const file = path.join(TEST_UPLOADS, path.basename(url));
      return fs.existsSync(file) ? fs.readFileSync(file) : null;
    }
    if (!R2_PUBLIC_URL || !url.startsWith(`${R2_PUBLIC_URL}/`)) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'lofy-preview' } });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

// --- The picture ---

// The shop's screenshot, filling w x h. { png, plot: null }
async function screenshot(buf, w, h) {
  try {
    return { png: await sharp(buf).resize(w, h, { fit: 'cover' }).png().toBuffer(), plot: null };
  } catch {
    return null; // not an image sharp can read
  }
}

// The map around the plot, w x h, whole blocks scaled up; the plot centred
// in the part left clear of the dissolve (`clear` px wide) where the map
// allows. { png, plot: { x, y, size } } in the picture's pixels.
async function mapAround(p, w, h, clear) {
  const file = mapFile();
  if (!file) return null;
  const size = p.guild ? 13 : 8;
  const off = p.guild ? -1 : 0; // guild squares sit a block up and left (coordTransform.js)
  const bw = Math.ceil(w / BLOCK);
  const bh = Math.ceil(h / BLOCK);
  const cx = p.x + off - ORIGIN.x + size / 2;
  const cz = p.z + off - ORIGIN.z + size / 2;
  const left = Math.round(Math.min(Math.max(cx - clear / BLOCK / 2, 0), MAP_SIZE.w - bw));
  const top = Math.round(Math.min(Math.max(cz - bh / 2, 0), MAP_SIZE.h - bh));
  const png = await sharp(file).extract({ left, top, width: bw, height: bh })
    .resize(bw * BLOCK, bh * BLOCK, { kernel: 'nearest' })
    .extract({ left: 0, top: 0, width: w, height: h }).png().toBuffer();
  return { png, plot: { x: (p.x + off - ORIGIN.x - left) * BLOCK, y: (p.z + off - ORIGIN.z - top) * BLOCK, size: size * BLOCK } };
}

// Ordered dither into the art palette (by brightness), in 3 px cells; the
// right `fade` cells dissolve into the card's background, like the site's
// frame lines.
async function dither(png, w, h, fade) {
  const cw = Math.ceil(w / CELL);
  const ch = Math.ceil(h / CELL);
  const { data } = await sharp(png).resize(cw, ch, { fit: 'fill' }).greyscale().normalise().raw().toBuffer({ resolveWithObject: true });
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const pal = ART.map(rgb);
  const end = rgb(C.bg);
  const out = Buffer.alloc(cw * ch * 3);
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const t = (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
      const v = (data[y * cw + x] / 255) * (pal.length - 1);
      const base = Math.floor(v);
      let c = pal[Math.min(pal.length - 1, base + (v - base > t ? 1 : 0))];
      const d = (x - (cw - fade)) / fade; // 0 where the dissolve starts, 1 at the edge
      if (d > 0 && t < d ** 1.5 * 1.05) c = end;
      out.set(c, (y * cw + x) * 3);
    }
  }
  return sharp(out, { raw: { width: cw, height: ch, channels: 3 } })
    .resize(cw * CELL, ch * CELL, { kernel: 'nearest' })
    .extract({ left: 0, top: 0, width: w, height: h }).png().toBuffer();
}

// --- The pen marks and the sticker ---

// A small seeded random (mulberry32) from a text.
function seeded(text) {
  let h = 1779033703;
  for (const ch of text) {
    h = Math.imul(h ^ ch.charCodeAt(0), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pts = (list) => list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
const pen = (list, width) => `<polyline points="${pts(list)}" fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

// Two circles: a little past a full turn, drifting out at the end; or
// round twice, each pass a little off the last.
const CIRCLES = [
  (cx, cy, r, rand) => {
    const start = rand() * 6;
    const list = [];
    for (let i = 0; i <= 78; i += 1) {
      const a = start + (i / 70) * Math.PI * 2;
      const k = 1 + 0.05 * Math.sin(a * 2 + start) + (i > 66 ? ((i - 66) / 12) * 0.14 : 0);
      list.push([cx + Math.cos(a) * r * 1.15 * k, cy + Math.sin(a) * r * k]);
    }
    return pen(list, 7);
  },
  (cx, cy, r, rand) => {
    const start = rand() * 6;
    const list = [];
    for (let i = 0; i <= 130; i += 1) {
      const a = start + (i / 70) * Math.PI * 2;
      const k = 1 + 0.04 * Math.sin(a * 3) + (i / 130) * 0.1;
      list.push([cx + Math.cos(a) * r * 1.1 * k + (i / 130) * 6, cy + Math.sin(a) * r * k - (i / 130) * 4]);
    }
    return pen(list, 5);
  },
];

// Bows: how far it bends (either way), its head and its stroke.
const BOWS = [{ bend: 0.12, head: 26, width: 6 }, { bend: 0.22, head: 30, width: 7 }, { bend: 0.32, head: 34, width: 7 }];
function bow(ax, ay, ex, ey, rand, b) {
  const bend = (rand() < 0.5 ? 1 : -1) * b.bend;
  const mx = (ax + ex) / 2 - (ey - ay) * bend;
  const my = (ay + ey) / 2 + (ex - ax) * bend;
  const ang = Math.atan2(ey - my, ex - mx);
  const side = (da) => [ex - Math.cos(ang + da) * b.head, ey - Math.sin(ang + da) * b.head];
  return `<path d="M ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="#fff" stroke-width="${b.width}" stroke-linecap="round"/>`
    + pen([side(0.5), [ex, ey], side(-0.5)], b.width);
}

// The coordinates sticker: the lander's "try:" chip (the card's dark, a
// dusk border, a hard plum offset shadow), x and z muted.
const COORD_SIZE = 26;
const coordText = ([x, z]) => `x ${x}   z ${z}`;
async function stickerSize(coords) {
  return { w: 18 + (await textWidth(coordText(coords), COORD_SIZE, 600)) + 18, h: 46 };
}
async function sticker(coords, x, y, angle) {
  const { w, h } = await stickerSize(coords);
  return `<g transform="rotate(${angle.toFixed(1)} ${x + w / 2} ${y + h / 2})">
    <rect x="${x + 5}" y="${y + 5}" width="${w}" height="${h}" rx="8" fill="${C.sky}"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${C.bg}" stroke="${C.dusk}" stroke-width="2"/>
    <text x="${x + 18}" y="${y + 32}" font-family="${SANS}" font-weight="600" font-size="${COORD_SIZE}" fill="${C.text}" xml:space="preserve"><tspan fill="${C.muted}" font-weight="400">x</tspan> ${coords[0]}   <tspan fill="${C.muted}" font-weight="400">z</tspan> ${coords[1]}</text>
  </g>`;
}

// The sticker in one corner (top right or bottom left, the other if the
// plot is there), and on a map the circle round the plot and an arrow from
// the sticker to it, all with a soft shadow so they show on light spots.
async function marks(card, plot) {
  const rand = seeded(card.plot.id);
  const { w: sw, h: sh } = await stickerSize(card.coords);
  const corners = { tr: { x: PIC - FADE * CELL - sw - 40, y: 40 }, bl: { x: 40, y: H - sh - 40 } };
  let corner = rand() < 0.5 ? 'tr' : 'bl';
  const angle = (rand() * 2 - 1) * 6;
  const circle = CIRCLES[Math.floor(rand() * CIRCLES.length)];
  const arrow = BOWS[Math.floor(rand() * BOWS.length)];
  if (!plot) return sticker(card.coords, corners[corner].x, corners[corner].y, angle);
  const cx = plot.x + plot.size / 2;
  const cy = plot.y + plot.size / 2;
  const r = plot.size * 0.7 + 14;
  const near = (c) => Math.hypot(cx - (c.x + sw / 2), cy - (c.y + sh / 2)) < 170;
  if (near(corners[corner])) corner = corner === 'tr' ? 'bl' : 'tr';
  const st = corners[corner];
  // From the sticker's edge facing the circle, to just outside the circle.
  const sx = st.x + sw / 2;
  const sy = st.y + sh / 2;
  const ang = Math.atan2(cy - sy, cx - sx);
  const art = circle(cx, cy, r, rand) + bow(
    sx + Math.cos(ang) * (sw / 2 + 8) * 0.8, sy + Math.sin(ang) * (sh / 2 + 14),
    cx - Math.cos(ang) * (r * 1.25 + 10), cy - Math.sin(ang) * (r + 12), rand, arrow,
  );
  const shadow = art.replaceAll('stroke="#fff"', 'stroke="#000"');
  return `<g transform="translate(3 4)" opacity="0.35">${shadow}</g>${art}${await sticker(card.coords, st.x, st.y, angle)}`;
}

// --- The address side ---

// Words into at most `max` lines `width` wide; the last cut with "…".
async function wrap(text, size, width, max) {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if ((await textWidth(next, size)) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    if (lines.length === max) {
      let last = lines.pop();
      while (last && (await textWidth(`${last}…`, size)) > width) last = last.replace(/\s*\S+$/, '');
      lines.push(`${last}…`);
      return lines;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, max);
}

// Tag chips in up to two rows (the last leaving room for the wordmark and
// "+N"); one that doesn't fit is skipped, so a shorter one after may.
const TAG = { size: 18, h: 34, gap: 8 };
async function chips(tags, x, y, width, lastWidth) {
  const out = [];
  let row = 0;
  let cx = x;
  let left = 0;
  const room = () => (row === 1 ? lastWidth - 44 : width) - (cx - x);
  for (const text of tags) {
    const w = (await textWidth(text, TAG.size)) + 24;
    if (w > room() && row === 0 && cx > x) {
      row = 1;
      cx = x;
    }
    if (w > room()) {
      left += 1;
      continue;
    }
    const ty = y + row * (TAG.h + TAG.gap);
    out.push(`<rect x="${cx}" y="${ty}" width="${w}" height="${TAG.h}" rx="7" fill="none" stroke="${C.line}" stroke-width="2"/>`);
    out.push(`<text x="${cx + 12}" y="${ty + TAG.h / 2 + TAG.size * 0.36}" font-family="${SANS}" font-size="${TAG.size}" fill="${C.text}">${esc(text)}</text>`);
    cx += w + TAG.gap;
  }
  if (left) out.push(`<text x="${cx}" y="${y + row * (TAG.h + TAG.gap) + TAG.h / 2 + TAG.size * 0.36}" font-family="${SANS}" font-size="${TAG.size}" fill="${C.muted}">+${left}</text>`);
  return { svg: out.join(''), height: (row + 1) * TAG.h + row * TAG.gap };
}

// A supporter's sparkles (client/src/components/Sparkles.jsx, drawn still):
// pixel stars in the sky fade's colors around the stamp's top and right,
// where the postmark isn't. 3px pixels, so they stay crisp when chat apps
// shrink the image.
const SPARK_COLORS = ['#eeba70', '#ffad88', '#fda6c8']; // oklch(0.82 0.11) at 75, 45, 355
function starRects(reach, x0, y0, color, px = 3) {
  const c = reach + 1;
  const n = c * 2 + 1;
  const out = [];
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    const dx = Math.abs(i - c), dy = Math.abs(j - c);
    let fill = null, opacity = 1;
    if (dx === 0 || dy === 0) {
      const d = dx + dy;
      fill = d === 0 ? C.text : d === 1 ? '#f6dcc4' : d <= reach - 1 ? color : d === reach + 1 ? color : null;
    } else if (dx === 1 && dy === 1) fill = color;
    else if (Math.hypot(dx, dy) <= reach * 0.62 && (i + j) % 2 === 0) { fill = color; opacity = 0.5; }
    if (fill) out.push(`<rect x="${x0 + (i - c) * px}" y="${y0 + (j - c) * px}" width="${px}" height="${px}" fill="${fill}"${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`);
  }
  return out.join('');
}
function sparkles(seed, x, y, size) {
  const rand = seeded(`${seed}-sparkles`);
  const spots = [
    [x + size * (0.15 + rand() * 0.3), y - 14 - rand() * 10, 6],
    [x + size + 16 + rand() * 6, y + size * (0.2 + rand() * 0.25), 4],
    [x + size * (0.7 + rand() * 0.2), y - 6 - rand() * 8, 3],
    [x + size + 10, y + size * (0.7 + rand() * 0.2), 3],
  ];
  return `<g shape-rendering="crispEdges">${spots.map(([sx, sy, reach], i) => starRects(reach, Math.round(sx), Math.round(sy), SPARK_COLORS[i % 3])).join('')}</g>`;
}

async function addressSide(card, iconPng) {
  const out = [];
  // The stamp: the icon, or the wordmark without one.
  const stampX = W - PAD - 132;
  out.push(`<rect x="${stampX}" y="${PAD}" width="132" height="132" fill="${C.raised}" stroke="${C.muted}" stroke-width="3" stroke-dasharray="2 6" rx="4"/>`);
  if (iconPng) out.push(`<image x="${stampX + 10}" y="${PAD + 10}" width="112" height="112" href="${dataUrl(iconPng)}"/>`);
  else out.push(`<text x="${stampX + 66}" y="${PAD + 80}" text-anchor="middle" font-family="${WORDMARK}" font-weight="800" font-size="44" fill="${C.muted}">lofy</text>`);

  if (card.supporter) out.push(sparkles(card.plot.id, stampX, PAD, 132));

  // The postmark: the latest status and when, over the stamp's corner, 24px
  // above the name's capitals; gray once it's over 30 days old.
  const nameBase = 262;
  const { activity, lock, at } = card.report;
  if (at && activity) {
    const category = activity === 'inactive' ? 'inactive' : activity === 'active' ? (lock === 'locked' ? 'locked' : 'active') : 'quiet';
    const color = card.report.stale ? C.muted : STATUS[category];
    const mx = stampX - 40;
    const my = nameBase - 32 - 24 - 62;
    out.push(`<circle cx="${mx}" cy="${my}" r="62" fill="none" stroke="${color}" stroke-width="3" opacity="0.9"/>`);
    out.push(`<circle cx="${mx}" cy="${my}" r="54" fill="none" stroke="${color}" stroke-width="1.5" opacity="0.6"/>`);
    out.push(`<text x="${mx}" y="${my - 4}" text-anchor="middle" font-family="${SANS}" font-weight="600" font-size="18" fill="${color}">${esc(ACTIVITY[activity] ?? activity)}</text>`);
    out.push(`<text x="${mx}" y="${my + 20}" text-anchor="middle" font-family="${SANS}" font-size="18" fill="${color}">${esc(dateText(at))}</text>`);
    // The cancellation waves, ending on the right margin.
    const wx = mx + 62;
    const seg = (W - PAD - wx) / 3;
    for (const dy of [-16, 0, 16]) out.push(`<path d="M ${wx} ${my + dy} q ${seg / 2} -8 ${seg} 0 t ${seg} 0 t ${seg} 0" fill="none" stroke="${color}" stroke-width="2" opacity="0.5"/>`);
  }

  // Name, owner and description, each on a rule 14px under it, 36px apart.
  const width = W - PAD - AX;
  const rule = (y) => `<line x1="${AX}" x2="${W - PAD}" y1="${y + 14}" y2="${y + 14}" stroke="${C.line}" stroke-width="2"/>`;
  const nameSize = Math.min(44, Math.floor((44 * width) / (await textWidth(card.name, 44, 600))));
  out.push(`<text x="${AX}" y="${nameBase}" font-family="${SANS}" font-weight="600" font-size="${nameSize}" fill="${C.text}">${esc(card.name)}</text>`, rule(nameBase));
  let y = nameBase + 52;
  if (card.showOwner) {
    out.push(`<text x="${AX}" y="${y}" font-family="${SANS}" font-size="20" fill="${C.muted}">${esc(card.owner)}</text>`, rule(y));
    y += 36;
  }
  // The tags are pinned to the bottom margin with the wordmark; the
  // description gets the lines above them.
  const probe = await chips(card.tags, AX, 0, width, width - 120);
  const tagsTop = card.tags.length ? H - PAD - probe.height : H - PAD;
  const lines = Math.max(0, Math.floor((tagsTop - 24 - y + 20) / 36));
  if (card.about && lines) {
    for (const text of await wrap(card.about, 20, width, lines)) {
      out.push(`<text x="${AX}" y="${y}" font-family="${SANS}" font-size="20" fill="${C.soft}">${esc(text)}</text>`, rule(y));
      y += 36;
    }
  }
  if (card.tags.length) out.push((await chips(card.tags, AX, tagsTop, width, width - 120)).svg);
  out.push(`<text x="${W - PAD}" y="${H - PAD}" text-anchor="end" font-family="${WORDMARK}" font-weight="800" font-size="36" fill="${C.text}">lofy</text>`);
  return out.join('\n');
}

// --- The postcard ---

// The PNG for a plot's shop, or null (no such plot, or no shop on it).
export async function shopImage(plotId) {
  const card = shopCard(plotId);
  if (!card) return null;
  const [pictureBuf, iconBuf] = await Promise.all([siteImage(card.picture), siteImage(card.icon)]);
  const clear = PIC - FADE * CELL;
  const picture = (pictureBuf && await screenshot(pictureBuf, PIC, H)) ?? await mapAround(card.plot, PIC, H, clear);
  let iconPng = null;
  if (iconBuf) iconPng = await sharp(iconBuf).resize(112, 112, { kernel: 'nearest' }).png().toBuffer().catch(() => null);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  ${picture ? `<image x="0" y="0" width="${PIC}" height="${H}" href="${dataUrl(await dither(picture.png, PIC, H, FADE))}"/>` : ''}
  ${await marks(card, picture?.plot ?? null)}
  ${await addressSide(card, iconPng)}
</svg>`;
  return toPng(svg);
}
