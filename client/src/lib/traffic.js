// The Traffic tab (12/31): the market's foot traffic from the visit history
// (server/lib/traffic.js, GET /api/traffic). Times are counted in the
// reader's own hours and days: their browser's time zone goes with each
// request.
import { createResource } from './resource';
import { NO_VISITS_COLOR, heat, heatShare } from './visits';
import { cardNames, reportLabel } from './plots';
import { timeAgo } from './reports';

export const RANGES = ['24h', '7d', '30d', '90d', 'all'];
export const RANGE_TEXT = { '24h': '24h', '7d': '7d', '30d': '30d', '90d': '90d', all: 'Lifetime' };

// The browser's time zone ("America/New_York"); UTC if it won't say.
export const timeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

const json = (url) => fetch(url).then((res) => (res.ok ? res.json() : Promise.reject(new Error('Could not load traffic.'))));

// Every place's totals for one range: { range, places: { id: { seconds, visits } } }.
// One resource per range, kept, so switching back shows the last numbers at
// once while fresh ones load.
const lists = new Map();
export function trafficListResource(range) {
  if (!lists.has(range)) {
    lists.set(range, createResource(() => json(`/api/traffic?range=${range}&tz=${encodeURIComponent(timeZone())}`)));
  }
  return lists.get(range);
}

// One place's bars for one range (GET /api/traffic/:place): { interval:
// 'hour' | 'day', bars: [{ t, seconds, visits, old? }] }. `place`: a plot
// id, or '_shops' for the whole market. Kept, like the lists.
const charts = new Map();
export function trafficChartResource(place, range) {
  const key = `${place}|${range}`;
  if (!charts.has(key)) {
    charts.set(key, createResource(() => json(`/api/traffic/${encodeURIComponent(place)}?range=${range}&tz=${encodeURIComponent(timeZone())}`)));
  }
  return charts.get(key);
}

// When a place is usually busy, and how long visits last (GET
// /api/traffic/:place/week): { days, visits: [7][24], seconds: [7][24],
// lengths: { visits, median, groups } }, over the last four weeks (the
// average hour per weekday, 0 is Sunday). Kept, like the charts.
const weeks = new Map();
export function trafficWeekResource(place) {
  if (!weeks.has(place)) {
    weeks.set(place, createResource(() => json(`/api/traffic/${encodeURIComponent(place)}/week?tz=${encodeURIComponent(timeZone())}`)));
  }
  return weeks.get(place);
}

// What that covers, in words: "last 4 weeks", or "last 10 days" while the
// history is shorter.
export const weekSpan = (days) => (days >= 27.5 ? 'last 4 weeks' : `last ${Math.floor(days)} days`);

// Read in place of a range's numbers outside Traffic, so nothing loads.
const NOTHING = { data: null, error: null };
export const NO_TRAFFIC = { subscribe: () => () => {}, get: () => NOTHING };

// The line under a plot's name in Traffic (12/31): its shop's latest
// report and how old it is ("Active, unlocked since 5d ago"), in the card's
// words but without the colours. No shop, or no report: the plot's id.
export function trafficLine(plot) {
  const report = plot.shop && plot.latest_report;
  const status = reportLabel(report);
  return status ? `${status} since ${timeAgo(report.created_at)}` : plot.id;
}

// Whether a plot is what's typed in Traffic's search (lowercase): its
// shop's name, owner or guild, or its id.
export function trafficMatches(plot, search) {
  const { title, owner } = cardNames(plot.shop);
  return [title, owner, plot.shop?.guild_name, plot.id].some((text) => text?.toLowerCase().includes(search));
}

// The heatmap in Traffic (12/31): each plot's colour for the list's range
// and sort ('visits' or 'time'): plot id -> colour, on the map settings'
// scale ('log', 'sqrt' or 'linear', lib/visits.js heatShare). Nobody came: the grey.
export function heatColors(plots, places, by, scale) {
  const field = by === 'time' ? 'seconds' : 'visits';
  const n = (plot) => places?.[plot.id]?.[field] ?? 0;
  const top = Math.max(0, ...plots.map(n));
  return new Map(plots.map((plot) => [plot.id, n(plot) && top ? heat(heatShare(n(plot), top, scale)) : NO_VISITS_COLOR]));
}

// The list's rows: every plot with its numbers (zero when nobody came),
// sorted by `by` ('visits' or 'time'), most first; ties by the other
// number, then by where the plot is.
export function trafficRows(plots, places, by) {
  const rows = plots.map((plot) => {
    const n = places?.[plot.id];
    return { plot, seconds: n?.seconds ?? 0, visits: n?.visits ?? 0 };
  });
  const [first, second] = by === 'time' ? ['seconds', 'visits'] : ['visits', 'seconds'];
  return rows.sort((a, b) => b[first] - a[first] || b[second] - a[second]
    || a.plot.zone.localeCompare(b.plot.zone) || a.plot.id.localeCompare(b.plot.id, 'en', { numeric: true }));
}

// Each visited plot's place in the list (like the Shops list's
// leaderboards, lib/visits.js visitRanks), across the whole market:
// plot id -> 1, 2, 2, 4 ..., equal numbers sharing a place. By `by`
// ('visits' or 'time'); plots with none have no place.
export function trafficRanks(places, by) {
  const field = by === 'time' ? 'seconds' : 'visits';
  const ranked = Object.entries(places ?? {}).filter(([id, n]) => !id.startsWith('_') && n[field] > 0)
    .sort((a, b) => b[1][field] - a[1][field]);
  const ranks = new Map();
  ranked.forEach(([id, n], i) => {
    const prev = ranked[i - 1];
    ranks.set(id, prev && prev[1][field] === n[field] ? ranks.get(prev[0]) : i + 1);
  });
  return ranks;
}

// The activity strip (12/31): a reported status's kind, as the map colours
// squares (lib/plots.js mapCategory): 'active', 'locked' (active but
// locked), 'inactive', or 'other' (WIP, unclear). The lock alone, with no
// activity reported yet, is 'other' too.
export function statusKind(s) {
  if (s.activity === 'inactive') return 'inactive';
  if (s.activity === 'active') return s.lock === 'locked' ? 'locked' : 'active';
  return 'other';
}

// The status in force at time t (unix seconds), or null before the first
// report: `spans` is the chart's `status`, [{ t, activity, lock }].
export function statusAt(spans, t) {
  let found = null;
  for (const s of spans ?? []) {
    if (s.t > t) break;
    found = s;
  }
  return found;
}

// The strip's colours (the map's), toned down so they sit quietly beside
// the bars: mixed with the card's background.
export const stripColor = (color) => `color-mix(in oklch, ${color} 75%, var(--sheet-bg))`;
