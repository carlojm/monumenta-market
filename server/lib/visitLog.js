// server/lib/visitLog.js
//
// Visit history (12/31): each visit to a plot, and to the island as a
// whole, kept indefinitely (the visits table, db/init.js), for the market's
// visit stats, which only ever show totals.
//
// Anonymous: each visit has a random visitor ID, never a name or UUID. The
// ID lets the stats tell people apart (unique visitors to a shop in a day,
// shops visited by the same people) but not follow anyone over time: which
// name has which ID is kept in memory only, and a player gets a new ID after
// a break of ID_GAP (8 hours) or once theirs is ID_MAX (24 hours) old, so
// IDs follow play sessions rather than the clock. A restart forgets every
// ID, so someone seen before and after it counts twice that day.
//
// Fed by the foot-traffic sampler (lib/plotVisits.js), every 30 seconds:
// each player on the island is at '_island', and maybe in a plot. A sample
// extends the visitor's latest visit there if it ended less than GAP ago,
// and otherwise starts a new one. Rows are updated as visits go on, so a
// restart loses nothing already seen.

import crypto from 'node:crypto';
import db from '../db/init.js';
import { TEST_MODE } from './env.js';

const SAMPLE_SECONDS = 30;
const GAP = 120; // seconds: back within this, it's the same visit
const testSetting = (key, normal) => (TEST_MODE && Number(process.env[key])) || normal;
const ID_GAP = testSetting('VISITS_ID_GAP', 8 * 3600); // seconds away before a new ID
const ID_MAX = testSetting('VISITS_ID_MAX', 24 * 3600); // seconds an ID lasts at most

const lastVisit = db.prepare('SELECT id, end FROM visits WHERE visitor = ? AND place = ? ORDER BY start DESC LIMIT 1');
const extendVisit = db.prepare('UPDATE visits SET end = @end, seconds = seconds + @seconds WHERE id = @id');
const addVisit = db.prepare(`INSERT INTO visits (visitor, place, start, end, seconds, own)
  VALUES (@visitor, @place, @start, @end, @seconds, @own)`);

const idTaken = db.prepare('SELECT 1 FROM visits WHERE visitor = ? LIMIT 1');

// Lower-case name -> { id, first, last } (unix seconds). Memory only.
const ids = new Map();

// A random visitor ID: a whole number up to 2^48, so it reveals nothing
// (not even who came first), and fits in a JavaScript number. Never one
// already in the history or handed out now (a repeat is very unlikely, but
// would join two people).
function newId() {
  const current = new Set([...ids.values()].map((e) => e.id));
  let id;
  do id = crypto.randomInt(1, 2 ** 48); while (current.has(id) || idTaken.get(id));
  return id;
}

// The visitor ID for a name at time t: theirs, or a new one after a long
// break or once theirs is a day old.
function idFor(name, t) {
  const key = name.toLowerCase();
  let entry = ids.get(key);
  if (!entry || t - entry.last > ID_GAP || t - entry.first >= ID_MAX) {
    entry = { id: newId(), first: t };
    ids.set(key, entry);
  }
  entry.last = t;
  return entry.id;
}

// Forgets names not seen for ID_GAP: they'd get a new ID anyway.
function forget(t) {
  for (const [key, entry] of ids) if (t - entry.last > ID_GAP) ids.delete(key);
}

const write = db.transaction((rows) => {
  for (const { visitor, place, t, own } of rows) {
    const last = lastVisit.get(visitor, place);
    if (last && t <= last.end - SAMPLE_SECONDS) continue; // at or before its last sample: already counted
    if (last && t - last.end <= GAP) {
      extendVisit.run({ id: last.id, end: t + SAMPLE_SECONDS, seconds: SAMPLE_SECONDS });
    } else {
      addVisit.run({ visitor, place, start: t, end: t + SAMPLE_SECONDS, seconds: SAMPLE_SECONDS, own: own ? 1 : 0 });
    }
  }
});

// One sample. `seen`: [{ name, plot (id or null), own }]; `now`: a Date.
export function recordVisits(seen, now = new Date()) {
  const t = Math.floor(now.getTime() / 1000);
  forget(t);
  const rows = [];
  for (const { name, plot, own } of seen) {
    const visitor = idFor(name, t);
    rows.push({ visitor, place: '_island', t, own: false });
    if (plot) rows.push({ visitor, place: plot, t, own });
  }
  if (rows.length) write(rows);
}
