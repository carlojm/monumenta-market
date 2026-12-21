// What's new (7.33): the market's saved changes and comments from the last
// 90 days (GET /api/feed), newest first. The server narrows it to the plots
// the search and filters show and the kinds the Show menu picks, so each
// page is 50 of those. One resource per choice (like each plot's details):
// it loads when the feed first shows it; "Load more" adds the next page.

import { UNDO, what } from './history';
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
const BULK_MS = 60 * 60 * 1000;
const BULK_MIN = 5;

// Which category an entry counts under (the Show menu's kinds).
export function kindOf(entry) {
  if (entry.kind === 'comment') return 'comments';
  const { action } = entry.change;
  if (action === 'motd') return 'motds';
  if (action === 'open' || action === 'vacate') return 'shops';
  return 'edits';
}

// Edits that could be part of a bulk run: one person's, the same change
// ("edited icon") and note, not an undo.
function bulkKey(entry) {
  const c = entry.change;
  if (entry.kind !== 'change' || c.action !== 'edit' || !c.author || (c.summary && UNDO.test(c.summary))) return null;
  return `${c.author}|${what(c)}|${c.summary ?? ''}`;
}

// The feed as items, newest first:
//   { type: 'bulk', ... }   one person's same edit at BULK_MIN or more plots
//                           within an hour (the head check, auto-tagging)
//   { type: 'group', ... }  one plot's other entries within 48 hours of its
//                           newest one
export function buildFeed(entries) {
  // Runs of the same edit, each within an hour of its newest.
  const runs = new Map(); // bulk key -> its latest run
  const allRuns = [];
  for (const entry of entries) {
    const key = bulkKey(entry);
    if (!key) continue;
    const at = parseUtc(entry.at).getTime();
    const run = runs.get(key);
    if (run && run.newest - at <= BULK_MS) run.entries.push(entry);
    else {
      const fresh = { newest: at, entries: [entry] };
      runs.set(key, fresh);
      allRuns.push(fresh);
    }
  }
  const inBulk = new Set();
  const items = [];
  for (const run of allRuns) {
    const plotIds = [...new Set(run.entries.map((e) => e.plot_id))];
    if (plotIds.length < BULK_MIN) continue;
    run.entries.forEach((e) => inBulk.add(e));
    const first = run.entries[0];
    items.push({ type: 'bulk', key: `bulk:${entryKey(first)}`, newest: run.newest, at: first.at, change: first.change, plotIds });
  }

  const open = new Map(); // plot id -> its latest group
  for (const entry of entries) {
    if (inBulk.has(entry)) continue;
    const at = parseUtc(entry.at).getTime();
    const group = open.get(entry.plot_id);
    if (group && group.newest - at <= GROUP_MS) {
      group.entries.push(entry);
    } else {
      const fresh = { type: 'group', key: entryKey(entry), plotId: entry.plot_id, at: entry.at, newest: at, entries: [entry] };
      items.push(fresh);
      open.set(entry.plot_id, fresh);
    }
  }
  return items.sort((a, b) => b.newest - a.newest);
}
