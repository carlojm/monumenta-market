// Filters on the plot list. A plot has to pass every filter (AND). Kinds:
//   { type: 'tags', mode, tagIds }  "any" is OR, "all" is AND, "none" leaves out
//                                   plots with any of the tags
//   { type: 'status', mode, values } the latest report's parts (STATUS_OPTIONS):
//                                   "any" keeps plots with any of them, "all"
//                                   only those with every one (Active and
//                                   Locked), "none" leaves them out
//   { type: 'zone', mode, values }  zone names, or every guild or personal
//                                   zone (ZONE_GROUPS); "any" keeps plots in
//                                   any of them, "none" leaves those out
//   Quick filters (QUICK_FILTERS), on as soon as they're added:
//   { type: 'active' }              only shops whose status is active
//   { type: 'unlocked' }            only shops whose status is unlocked
//   { type: 'occupied' }            hides vacant plots (no shop)
//   { type: 'starred' }             only the shops starred in this browser
// A filter with nothing chosen yet doesn't filter anything.

import { ACTIVITY_LABELS } from './plots';
import { textSnippet } from './search';
import { findTerm } from './tagSuggestions';

export const FILTER_TYPES = [
  { type: 'tags', label: 'Tags' },
  { type: 'status', label: 'Status' },
  { type: 'zone', label: 'Zone' },
];

export const TAG_MODES = [
  { key: 'any', label: 'Has any of' },
  { key: 'all', label: 'Has all of' },
  { key: 'none', label: 'Has none of' },
];

export const STATUS_MODES = [
  { key: 'any', label: 'Is any of' },
  { key: 'all', label: 'Is all of' },
  { key: 'none', label: 'Is none of' },
];

export const ZONE_MODES = [
  { key: 'any', label: 'Is any of' },
  { key: 'none', label: 'Is none of' },
];

// Choices above the zone names that stand for a whole kind of zone.
export const ZONE_GROUPS = [
  { key: '@guild', label: 'Any guild zone', test: (plot) => plot.is_guild },
  { key: '@personal', label: 'Any personal zone', test: (plot) => !plot.is_guild },
];

// The menu's one-tap filters, most useful first. `menu` is the menu item;
// `chip`, the chip it adds.
export const QUICK_FILTERS = [
  { type: 'active', menu: 'Only active shops', chip: 'Only active shops' },
  { type: 'unlocked', menu: 'Only unlocked shops', chip: 'Only unlocked shops' },
  { type: 'occupied', menu: 'Hide vacant plots', chip: 'Vacant plots hidden' },
  { type: 'starred', menu: 'Only starred shops', chip: 'Only starred shops' },
];

// The status filter's choices (12/24), in groups: the activity, the lock,
// then plots with no shop and shops nobody has reported on.
export const STATUS_GROUPS = [
  ['active', 'inactive', 'wip', 'unclear'].map((key) => ({ key, label: ACTIVITY_LABELS[key] })),
  [{ key: 'unlocked', label: 'Unlocked' }, { key: 'locked', label: 'Locked' }],
  [{ key: 'vacant', label: 'Vacant' }, { key: 'unreported', label: 'Not reported' }],
];
export const STATUS_OPTIONS = STATUS_GROUPS.flat();

// A plot's parts, as STATUS_OPTIONS keys: "vacant" for no shop (or an old
// vacant report), "unreported" for a shop with no report, otherwise its
// latest report's activity and lock.
function statusParts(plot) {
  if (!plot.shop) return ['vacant'];
  const r = plot.latest_report;
  if (!r) return ['unreported'];
  return [r.activity, r.lock].filter(Boolean);
}

let nextId = 1;
export function newFilter(type) {
  const id = nextId++;
  if (type === 'tags') return { id, type, mode: 'any', tagIds: [] };
  if (type === 'zone' || type === 'status') return { id, type, mode: 'any', values: [] };
  if (!hasChoices(type)) return { id, type };
  return { id, type, values: [] };
}

// Quick filters are on as soon as they're added.
export const hasChoices = (type) => !QUICK_FILTERS.some((q) => q.type === type);

// Whether a plot is in a zone filter's choice (a zone name or a ZONE_GROUPS key).
const inZone = (plot, value) => ZONE_GROUPS.find((g) => g.key === value)?.test(plot) ?? plot.zone === value;

export function isActive(filter) {
  if (filter.type === 'tags') return filter.tagIds.length > 0;
  if (!hasChoices(filter.type)) return true;
  return filter.values.length > 0;
}

function passes(plot, filter, starred) {
  if (!isActive(filter)) return true;
  switch (filter.type) {
    case 'status': {
      const parts = statusParts(plot);
      if (filter.mode === 'all') return filter.values.every((v) => parts.includes(v));
      const any = filter.values.some((v) => parts.includes(v));
      return filter.mode === 'none' ? !any : any;
    }
    case 'zone': {
      const any = filter.values.some((v) => inZone(plot, v));
      return filter.mode === 'none' ? !any : any;
    }
    case 'active': return !!plot.shop && plot.latest_report?.activity === 'active';
    case 'unlocked': return !!plot.shop && plot.latest_report?.lock === 'unlocked';
    case 'occupied': return !!plot.shop;
    case 'starred': return starred.has(plot.id);
    default: {
      const has = new Set((plot.shop?.tags ?? []).map((t) => t.id));
      if (filter.mode === 'all') return filter.tagIds.every((id) => has.has(id));
      const any = filter.tagIds.some((id) => has.has(id));
      return filter.mode === 'none' ? !any : any;
    }
  }
}

// `starred`: the starred plot ids (lib/favorites.js), for "Only starred".
export function filterPlots(plots, filters, starred = new Set()) {
  if (!filters.some(isActive)) return plots;
  return plots.filter((plot) => filters.every((f) => passes(plot, f, starred)));
}

// Fields checked for a matched tag's words, in order.
const CONTEXT_FIELDS = ['stock', 'description', 'comment_text'];

// The first place one of `tags` shows up in the shop's text, as a snippet.
function tagContext(shop, tags) {
  for (const key of CONTEXT_FIELDS) {
    const hits = tags.map((t) => findTerm(shop[key], t)).filter(Boolean);
    if (!hits.length) continue;
    const first = hits.reduce((a, b) => (b.start < a.start ? b : a));
    return textSnippet(key, shop[key], first.start, first.end);
  }
  return null;
}

// For the match box under each card: plot id -> { ids, context }, the ids of
// the shop's tags that an "any" or "all" tag filter asked for (a Set), and
// where they show up in its text (or null). null when no such filter is on
// ("none" filters have nothing to show).
export function filterMatches(plots, filters) {
  const wanted = new Set(filters
    .filter((f) => f.type === 'tags' && isActive(f) && f.mode !== 'none')
    .flatMap((f) => f.tagIds));
  if (wanted.size === 0) return null;
  return Object.fromEntries(plots.map((p) => {
    const tags = (p.shop?.tags ?? []).filter((t) => wanted.has(t.id));
    return [p.id, { ids: new Set(tags.map((t) => t.id)), context: tags.length ? tagContext(p.shop, tags) : null }];
  }));
}

const listNames = (names) => names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '');

const zoneLabel = (value) => ZONE_GROUPS.find((g) => g.key === value)?.label ?? value;

// "Tags: has any of Rental, Stonk Market +2", "Status: Active, Locked",
// "Status: all of Active, Locked", "Status: not WIP", "Zone: White",
// "Zone: not Ephemeral"
export function filterLabel(filter, catalog) {
  const { label } = FILTER_TYPES.find((t) => t.type === filter.type) ?? {};
  const quick = QUICK_FILTERS.find((q) => q.type === filter.type);
  if (quick) return quick.chip;
  if (!isActive(filter)) return `${label}: choose…`;
  if (filter.type === 'status') {
    const names = listNames(filter.values.map((v) => STATUS_OPTIONS.find((o) => o.key === v).label));
    return `Status: ${{ any: '', all: 'all of ', none: 'not ' }[filter.mode]}${names}`;
  }
  if (filter.type === 'zone') {
    return `Zone: ${filter.mode === 'none' ? 'not ' : ''}${listNames(filter.values.map(zoneLabel))}`;
  }
  const names = filter.tagIds.map((id) => catalog?.tags.find((t) => t.id === id)?.name).filter(Boolean);
  const mode = TAG_MODES.find((m) => m.key === filter.mode).label.toLowerCase();
  return `Tags: ${mode} ${listNames(names)}`;
}
