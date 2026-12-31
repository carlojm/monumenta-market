// Search links (1/1): a link to the market that opens a search, so anyone
// (or another site, like STS) can share the same results.
//
//   /market?q=pulsating+gold                     the search box
//   /market?tag=Region+1+Equipment&tag=Exchange  a Tags filter
//   &match=any | all | none                      its mode (any by default)
//   &layout=list | both | map                    the layout, for this visit
//
// Tags go by name (any case) or by id. Values are URL-encoded like any link
// (encodeURIComponent): an apostrophe can stay as it is, but "&" must be %26.
import { TAG_MODES } from './filters';
import { LAYOUTS } from './layout';

const MATCHES = TAG_MODES.map((m) => m.key);

// What a link asks for. `search`: the address's query string.
export function readSearchLink(search) {
  const params = new URLSearchParams(search);
  const match = params.get('match');
  const layout = params.get('layout');
  return {
    q: params.get('q')?.trim() ?? '',
    tags: params.getAll('tag').map((t) => t.trim()).filter(Boolean),
    match: MATCHES.includes(match) ? match : 'any',
    layout: LAYOUTS.includes(layout) ? layout : null,
  };
}

// The tag ids for a link's tags (names or ids), in the link's order; ones
// the catalog doesn't have are left out.
export function tagIdsFor(tags, catalog) {
  const ids = tags.map((t) => {
    const lower = t.toLowerCase();
    return catalog.tags.find((tag) => String(tag.id) === t || tag.name.toLowerCase() === lower)?.id;
  });
  return [...new Set(ids.filter((id) => id !== undefined))];
}

// The link for a search as it stands: "?q=...&tag=...", or "" for none.
// Only the text and the first Tags filter have a link form so far; the
// other filters (status, zone, the quick ones) stay out. Tags go by name,
// so the address reads plainly. null until the tag list is there to name
// them.
export function writeSearchLink(text, filters, catalog) {
  const params = new URLSearchParams();
  if (text.trim()) params.set('q', text.trim());
  const tags = filters.find((f) => f.type === 'tags' && f.tagIds.length);
  if (tags) {
    if (!catalog) return null;
    tags.tagIds.forEach((id) => {
      const name = catalog.tags.find((t) => t.id === id)?.name;
      if (name) params.append('tag', name);
    });
    if (tags.mode !== 'any') params.set('match', tags.mode);
  }
  const search = params.toString();
  return search ? `?${search}` : '';
}
