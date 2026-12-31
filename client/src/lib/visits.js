// Foot traffic per plot (12/23; from the visit history since 12/31,
// server/lib/traffic.js plotTraffic): the words and colours for it. A
// plot's `visits` (null when nobody has visited) is { day, day_seconds,
// recent, recent_seconds, total, total_seconds }, without the shop's owner
// and maintainers. day: different people in the last 24 hours; recent:
// visits in the last 30 days (each day's visitors added up); total: all time.

// "45m", "3h 20m".
export function duration(seconds) {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const rest = mins % 60;
  return `${Math.floor(mins / 60)}h${rest ? ` ${rest}m` : ''}`;
}

// The card's first line: "14 people stopped by in the last 24 hours".
export function dayLine(v) {
  if (!v?.day) return 'Nobody in the last 24 hours';
  return `${v.day} ${v.day === 1 ? 'person' : 'people'} stopped by in the last 24 hours`;
}

// The leaderboards' time (12/24), short so the columns stay narrow: "45m",
// "3.5h", "312h".
export function shortDuration(seconds) {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hours = mins / 60;
  return hours < 10 ? `${Math.round(hours * 10) / 10}h` : `${Math.round(hours)}h`;
}

// The leaderboards' sorts (lib/sort.js) and what each ranks by.
export const VISIT_SORTS = { day: 'day', visits: 'recent', lifetime: 'total' };

// Each visited plot's place on a leaderboard, across the whole market (so
// a filter or a star doesn't change it): { plot id -> 1, 2, 2, 4 ... }, equal
// numbers sharing a place. `by`: 'day', 'recent' or 'total'.
export function visitRanks(plots, by) {
  const ranked = plots.filter((p) => p.visits?.[by]).sort((a, b) => b.visits[by] - a.visits[by]);
  const ranks = new Map();
  ranked.forEach((p, i) => {
    const prev = ranked[i - 1];
    ranks.set(p.id, prev && prev.visits[by] === p.visits[by] ? ranks.get(prev.id) : i + 1);
  });
  return ranks;
}

// The heatmap (12/23): one warm colour, darker for fewer visitors in the last
// 30 days, brighter for more. Square roots, so one very busy plot doesn't
// make every other one look empty. Plots nobody visited stay grey.
export const NO_VISITS_COLOR = '#4a463f';
export const heat = (t) => `oklch(${(0.42 + 0.46 * t).toFixed(3)} ${(0.09 + 0.09 * t).toFixed(3)} ${(40 + 45 * t).toFixed(1)})`;
export const HEAT_SCALE = [0, 0.25, 0.5, 0.75, 1].map(heat); // the legend's gradient

// Where n sits between nothing and the most (max), 0 to 1, on the map
// settings' heatmap scale (12/31): 'log' spreads the low end out most, so
// the few busiest plots don't leave the rest looking empty; 'sqrt' (the
// map's first heatmap) a little; 'linear' keeps colour in step with the
// numbers (twice the visits, twice as far along).
export function heatShare(n, max, scale) {
  if (scale === 'linear') return n / max;
  if (scale === 'sqrt') return Math.sqrt(n) / Math.sqrt(max);
  return Math.log1p(n) / Math.log1p(max);
}

export function heatColor(plot, max, scale) {
  const n = plot.visits?.recent ?? 0;
  if (!n || !max) return NO_VISITS_COLOR;
  return heat(heatShare(n, max, scale));
}

export const maxRecent = (plots) => Math.max(0, ...plots.map((p) => p.visits?.recent ?? 0));
