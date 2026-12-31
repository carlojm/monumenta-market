// server/lib/traffic.js
//
// The Traffic tab's numbers (12/31), from the visit history (lib/visitLog.js)
// and, for the days before it, the older daily counts (lib/plotVisits.js).
// Owners' and maintainers' time in their own shop is left out.
//
// Places: a plot id, '_shops' (inside any plot, counting a person once
// however many they visit) or '_island' (anywhere on the island).
//
// Time is split across the hours or days a visit overlaps. "Visits" in a
// bar or a day is how many different visitor IDs were there; over several
// days, those add up (a person each day they came). Over the last 24 hours
// it's how many different IDs: visitors.
//
// Days are the reader's own (tz, an IANA zone such as America/New_York),
// worked out with the same zone rules browsers use, so daylight saving moves
// with them. The older counts are UTC days, each put in the reader's day
// that holds its middle; they're used for days before the history's first
// full UTC day (`cutover`), and their bars and totals are marked `old`.

import db from '../db/init.js';

const HOUR = 3600;
const DAY = 86400;
export const RANGES = ['24h', '7d', '30d', '90d', 'all'];
// The days a range covers, today included (24h is the last 24 hours instead).
const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90 };

// --- Time zones ---

const formats = new Map();
function formatFor(tz) {
  if (!formats.has(tz)) {
    formats.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    }));
  }
  return formats.get(tz);
}

export function validZone(tz) {
  if (typeof tz !== 'string' || tz.length > 64) return false;
  try {
    formatFor(tz);
    return true;
  } catch {
    return false;
  }
}

// Seconds the zone is ahead of UTC at unix time t.
function offsetAt(tz, t) {
  const parts = Object.fromEntries(formatFor(tz).formatToParts(new Date(t * 1000)).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) / 1000 - t;
}

const mod = (a, b) => ((a % b) + b) % b;

// The start of the reader's day, or hour, that holds unix time t.
function dayStart(t, tz) {
  const off = offsetAt(tz, t);
  const guess = t - mod(t + off, DAY);
  const off2 = offsetAt(tz, guess); // the offset may differ at midnight (a daylight-saving day)
  return off2 === off ? guess : t - mod(t + off2, DAY);
}
const hourStart = (t, tz) => t - mod(t + offsetAt(tz, t), HOUR);

// Bar starts from `from` up to `to`: the reader's hours or days.
function barStarts(from, to, interval, tz) {
  const starts = [];
  if (interval === 'hour') {
    for (let t = hourStart(from, tz); t < to; t += HOUR) starts.push(t);
  } else {
    for (let t = dayStart(from, tz); t < to; t = dayStart(t + DAY + 3 * HOUR, tz)) starts.push(t);
  }
  return starts;
}

// The index of the bar holding t (the last start at or before it), or -1.
function barAt(starts, t) {
  let lo = 0;
  let hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// --- The data ---

const firstVisit = db.prepare('SELECT MIN(start) AS t FROM visits');
// Visits overlapping [from, to). A visit lasts a day at most (its visitor
// ID does), so only those starting up to two days earlier can.
const COLUMNS = 'visitor, place, start, end, seconds';
const OVERLAP = 'own = 0 AND start >= @from - 172800 AND start < @to AND end > @from';
const visitsBetween = db.prepare(`SELECT ${COLUMNS} FROM visits WHERE ${OVERLAP}`);
const visitsAt = {
  one: db.prepare(`SELECT ${COLUMNS} FROM visits WHERE place = @place AND ${OVERLAP}`),
  _shops: db.prepare(`SELECT ${COLUMNS} FROM visits WHERE place != '_island' AND ${OVERLAP}`),
};
const placeVisits = (place, from, to) => (place === '_shops'
  ? visitsAt._shops.all({ from, to }) : visitsAt.one.all({ place, from, to }));
const oldDays = db.prepare('SELECT plot_id AS place, day, visitors, seconds FROM plot_visits WHERE day >= ? AND day < ?');
const firstOldDay = db.prepare('SELECT MIN(day) AS day FROM plot_visits');

const utcDay = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const dayMiddle = (day) => Date.parse(`${day}T12:00:00Z`) / 1000;

// The first UTC midnight after the history began: older counts before it,
// the history from it. Never, while the history is empty.
function cutoverTime() {
  const first = firstVisit.get().t;
  return first == null ? Infinity : Math.floor(first / DAY) * DAY + DAY;
}

const inPlace = (place, visitPlace) => (place === '_shops' ? visitPlace !== '_island' : visitPlace === place);

// Each visit's share of [from, to) per bar: calls add(barIndex, seconds).
function share(v, starts, to, add) {
  const span = Math.max(1, v.end - v.start);
  for (let i = Math.max(0, barAt(starts, v.start)); i < starts.length && starts[i] < v.end; i++) {
    const end = starts[i + 1] ?? to;
    const overlap = Math.min(v.end, end) - Math.max(v.start, starts[i]);
    if (overlap > 0) add(i, (v.seconds * overlap) / span);
  }
}

// One of the reader's days, [from, to): each place's time and different
// visitors, '_shops' included: Map place -> { seconds, visits }. A day that
// can't change any more (it ended over 25 hours ago: no visit still going
// on reaches into it) is worked out once and kept; days are kept by their
// times, so readers whose midnights match share them.
const days = new Map(); // `${from}|${to}|${cutover}` -> Map
const KEEP_DAYS = 20000; // about 50 years of one zone's days; more zones share most of them

function dayNumbers(from, to, cutover, now) {
  const key = `${from}|${to}|${cutover}`;
  if (days.has(key)) return days.get(key);
  const seconds = new Map();
  const ids = new Map();
  const add = (place, v, s) => {
    seconds.set(place, (seconds.get(place) ?? 0) + s);
    if (!ids.has(place)) ids.set(place, new Set());
    ids.get(place).add(v.visitor);
  };
  for (const v of visitsBetween.all({ from, to })) {
    if (v.start < cutover) continue;
    share(v, [from], to, (i, s) => {
      add(v.place, v, s);
      if (v.place !== '_island') add('_shops', v, s);
    });
  }
  const out = new Map([...seconds].map(([place, s]) => [place, { seconds: s, visits: ids.get(place).size }]));
  if (to < now - DAY - HOUR) {
    if (days.size >= KEEP_DAYS) days.clear();
    days.set(key, out);
  }
  return out;
}

// The older daily counts for UTC days in [fromDay, toDay): [{ place, day, visitors, seconds }].
const olderCounts = (fromDay, toDay) => oldDays.all(fromDay, toDay);

// One place's bars. `now`: unix seconds.
export function trafficChart(place, range, tz, now = Math.floor(Date.now() / 1000)) {
  const interval = range === '24h' || range === '7d' ? 'hour' : 'day';
  let from;
  if (range === '24h') from = now - 23 * HOUR;
  else if (range === '7d') from = now - 167 * HOUR;
  else if (RANGE_DAYS[range]) from = now - (RANGE_DAYS[range] - 1) * DAY;
  else {
    const oldest = firstOldDay.get().day;
    const first = firstVisit.get().t;
    from = Math.min(oldest ? dayMiddle(oldest) : Infinity, first ?? Infinity);
    if (from === Infinity) return { place, range, interval, cutover: null, bars: [] };
  }
  const starts = barStarts(from, now, interval, tz);
  const bars = starts.map((t) => ({ t, seconds: 0, visits: 0, old: false }));
  let cutover = null;

  if (interval === 'hour') {
    // The history only (the older counts are by day), straight from it.
    const ids = bars.map(() => new Set());
    for (const v of placeVisits(place, starts[0], now)) {
      share(v, starts, now, (i, s) => { bars[i].seconds += s; ids[i].add(v.visitor); });
    }
    bars.forEach((b, i) => { b.visits = ids[i].size; });
  } else {
    cutover = cutoverTime();
    starts.forEach((t, i) => {
      const n = dayNumbers(t, starts[i + 1] ?? now, cutover, now).get(place);
      if (n) Object.assign(bars[i], n);
    });
    if (cutover > starts[0] && place !== '_island') {
      for (const d of olderCounts(utcDay(starts[0] - DAY), utcDay(Math.min(cutover, now + DAY)))) {
        if (!inPlace(place, d.place)) continue;
        const i = barAt(starts, dayMiddle(d.day));
        if (i < 0) continue;
        Object.assign(bars[i], { seconds: bars[i].seconds + d.seconds, visits: bars[i].visits + d.visitors, old: true });
      }
    }
  }
  return {
    place, range, interval, cutover: Number.isFinite(cutover) ? cutover : null,
    bars: bars.map((b) => ({ t: b.t, seconds: Math.round(b.seconds), visits: b.visits, ...(b.old && { old: true }) })),
  };
}

// Every place's totals over a range, and the market's ('_shops', '_island'):
// { range, places: { place: { seconds, visits, old? } } }.
export function trafficList(range, tz, now = Math.floor(Date.now() / 1000)) {
  const totals = new Map(); // place -> { seconds, visits, old }
  const total = (place) => {
    if (!totals.has(place)) totals.set(place, { seconds: 0, visits: 0, old: false });
    return totals.get(place);
  };

  if (range === '24h') {
    // One window: different visitors in it.
    for (const [place, n] of dayNumbers(now - DAY, now, -Infinity, now)) Object.assign(total(place), n);
  } else {
    // Days: different visitors each day, added up.
    const cutover = cutoverTime();
    const days = RANGE_DAYS[range];
    const from = days ? now - (days - 1) * DAY : Math.min(firstVisit.get().t ?? now, now);
    const starts = barStarts(from, now, 'day', tz);
    starts.forEach((t, i) => {
      for (const [place, n] of dayNumbers(t, starts[i + 1] ?? now, cutover, now)) {
        total(place).seconds += n.seconds;
        total(place).visits += n.visits;
      }
    });
    if (cutover > (days ? from : 0)) {
      for (const d of olderCounts(days ? utcDay(from) : '0000', utcDay(Math.min(cutover, now + DAY)))) {
        for (const place of [d.place, '_shops']) {
          Object.assign(total(place), {
            seconds: total(place).seconds + d.seconds, visits: total(place).visits + d.visitors, old: true,
          });
        }
      }
    }
  }
  const places = {};
  for (const [place, t] of totals) places[place] = { seconds: Math.round(t.seconds), visits: t.visits, ...(t.old && { old: true }) };
  return { range, places };
}

// Every plot's numbers for the shop cards and the Shops list's sorts
// (12/31): plot id -> { day, day_seconds, recent, recent_seconds, total,
// total_seconds }. day: different visitors in the last 24 hours; recent:
// the last 30 days' visits (UTC days, each day's visitors added up);
// total: all time. Without the shop's own people. Plots nobody visited
// aren't listed.
export function plotTraffic(now = Math.floor(Date.now() / 1000)) {
  const day = trafficList('24h', 'UTC', now).places;
  const recent = trafficList('30d', 'UTC', now).places;
  const total = trafficList('all', 'UTC', now).places;
  const out = new Map();
  for (const [place, t] of Object.entries(total)) {
    if (place.startsWith('_') || (!t.visits && !t.seconds)) continue;
    out.set(place, {
      day: day[place]?.visits ?? 0,
      day_seconds: day[place]?.seconds ?? 0,
      recent: recent[place]?.visits ?? 0,
      recent_seconds: recent[place]?.seconds ?? 0,
      total: t.visits,
      total_seconds: t.seconds,
    });
  }
  return out;
}
