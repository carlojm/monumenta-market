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
// `own`: the visitor ran the shop then (counted apart, 12/31).
const COLUMNS = 'visitor, place, start, end, seconds, own';
const OVERLAP = 'start >= @from - 172800 AND start < @to AND end > @from';
const visitsBetween = db.prepare(`SELECT ${COLUMNS} FROM visits WHERE ${OVERLAP}`);
const visitsAt = {
  one: db.prepare(`SELECT ${COLUMNS} FROM visits WHERE place = @place AND ${OVERLAP}`),
  _shops: db.prepare(`SELECT ${COLUMNS} FROM visits WHERE place != '_island' AND ${OVERLAP}`),
};
const placeVisits = (place, from, to) => (place === '_shops'
  ? visitsAt._shops.all({ from, to }) : visitsAt.one.all({ place, from, to }));
// The older counts kept owners in the _all numbers: theirs is the difference.
const oldDays = db.prepare(`SELECT plot_id AS place, day, visitors, seconds,
    MAX(0, visitors_all - visitors) AS own_visitors, MAX(0, seconds_all - seconds) AS own_seconds
  FROM plot_visits WHERE day >= ? AND day < ?`);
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
// visitors, '_shops' included, and the same for the shops' own people:
// Map place -> { seconds, visits, own_seconds, own_visits }. A day that
// can't change any more (it ended over 25 hours ago: no visit still going
// on reaches into it) is worked out once and kept; days are kept by their
// times, so readers whose midnights match share them.
const days = new Map(); // `${from}|${to}|${cutover}` -> Map
const KEEP_DAYS = 20000; // about 50 years of one zone's days; more zones share most of them

function dayNumbers(from, to, cutover, now) {
  const key = `${from}|${to}|${cutover}`;
  if (days.has(key)) return days.get(key);
  const numbers = new Map(); // place -> { seconds, ids, own_seconds, own_ids }
  const add = (place, v, s) => {
    if (!numbers.has(place)) numbers.set(place, { seconds: 0, ids: new Set(), own_seconds: 0, own_ids: new Set() });
    const n = numbers.get(place);
    if (v.own) {
      n.own_seconds += s;
      n.own_ids.add(v.visitor);
    } else {
      n.seconds += s;
      n.ids.add(v.visitor);
    }
  };
  for (const v of visitsBetween.all({ from, to })) {
    if (v.start < cutover) continue;
    share(v, [from], to, (i, s) => {
      add(v.place, v, s);
      if (v.place !== '_island') add('_shops', v, s);
    });
  }
  const out = new Map([...numbers].map(([place, n]) => [place, {
    seconds: n.seconds, visits: n.ids.size, own_seconds: n.own_seconds, own_visits: n.own_ids.size,
  }]));
  if (to < now - DAY - HOUR) {
    if (days.size >= KEEP_DAYS) days.clear();
    days.set(key, out);
  }
  return out;
}

// The activity strip (12/31): the plot's current shop's reported status
// over the chart's span. Reports can say the activity, the lock or both;
// each part holds until a later report changes it.
const currentShop = db.prepare('SELECT id FROM shops WHERE plot_id = ? AND closed_at IS NULL').pluck();
const reportsSince = db.prepare(`SELECT activity, lock, created_at FROM reports
  WHERE shop_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at, id`);
const lastBefore = {
  activity: db.prepare(`SELECT activity FROM reports WHERE shop_id = ? AND created_at < ? AND activity IS NOT NULL
    ORDER BY created_at DESC, id DESC LIMIT 1`).pluck(),
  lock: db.prepare(`SELECT lock FROM reports WHERE shop_id = ? AND created_at < ? AND lock IS NOT NULL
    ORDER BY created_at DESC, id DESC LIMIT 1`).pluck(),
};
// SQLite's 'YYYY-MM-DD HH:MM:SS' (UTC) and unix seconds.
const sqlTime = (t) => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 19);
const unixOf = (text) => Date.parse(`${text.replace(' ', 'T')}Z`) / 1000;

// The shop's status from `from` to `now`: [{ t, activity, lock }], each
// holding until the next (the first at `from`, when an earlier report said
// something), or null for a plot without a shop.
function statusSpans(plotId, from, now) {
  const shop = currentShop.get(plotId);
  if (!shop) return null;
  const since = sqlTime(from);
  let activity = lastBefore.activity.get(shop, since) ?? null;
  let lock = lastBefore.lock.get(shop, since) ?? null;
  const spans = activity || lock ? [{ t: from, activity, lock }] : [];
  for (const r of reportsSince.all(shop, since, sqlTime(now))) {
    activity = r.activity ?? activity;
    lock = r.lock ?? lock;
    const t = unixOf(r.created_at);
    const last = spans.at(-1);
    if (last && last.activity === activity && last.lock === lock) continue; // nothing new
    if (last?.t === t) Object.assign(last, { activity, lock });
    else spans.push({ t, activity, lock });
  }
  return spans;
}

// The older daily counts for UTC days in [fromDay, toDay):
// [{ place, day, visitors, seconds, own_visitors, own_seconds }].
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
  const bars = starts.map((t) => ({ t, seconds: 0, visits: 0, own_seconds: 0, own_visits: 0, old: false }));
  let cutover = null;

  if (interval === 'hour') {
    // The history only (the older counts are by day), straight from it.
    const ids = bars.map(() => new Set());
    const ownIds = bars.map(() => new Set());
    for (const v of placeVisits(place, starts[0], now)) {
      share(v, starts, now, (i, s) => {
        if (v.own) {
          bars[i].own_seconds += s;
          ownIds[i].add(v.visitor);
        } else {
          bars[i].seconds += s;
          ids[i].add(v.visitor);
        }
      });
    }
    bars.forEach((b, i) => { b.visits = ids[i].size; b.own_visits = ownIds[i].size; });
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
        const b = bars[i];
        Object.assign(b, {
          seconds: b.seconds + d.seconds, visits: b.visits + d.visitors,
          own_seconds: b.own_seconds + d.own_seconds, own_visits: b.own_visits + d.own_visitors, old: true,
        });
      }
    }
  }
  return {
    place, range, interval, cutover: Number.isFinite(cutover) ? cutover : null,
    ...(!place.startsWith('_') && { status: statusSpans(place, starts[0], now) }),
    bars: bars.map((b) => ({
      t: b.t, seconds: Math.round(b.seconds), visits: b.visits,
      own_seconds: Math.round(b.own_seconds), own_visits: b.own_visits, ...(b.old && { old: true }),
    })),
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

// --- Busiest times ---

const WEEK_DAYS = 28;
const LENGTH_GROUPS = [60, 300, 900]; // seconds: where each group ends
const weeks = new Map(); // `${place}|${tz}` -> { to, result }
const KEEP_WEEKS = 500;

// When a place is usually busy: the last four weeks of full hours (or since
// the history began), each put in its weekday and hour of the reader's
// week, then averaged per weekday and hour. `visits[d][h]`: different
// visitors in an hour, `seconds[d][h]`: time spent in it; d is 0 for Sunday
// (as Date.getDay), h is 0 to 23. The shops' own people are left out.
// `days`: how many days that covers, so readers can tell when there's too
// little to go on. `lengths`: how long the visits that began then lasted
// ({ visits, median, groups }: groups counts those under a minute, 1 to 5,
// 5 to 15, and 15 minutes or more; LENGTH_GROUPS). Kept until the hour turns (or the history's start
// moves, as when older visits are added).
export function trafficWeek(place, tz, now = Math.floor(Date.now() / 1000)) {
  const to = hourStart(now, tz);
  const first = firstVisit.get().t;
  const key = `${place}|${tz}`;
  const kept = weeks.get(key);
  if (kept?.to === to && kept.first === first) return kept.result;

  const grid = () => Array.from({ length: 7 }, () => new Array(24).fill(0));
  const visits = grid();
  const seconds = grid();
  const from = first == null ? to : Math.max(to - WEEK_DAYS * DAY, hourStart(first, tz));
  const starts = from < to ? barStarts(from, to, 'hour', tz) : [];
  const lengths = [];
  if (starts.length) {
    const ids = starts.map(() => new Set());
    const time = new Array(starts.length).fill(0);
    for (const v of placeVisits(place, from, to)) {
      if (v.own) continue;
      share(v, starts, to, (i, s) => { time[i] += s; ids[i].add(v.visitor); });
      if (v.start >= from && v.start < to) lengths.push(v.seconds);
    }
    const hours = grid();
    starts.forEach((t, i) => {
      const local = new Date((t + offsetAt(tz, t)) * 1000);
      const d = local.getUTCDay();
      const h = local.getUTCHours();
      hours[d][h] += 1;
      visits[d][h] += ids[i].size;
      seconds[d][h] += time[i];
    });
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        const n = hours[d][h] || 1;
        visits[d][h] = Math.round((visits[d][h] / n) * 10) / 10;
        seconds[d][h] = Math.round(seconds[d][h] / n);
      }
    }
  }
  lengths.sort((a, b) => a - b);
  const mid = lengths.length >> 1;
  const groups = [0, 0, 0, 0];
  for (const s of lengths) groups[LENGTH_GROUPS.filter((end) => s >= end).length] += 1;
  const result = {
    place, days: Math.round(((to - from) / DAY) * 10) / 10, visits, seconds,
    lengths: {
      visits: lengths.length,
      median: lengths.length ? Math.round(lengths.length % 2 ? lengths[mid] : (lengths[mid - 1] + lengths[mid]) / 2) : 0,
      groups,
    },
  };
  if (weeks.size >= KEEP_WEEKS) weeks.clear();
  weeks.set(key, { to, first, result });
  return result;
}
