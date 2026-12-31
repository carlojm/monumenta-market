// server/routes/stonkUpload.js
//
// StonkCo's uploads (1/1), mounted at /api: their trades, sent by their own
// Python script. For now they send everything they have each time; trades
// already saved are skipped, so sending the same ones again is harmless.
//
//   POST /stonks/trades
//   Authorization: Bearer <STONKCO_TOKEN>
//   Content-Type: application/json (gzip welcome: Content-Encoding: gzip)
//   { "P-gold": [[unix seconds, price, volume], ...], ... }
//
// The same shape as the history file they sent first (scripts/
// stonks-import.js). Anything after the third number in a trade (their
// materials volume) is ignored. There are no player names in it, and
// nothing else is kept.
//
// Answers { items, trades, added, already_saved }, or 400 with { error }
// naming the first bad trade, in which case nothing is saved.
//
// Off unless STONKCO_TOKEN is set (a Fly secret; never in git).

import crypto from 'node:crypto';
import express from 'express';
import { addTrades } from '../lib/stonks.js';
import * as limits from '../lib/rateLimits.js';

const router = express.Router();

const DAY = 86400;
const EARLIEST = Date.UTC(2020, 0, 1) / 1000; // StonkCo's logs start in 2025
// Their whole history was 7.3 MB (186k trades) at the end of 2026; this
// leaves room for years more, unzipped, while staying well inside the
// server's memory.
const MAX_BODY = '48mb';
// Item codes: "P-gold", "64x Steak", "R1R2 Currency". Any printable text.
const ITEM = /^[^\p{Cc}]{1,64}$/u;

// Constant-time compare (via hashes, so the lengths match too): how long a
// wrong token takes to refuse says nothing about the right one.
const digest = (text) => crypto.createHash('sha256').update(text).digest();
function allowed(req) {
  const token = process.env.STONKCO_TOKEN;
  if (!token) return false;
  const given = /^Bearer (.+)$/i.exec(req.get('authorization') ?? '')?.[1] ?? '';
  return crypto.timingSafeEqual(digest(given), digest(token));
}

const isNumber = (n) => typeof n === 'number' && Number.isFinite(n);

// The upload's trades as [item, ts, price, volume] rows, or { error }.
export function tradeRows(body, now = Date.now() / 1000) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Expected a JSON object: { item: [[unix seconds, price, volume], ...] }.' };
  }
  const rows = [];
  for (const [item, trades] of Object.entries(body)) {
    if (!ITEM.test(item)) return { error: `Item names are 1 to 64 printable characters: ${JSON.stringify(item.slice(0, 80))}.` };
    if (!Array.isArray(trades)) return { error: `${item}: expected a list of trades.` };
    for (let i = 0; i < trades.length; i += 1) {
      const [ts, price, volume] = Array.isArray(trades[i]) ? trades[i] : [];
      const where = `${item}[${i}]`;
      if (!isNumber(ts) || !isNumber(price) || !isNumber(volume)) {
        return { error: `${where}: expected [unix seconds, price, volume], got ${JSON.stringify(trades[i])?.slice(0, 80)}.` };
      }
      if (ts < EARLIEST || ts > now + DAY) return { error: `${where}: ${ts} isn't a time in unix seconds between 2020 and now.` };
      if (price <= 0 || volume <= 0) return { error: `${where}: price and volume should be above 0.` };
      rows.push([item, ts, price, volume]);
    }
  }
  return { rows, items: Object.keys(body).length };
}

router.post('/stonks/trades', limits.stonkUploads, (req, res, next) => {
  // Checked before the body is read, so a stranger can't make the server
  // unzip and parse megabytes.
  if (!allowed(req)) return res.status(401).json({ error: 'Missing or wrong token.' });
  return next();
}, express.json({ limit: MAX_BODY }), (req, res) => {
  const { rows, items, error } = tradeRows(req.body);
  if (error) return res.status(400).json({ error });
  const added = addTrades(rows);
  console.log(`StonkCo upload: ${items} items, ${rows.length} trades, ${added} new.`);
  return res.json({ items, trades: rows.length, added, already_saved: rows.length - added });
});

export default router;
