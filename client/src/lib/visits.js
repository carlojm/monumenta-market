// Foot traffic per plot (12/23, server/lib/plotVisits.js): the words and
// colours for it. A plot's `visits` (null when nobody has visited) is
// { today, recent, total, recent_seconds, total_seconds }, without the
// shop's owner and maintainers; recent is the last 30 days.

// "45m", "3h 20m".
export function duration(seconds) {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const rest = mins % 60;
  return `${Math.floor(mins / 60)}h${rest ? ` ${rest}m` : ''}`;
}

// The card's first line: "14 people stopped by today".
export function todayLine(v) {
  if (!v?.today) return 'Nobody yet today';
  return `${v.today} ${v.today === 1 ? 'person' : 'people'} stopped by today`;
}

// The list's line while sorting by Most visited: "42 visitors in 30 days".
export const recentLine = (v) => `${v?.recent ?? 0} visitor${v?.recent === 1 ? '' : 's'} in 30 days`;

// The heatmap (12/23): one warm colour, darker for fewer visitors in the last
// 30 days, brighter for more. Square roots, so one very busy plot doesn't
// make every other one look empty. Plots nobody visited stay grey.
export const NO_VISITS_COLOR = '#4a4c44';
const heat = (t) => `oklch(${(0.42 + 0.46 * t).toFixed(3)} ${(0.09 + 0.09 * t).toFixed(3)} ${(40 + 45 * t).toFixed(1)})`;
export const HEAT_SCALE = [0, 0.25, 0.5, 0.75, 1].map(heat); // the legend's gradient

export function heatColor(plot, max) {
  const n = plot.visits?.recent ?? 0;
  if (!n || !max) return NO_VISITS_COLOR;
  return heat(Math.sqrt(n) / Math.sqrt(max));
}

export const maxRecent = (plots) => Math.max(0, ...plots.map((p) => p.visits?.recent ?? 0));
