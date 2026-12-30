// server/routes/stonks.js
//
// The Stonks page's data (12/29), mounted at /api. Read-only for now;
// StonkCo's daily upload comes next.
//   GET /stonks                                   every item: price, change over a day, week and month
//   GET /stonks/:name?interval=1d&days=30         one item's chart (interval: 1h 4h 8h 1d 1w;
//                                                 days: how far back, or all of it)
//   GET /stonks/:name?interval=4h&start=…&end=…   the same between two times (unix seconds)

import express from 'express';
import { INTERVALS, itemChart, listItems } from '../lib/stonks.js';

const router = express.Router();

// The numbers change once a day, when StonkCo sends their trades, so
// browsers may keep them a few minutes.
const KEEP = 'public, max-age=300';

// Prices and volumes are worked out as floats (190.80331480121683); six
// significant digits is more than the page ever shows, and makes the
// biggest charts a fraction of the size. Whole numbers (times, counts)
// pass through.
const rounded = (key, value) => (typeof value === 'number' && !Number.isInteger(value) ? Number(value.toPrecision(6)) : value);
const sendRounded = (res, body) => res.set('Cache-Control', KEEP).type('json').send(JSON.stringify(body, rounded));

router.get('/stonks', (req, res) => {
  sendRounded(res, listItems());
});

router.get('/stonks/:name', (req, res) => {
  const interval = req.query.interval ?? '1d';
  if (!(interval in INTERVALS)) return res.status(400).json({ error: 'Unknown interval.' });
  const days = req.query.days === undefined ? null : Number(req.query.days);
  if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 3650)) {
    return res.status(400).json({ error: 'days must be a whole number from 1 to 3650.' });
  }
  // A window: both ends, whole seconds, start first, ten years at most.
  let span = null;
  if (req.query.start !== undefined || req.query.end !== undefined) {
    span = { start: Number(req.query.start), end: Number(req.query.end) };
    if (!(Number.isInteger(span.start) && Number.isInteger(span.end) && span.start < span.end
      && span.end - span.start <= 3650 * 86400)) {
      return res.status(400).json({ error: 'start and end must be whole seconds, start first, ten years apart at most.' });
    }
  }
  const chart = itemChart(req.params.name, interval, days, span);
  if (!chart) return res.status(404).json({ error: 'No such item.' });
  sendRounded(res, chart);
});

export default router;
