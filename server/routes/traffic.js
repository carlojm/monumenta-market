// server/routes/traffic.js
//
// The Traffic tab's data (12/31, lib/traffic.js), mounted at /api.
//   GET /traffic?range=30d&tz=America/New_York          every place's time and visits (range: 24h 7d 30d 90d all)
//   GET /traffic/:place?range=7d&tz=America/New_York    one place's bars (range: as above; hourly
//                                                       for 24h and 7d, daily otherwise). place: a plot
//                                                       id, _shops (inside any plot) or _island
//   GET /traffic/:place/week?tz=America/New_York         when it's usually busy: the average hour
//                                                       per weekday, over the last four weeks
// tz: the reader's time zone, for their hours and days (UTC if left out).

import express from 'express';
import db from '../db/init.js';
import { TEST_MODE } from '../lib/env.js';
import { RANGES, trafficChart, trafficList, trafficWeek, validZone } from '../lib/traffic.js';

const router = express.Router();

// New samples come every 30 seconds; a minute old is fine.
const KEEP = 'public, max-age=60';
const plotExists = db.prepare('SELECT 1 FROM plots WHERE id = ?');
// Tests fix "now" (at, unix seconds), so hours and days come out the same.
const nowOf = (req) => (TEST_MODE && req.query.at ? Number(req.query.at) : undefined);

// The time zone, or null (and a 400 sent) when it isn't one.
function zoneOf(req, res) {
  const tz = req.query.tz ?? 'UTC';
  if (validZone(tz)) return tz;
  res.status(400).json({ error: 'Unknown time zone.' });
  return null;
}

router.get('/traffic', (req, res) => {
  const range = req.query.range ?? '30d';
  if (!RANGES.includes(range)) return res.status(400).json({ error: 'range must be 24h, 7d, 30d, 90d or all.' });
  const tz = zoneOf(req, res);
  if (!tz) return;
  res.set('Cache-Control', KEEP).json(trafficList(range, tz, nowOf(req)));
});

// A plot id, _shops or _island; false (and a 404 sent) otherwise.
function placeOf(req, res) {
  const { place } = req.params;
  if (place === '_shops' || place === '_island' || plotExists.get(place)) return place;
  res.status(404).json({ error: 'No such plot.' });
  return false;
}

router.get('/traffic/:place', (req, res) => {
  const place = placeOf(req, res);
  if (!place) return;
  const range = req.query.range ?? '30d';
  if (!RANGES.includes(range)) return res.status(400).json({ error: 'range must be 24h, 7d, 30d, 90d or all.' });
  const tz = zoneOf(req, res);
  if (!tz) return;
  res.set('Cache-Control', KEEP).json(trafficChart(place, range, tz, nowOf(req)));
});

router.get('/traffic/:place/week', (req, res) => {
  const place = placeOf(req, res);
  if (!place) return;
  const tz = zoneOf(req, res);
  if (!tz) return;
  // Changes once an hour.
  res.set('Cache-Control', 'public, max-age=300').json(trafficWeek(place, tz, nowOf(req)));
});

export default router;
