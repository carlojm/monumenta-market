// What's new (7.33): the market's saved changes and comments from the last
// 90 days (GET /api/feed), newest first. The server narrows it to the plots
// the search and filters show and the kinds the Show menu picks, so each
// page is 50 of those. One resource per choice (like each plot's details):
// it loads when the feed first shows it; "Load more" adds the next page.

import { parseUtc } from './reports';
import { createResource } from './resource';

const load = (params) => fetch(`/api/feed?${new URLSearchParams(params)}`)
  .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Something went wrong. Please try again.'))));

const EMPTY = { entries: [], next: null };
const nothing = createResource(() => Promise.resolve(EMPTY), EMPTY);
const feeds = new Map(); // "kinds|plots" -> its resource (with its params, for Load more)
const KEEP = 20; // the most recent choices kept (each search makes one)

// The feed for `plotIds` (a Set; null for every plot) and `kinds`.
export function feedFor(plotIds, kinds) {
  if (plotIds?.size === 0) return nothing;
  const params = {};
  if (plotIds) params.plots = [...plotIds].sort().join(',');
  if (kinds.length < ALL_KINDS.length) params.kinds = kinds.join(',');
  const key = `${params.kinds ?? '*'}|${params.plots ?? '*'}`;
  if (!feeds.has(key)) {
    feeds.set(key, Object.assign(createResource(() => load(params), null), { params }));
    if (feeds.size > KEEP) feeds.delete(feeds.keys().next().value);
  }
  return feeds.get(key);
}

// Adds the next page to what's loaded. Rejects with the message to show.
export async function loadMoreFeed(resource) {
  const { data } = resource.get();
  if (!data?.next) return;
  const page = await load({ ...resource.params, ...data.next });
  resource.set({ entries: [...data.entries, ...page.entries], next: page.next });
}

// The kinds of update the Show menu picks from, in its order.
export const FEED_KINDS = [
  { key: 'edits', label: 'Edits' },
  { key: 'comments', label: 'Comments' },
  { key: 'motds', label: 'MOTDs' },
  { key: 'shops', label: 'New and closed shops' },
];
export const ALL_KINDS = FEED_KINDS.map((k) => k.key);

export const entryKey = (entry) => `${entry.kind}:${entry.change?.id ?? entry.comment.id}`;

const GROUP_MS = 48 * 60 * 60 * 1000;

// The feed as groups: one plot's entries within 48 hours of its newest one,
// newest group first.
export function groupFeed(entries) {
  const groups = [];
  const open = new Map(); // plot id -> its latest group
  for (const entry of entries) {
    const at = parseUtc(entry.at).getTime();
    const group = open.get(entry.plot_id);
    if (group && group.newest - at <= GROUP_MS) {
      group.entries.push(entry);
    } else {
      const fresh = { key: entryKey(entry), plotId: entry.plot_id, at: entry.at, newest: at, entries: [entry] };
      groups.push(fresh);
      open.set(entry.plot_id, fresh);
    }
  }
  return groups;
}
