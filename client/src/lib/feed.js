// What's new (7.33): the market's saved changes and comments from the last
// 90 days (GET /api/feed), newest first. The first page loads when the feed
// first shows (a resource, like the plot list); "Load more" adds the next.

import { parseUtc } from './reports';
import { createResource } from './resource';

const load = (next) => fetch(`/api/feed${next ? `?${new URLSearchParams(next)}` : ''}`)
  .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Something went wrong. Please try again.'))));

export const feedResource = createResource(() => load(), null);

// Adds the next page to what's loaded. Rejects with the message to show.
export async function loadMoreFeed() {
  const { data } = feedResource.get();
  if (!data?.next) return;
  const page = await load(data.next);
  feedResource.set({ entries: [...data.entries, ...page.entries], next: page.next });
}

// The kinds of update the Show menu picks from, in its order.
export const FEED_KINDS = [
  { key: 'edits', label: 'Edits' },
  { key: 'comments', label: 'Comments' },
  { key: 'motds', label: 'MOTDs' },
  { key: 'shops', label: 'New and closed shops' },
];
export const ALL_KINDS = FEED_KINDS.map((k) => k.key);

export function kindOf(entry) {
  if (entry.kind === 'comment') return 'comments';
  const { action } = entry.change;
  if (action === 'motd') return 'motds';
  if (action === 'open' || action === 'vacate') return 'shops';
  return 'edits';
}

export const entryKey = (entry) => `${entry.kind}:${entry.change?.id ?? entry.comment.id}`;

const GROUP_MS = 48 * 60 * 60 * 1000;

// The feed as groups: one plot's entries within 48 hours of its newest one,
// newest group first. Only `kinds`, and only plots in `plotIds` (the search
// and filters; null for all).
export function groupFeed(entries, kinds, plotIds) {
  const groups = [];
  const open = new Map(); // plot id -> its latest group
  for (const entry of entries) {
    if (!kinds.includes(kindOf(entry))) continue;
    if (plotIds && !plotIds.has(entry.plot_id)) continue;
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
