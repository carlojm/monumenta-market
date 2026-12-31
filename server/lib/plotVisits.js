// server/lib/plotVisits.js
//
// Foot traffic per plot (12/23), from the live players list
// (lib/livePlayers.js). Every 30 seconds, each player standing inside a plot
// adds 30 seconds to that plot's day; the first time a player is seen in a
// plot on a day, that day's visitors go up by one. A plot is its square on
// the map, so paths between plots count for nothing.
//
// Anonymous: the database only ever gets numbers per plot. To count
// different players, the day's names per plot are kept in memory and
// dropped when the day (UTC) changes. A restart forgets them, so someone
// already counted that day could be counted again.
//
// The visit history (who, by UUID, lib/visitLog.js) is fed from the same
// samples.
//
// Everything is counted twice: with the shop's owner and maintainers (_all)
// and without them (building in your own shop isn't foot traffic). The site
// shows the version without.
//
// Kept: a row per plot per day for 90 days (plot_visits), and lifetime totals
// per plot (plot_visits_total), which add up every day's numbers, so a
// player visiting on three days counts three times there.

import db from '../db/init.js';
import { TEST_MODE } from './env.js';
import { onPlayersPolled, playersEnabled } from './livePlayers.js';
import { recordVisits } from './visitLog.js';

const SAMPLE_MS = Number(process.env.VISITS_SAMPLE_MS) || 30_000; // tests sample faster
const SAMPLE_SECONDS = 30; // what one sample counts for, however often tests take them
const KEEP_DAYS = 90;
const RECENT_DAYS = 30;

// Plot squares, as drawn on the map (client/src/lib/coordTransform.js).
const PLOT_SIZE = 8;
const GUILD_PLOT_SIZE = 13;
const GUILD_OFFSET = -1;

const dayOf = (date) => date.toISOString().slice(0, 10);
const daysAgo = (n) => dayOf(new Date(Date.now() - n * 86_400_000));

const plotsWithPeople = db.prepare(`
  SELECT p.id, p.x, p.z, p.is_guild, s.owner, s.maintainers
  FROM plots p LEFT JOIN shops s ON s.plot_id = p.id AND s.closed_at IS NULL
`);
const addDay = db.prepare(`
  INSERT INTO plot_visits (plot_id, day, visitors, seconds, visitors_all, seconds_all)
  VALUES (@plot, @day, @visitors, @seconds, @visitors_all, @seconds_all)
  ON CONFLICT (plot_id, day) DO UPDATE SET
    visitors = visitors + excluded.visitors, seconds = seconds + excluded.seconds,
    visitors_all = visitors_all + excluded.visitors_all, seconds_all = seconds_all + excluded.seconds_all
`);
const addTotal = db.prepare(`
  INSERT INTO plot_visits_total (plot_id, visitors, seconds, visitors_all, seconds_all)
  VALUES (@plot, @visitors, @seconds, @visitors_all, @seconds_all)
  ON CONFLICT (plot_id) DO UPDATE SET
    visitors = visitors + excluded.visitors, seconds = seconds + excluded.seconds,
    visitors_all = visitors_all + excluded.visitors_all, seconds_all = seconds_all + excluded.seconds_all
`);
const dropOld = db.prepare('DELETE FROM plot_visits WHERE day < ?');

// The plot a block is in, or null (a path, the plaza, the beach).
function plotAt(plots, x, z) {
  for (const p of plots) {
    const size = p.is_guild ? GUILD_PLOT_SIZE : PLOT_SIZE;
    const left = p.x + (p.is_guild ? GUILD_OFFSET : 0);
    const top = p.z + (p.is_guild ? GUILD_OFFSET : 0);
    if (x >= left && x < left + size && z >= top && z < top + size) return p;
  }
  return null;
}

const runsIt = (plot, name) => {
  const people = [plot.owner, ...(plot.maintainers ? plot.maintainers.split(', ') : [])];
  return people.some((n) => n && n.toLowerCase() === name);
};

let today = null;
let seen = new Map(); // plot id -> Set of lower-case names seen there today (memory only)
let lastSample = 0; // when the last sample was taken (ms)

// The visit history's clock. Tests sample many times a second, so there
// (VISITS_TEST_CLOCK) each sample is 30 seconds after the last, from now.
const testClock = TEST_MODE && process.env.VISITS_TEST_CLOCK === '1';
let testSamples = 0;
const clockStart = Date.now();
const visitClock = () => (testClock ? new Date(clockStart + testSamples++ * SAMPLE_SECONDS * 1000) : new Date());

// One sample: counts who's standing where right now.
export const sampleVisits = db.transaction((players, now = new Date()) => {
  const day = dayOf(now);
  if (day !== today) {
    today = day;
    seen = new Map();
    dropOld.run(daysAgo(KEEP_DAYS - 1));
  }
  const plots = plotsWithPeople.all();
  const counts = new Map(); // plot id -> numbers to add
  const seenNow = []; // for the visit history (lib/visitLog.js)
  for (const player of players) {
    const plot = plotAt(plots, player.x, player.z);
    const name = player.name.toLowerCase();
    const own = plot ? runsIt(plot, name) : false;
    seenNow.push({ name: player.name, plot: plot?.id ?? null, own });
    if (!plot) continue;
    const c = counts.get(plot.id) ?? { plot: plot.id, day, visitors: 0, seconds: 0, visitors_all: 0, seconds_all: 0 };
    const here = seen.get(plot.id) ?? new Set();
    c.seconds_all += SAMPLE_SECONDS;
    if (!own) c.seconds += SAMPLE_SECONDS;
    if (!here.has(name)) {
      here.add(name);
      c.visitors_all++;
      if (!own) c.visitors++;
    }
    seen.set(plot.id, here);
    counts.set(plot.id, c);
  }
  for (const c of counts.values()) {
    addDay.run(c);
    addTotal.run(c);
  }
  return seenNow;
});

// Samples on the live list's polls, at most once every 30 seconds: the
// normal polls are 30 seconds apart, and while Locate speeds them up only one
// in ten or so counts. When Dynmap doesn't answer there's no poll, so no
// time is added from an old list.
export function startPlotVisits() {
  if (!playersEnabled) return;
  onPlayersPolled((players) => {
    if (Date.now() - lastSample < SAMPLE_MS - 1000) return;
    lastSample = Date.now();
    recordVisits(sampleVisits(players), visitClock());
  });
}

// Every plot's numbers, without owners and maintainers: { plot id ->
// { today, recent, total, recent_seconds, total_seconds } } (recent: the last
// 30 days, today included). Plots nobody has visited aren't listed.
const summary = db.prepare(`
  SELECT plot_id,
    SUM(CASE WHEN day = @today THEN visitors ELSE 0 END) AS today,
    SUM(visitors) AS recent,
    SUM(seconds) AS recent_seconds
  FROM plot_visits WHERE day >= @since GROUP BY plot_id
`);
const totals = db.prepare('SELECT plot_id, visitors AS total, seconds AS total_seconds FROM plot_visits_total');

export function visitsByPlot() {
  const out = new Map();
  for (const t of totals.all()) {
    if (!t.total && !t.total_seconds) continue;
    out.set(t.plot_id, { today: 0, recent: 0, recent_seconds: 0, total: t.total, total_seconds: t.total_seconds });
  }
  for (const r of summary.all({ today: dayOf(new Date()), since: daysAgo(RECENT_DAYS - 1) })) {
    const v = out.get(r.plot_id);
    if (v) Object.assign(v, { today: r.today, recent: r.recent, recent_seconds: r.recent_seconds });
  }
  return out;
}
