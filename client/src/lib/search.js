import Fuse from 'fuse.js';

// Weights rank what a shop *sells* above what it's called, and both above where
// it is, so "shifting" finds shops selling Shifting items before the shops in
// the Shifting zone.
// How loose a match may be (0 exact, 1 anything). Shared with the tag
// suggestions (tagSuggestions.js), so both forgive the same typos.
export const FUZZY_THRESHOLD = 0.35;

const FUSE_OPTIONS = {
  keys: [
    { name: 'tag_terms', weight: 3 },
    { name: 'stock', weight: 3 },
    { name: 'description', weight: 3 },
    { name: 'motd', weight: 2 },
    { name: 'comment_text', weight: 2 },
    { name: 'shop_name', weight: 1.5 },
    { name: 'guild_name', weight: 1.5 },
    { name: 'owner', weight: 1.5 },
    { name: 'palette', weight: 1 },
    { name: 'id', weight: 0.5 },
    { name: 'zone', weight: 0.3 },
  ],
  threshold: FUZZY_THRESHOLD,
  ignoreLocation: true,
  // By default Fuse favors matches in short fields, which made a 1-word zone
  // name outrank the same word in a long description.
  ignoreFieldNorm: true,
  includeMatches: true,
};

const FIELD_LABELS = {
  owner: 'Owner',
  shop_name: 'Shop name',
  guild_name: 'Guild',
  zone: 'Zone',
  id: 'Plot',
  description: 'About',
  stock: 'Keywords',
  palette: 'Appearance',
  comment_text: 'Comments',
  motd: 'MOTD',
};

// Which field the match box shows when several matched: the About text
// first, since a sentence says the most about why a shop matched; then
// Keywords. Tags come third for ranking; for the box, a matched tag is a
// chip instead (PlotCards.jsx), so its text snippet skips tags.
const FIELD_PRIORITY = ['description', 'stock', 'motd', 'tag_terms', 'comment_text', 'palette', 'shop_name', 'guild_name', 'owner', 'id', 'zone'];
const TEXT_FIELDS = FIELD_PRIORITY.filter((key) => key !== 'tag_terms');

// Fuse's loose match, in the best text field.
function looseSnippet(matches) {
  const match = (matches ?? []).filter((m) => m.key !== 'tag_terms' && m.indices?.length)
    .sort((a, b) => FIELD_PRIORITY.indexOf(a.key) - FIELD_PRIORITY.indexOf(b.key))[0];
  if (!match) return null;
  const [start, end] = match.indices[0];
  return textSnippet(match.key, match.value, start, end + 1);
}

// The text around value[start, end), for the match box under a card (7.32):
// more after the match than before, so the match stays in the box's first
// lines (it shows 4).
export function textSnippet(key, value, start, end) {
  const snippetStart = Math.max(0, start - 80);
  const snippetEnd = Math.min(value.length, end + 240);
  return {
    field: FIELD_LABELS[key] || key,
    before: (snippetStart > 0 ? '…' : '') + value.slice(snippetStart, start),
    highlight: value.slice(start, end),
    after: value.slice(end, snippetEnd) + (snippetEnd < value.length ? '…' : ''),
  };
}

// Flattens a plot and its current shop into one searchable record. Tag names
// and aliases are one list (tag_terms); tag_term_ids says which tag each
// entry belongs to, so an alias match ("white") marks its tag.
function toSearchRecord(plot) {
  const tags = plot.shop?.tags ?? [];
  const terms = tags.flatMap((t) => [t.name, ...t.aliases].map((term) => [term, t.id]));
  // Plot id last: the shop has its own numeric id that must not win.
  return {
    ...(plot.shop || {}),
    tag_terms: terms.map(([term]) => term),
    tag_term_ids: terms.map(([, id]) => id),
    id: plot.id,
    zone: plot.zone,
  };
}

// The search index for a list of plots. Building it is the slow part, so
// it's made once per list (App keeps it in a useMemo), not per keystroke.
export const createSearchIndex = (plots) => new Fuse(plots.map(toSearchRecord), FUSE_OPTIONS);

// --- Exact words first (4.4) ---
// Fuse matches loosely ("lime" finds "slime", "fish" finds "Refurbished").
// Its results are then ranked by how each word of the search sits in the
// shop's text: as a whole word (0), at the start of a word (1, "fish" in
// "fishing"), or only loosely (2). Fuse's order is kept within each tier.

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NOT_WORD = '[^\\p{L}\\p{N}]';

// Where `word` is in the record, best tier first, fields in FIELD_PRIORITY
// order (or only `keys`): { tier, key, value, start, end, refIndex } or null.
function findWord(record, word, keys = FIELD_PRIORITY) {
  const whole = new RegExp(`(^|${NOT_WORD})(${escape(word)})(?=$|${NOT_WORD})`, 'iu');
  const start = new RegExp(`(^|${NOT_WORD})(${escape(word)})`, 'iu');
  for (const [tier, pattern] of [[0, whole], [1, start]]) {
    for (const key of keys) {
      const values = key === 'tag_terms' ? record.tag_terms : [record[key]];
      for (const [refIndex, value] of values.entries()) {
        if (typeof value !== 'string') continue;
        const m = pattern.exec(value);
        if (m) {
          const at = m.index + m[1].length;
          return { tier, key, value, start: at, end: at + word.length, refIndex };
        }
      }
    }
  }
  return null;
}

// The tier of the worst-placed word, and where the first word is. A search
// of several words found together, as typed, beats them all (tier -1), and
// the snippet shows that spot.
function exactness(record, words) {
  if (words.length > 1) {
    const phrase = findWord(record, words.join(' '));
    if (phrase) return { tier: -1, first: phrase };
  }
  let tier = 0;
  let first = null;
  for (const word of words) {
    const found = findWord(record, word);
    tier = Math.max(tier, found ? found.tier : 2);
    first ??= found;
  }
  return { tier, first };
}

// The shop's tags the search found: the words as typed together, or any one
// word, at the start of a word in a tag's name or alias ("pot" finds
// Potions). If none, Fuse's looser tag matches (a typo).
function tagHits(record, words, matches) {
  const patterns = [...new Set([words.join(' '), ...words])].map((w) => new RegExp(`(^|${NOT_WORD})${escape(w)}`, 'iu'));
  const ids = new Set(record.tag_term_ids.filter((id, i) => patterns.some((p) => p.test(record.tag_terms[i]))));
  if (ids.size === 0) {
    for (const m of matches ?? []) if (m.key === 'tag_terms') ids.add(record.tag_term_ids[m.refIndex]);
  }
  return ids;
}

// Where the search is in the shop's text: the words together, else the
// first word found. If only tags have it, no snippet (the tags show as
// chips); else Fuse's loose match.
function snippetFor(record, words, matches, tags) {
  const found = (words.length > 1 && findWord(record, words.join(' '), TEXT_FIELDS))
    || words.map((w) => findWord(record, w, TEXT_FIELDS)).find(Boolean);
  if (found) return textSnippet(found.key, found.value, found.start, found.end);
  return tags.size ? null : looseSnippet(matches);
}

// { matchedIds: Set, orderedIds: string[], snippets: Record<plotId, snippet | null>,
//   tagIds: Record<plotId, Set of the shop's tag ids it found> } | null
export function getSearchResults(index, query) {
  if (!query.trim()) return null;
  const words = query.trim().split(/\s+/);
  const ranked = index.search(query).map((r, order) => ({ r, order, ...exactness(r.item, words) }))
    .sort((a, b) => a.tier - b.tier || a.order - b.order);

  const orderedIds = ranked.map(({ r }) => r.item.id);
  const snippets = {};
  const tagIds = {};
  for (const { r } of ranked) {
    tagIds[r.item.id] = tagHits(r.item, words, r.matches);
    snippets[r.item.id] = snippetFor(r.item, words, r.matches, tagIds[r.item.id]);
  }

  return { matchedIds: new Set(orderedIds), orderedIds, snippets, tagIds };
}
