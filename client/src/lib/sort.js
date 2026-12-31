// Sorting the plot list. With no sort picked, it's the newest update first
// (a page edit or a status report, whichever is newer), or best match while
// searching. While searching, matches always come before
// the (dimmed) non-matches; the sort orders each part. Starred shops (4.7)
// come first within the list, or within the matches.

import { displayName } from './plots';
import { parseUtc } from './reports';

// `group`: the menu puts a line between groups (12/24): by time, by visits,
// by name or place.
export const SORTS = [
  { key: 'best', label: 'Best match', searchOnly: true, group: 'time' },
  { key: 'latest', label: 'Last update', directions: ['Newest first', 'Oldest first'], group: 'time' },
  { key: 'edited', label: 'Last page edit', directions: ['Newest first', 'Oldest first'], group: 'time' },
  { key: 'updated', label: 'Last status update', directions: ['Newest first', 'Oldest first'], group: 'time' },
  // The visit leaderboards (12/24; from the visit history, 12/31): different
  // visitors in the last 24 hours, visits in the last 30 days, or all time
  // (the next longer, or shorter, range breaks ties).
  { key: 'day', label: '24h visitors', directions: ['Most first', 'Fewest first'], group: 'visits' },
  { key: 'visits', label: '30d visits', directions: ['Most first', 'Fewest first'], group: 'visits' },
  { key: 'lifetime', label: 'Lifetime visits', directions: ['Most first', 'Fewest first'], group: 'visits' },
  { key: 'name', label: 'Name', directions: ['A to Z', 'Z to A'], group: 'place' },
  { key: 'plot', label: 'Zone and plot', directions: ['A to Z', 'Z to A'], group: 'place' },
];

export const defaultSort = (searching) => (searching ? { key: 'best' } : { key: 'latest', reversed: false });

// The newer of the last page edit and the last status report (ms), or null.
// last_edit_at is null for a shop never edited since the import.
function lastUpdate(plot) {
  const times = [plot.shop?.last_edit_at, plot.latest_report?.created_at].filter(Boolean).map((t) => parseUtc(t).getTime());
  return times.length ? Math.max(...times) : null;
}

// Each comparer puts the "first" direction first. Plots with nothing to sort by
// (vacant, never reported) go last either way.
const compareBy = {
  latest: (a, b) => lastUpdate(b) - lastUpdate(a),
  updated: (a, b) => parseUtc(b.latest_report.created_at) - parseUtc(a.latest_report.created_at),
  edited: (a, b) => parseUtc(b.shop.last_edit_at) - parseUtc(a.shop.last_edit_at),
  name: (a, b) => displayName(a.shop).localeCompare(displayName(b.shop), undefined, { sensitivity: 'base' }),
  plot: (a, b) => a.zone.localeCompare(b.zone) || a.id.localeCompare(b.id, undefined, { numeric: true }),
  day: (a, b) => b.visits.day - a.visits.day || b.visits.recent - a.visits.recent,
  visits: (a, b) => b.visits.recent - a.visits.recent || b.visits.total - a.visits.total,
  lifetime: (a, b) => b.visits.total - a.visits.total || b.visits.recent - a.visits.recent,
};
const hasValue = {
  latest: (p) => !!p.shop && lastUpdate(p) !== null,
  updated: (p) => !!(p.shop && p.latest_report),
  edited: (p) => !!p.shop?.last_edit_at,
  name: (p) => !!p.shop,
  plot: () => true,
  day: (p) => !!p.visits,
  visits: (p) => !!p.visits,
  lifetime: (p) => !!p.visits,
};

function sortGroup(list, sort) {
  const compare = compareBy[sort.key];
  const has = hasValue[sort.key];
  return [...list].sort((a, b) => {
    if (has(a) !== has(b)) return has(a) ? -1 : 1;
    if (!has(a)) return compareBy.plot(a, b);
    return sort.reversed ? compare(b, a) : compare(a, b);
  });
}

// Starred first, each part keeping its order.
const starredFirst = (list, starred) => (starred.size
  ? [...list.filter((p) => starred.has(p.id)), ...list.filter((p) => !starred.has(p.id))]
  : list);

export function sortPlots(plots, searchResults, sort, starred = new Set()) {
  if (!searchResults) return starredFirst(sortGroup(plots, sort), starred);
  const matches = plots.filter((p) => searchResults.matchedIds.has(p.id));
  const rest = sortGroup(plots.filter((p) => !searchResults.matchedIds.has(p.id)), { key: 'plot' });
  if (sort.key === 'best') {
    const rank = new Map(searchResults.orderedIds.map((id, i) => [id, i]));
    return [...starredFirst(matches.sort((a, b) => rank.get(a.id) - rank.get(b.id)), starred), ...rest];
  }
  return [...starredFirst(sortGroup(matches, sort), starred), ...rest];
}
