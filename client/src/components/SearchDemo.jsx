import { useState } from 'react';
import { Search } from 'lucide-react';
import { m } from 'motion/react';
import AutoHeight from './AutoHeight';
import { PlotCard } from './PlotCards';
import { filterMatches } from '../lib/filters';
import { displayName, isReportedActive } from '../lib/plots';
import { plotsResource, tagsResource, useResource } from '../lib/resource';
import { tagsForQuery } from '../lib/tagSuggestions';
import './TagChips.css';
import './SearchDemo.css';

// Misspelled searches the demo can show (12/28, the user's picks; the first
// plays first). Each one finds its tag through the real tag suggestions
// (tagsForQuery), so the demo only shows what the search bar really does.
const EXAMPLES = ['dimenean', 'phrrys', 'white', 'arrara']; // white: a zone's color finds its dungeon
const RESULT_COUNT = 2; // 3 made the demo twice as tall as its text

// The timeline, in seconds from a click: the space opens with skeleton
// cards (OPEN), the letters type one by one, then the "Filter by tag:" line,
// the tag is picked, and the shops replace the skeletons. Under 5 seconds,
// and only when asked, so it needs no pause button (WCAG 2.2.2).
const OPEN = 0.35;
const LETTER = 0.13;
const typeStart = OPEN + 0.25;
function timeline(length) {
  const tags = typeStart + length * LETTER + 0.4;
  return { tags, pick: tags + 0.7, results: tags + 1.2 };
}

// The match box is cut to 2 lines here (SearchDemo.css), so the text before
// the match is cut to about 30 letters, at a word, to keep the match in view.
const LEAD = 30;
function shortLead(snippet) {
  if (!snippet || snippet.before.length <= LEAD) return snippet;
  const tail = snippet.before.slice(-LEAD);
  return { ...snippet, before: `…${tail.slice(tail.indexOf(' ') + 1)}` };
}

// What an example finds: its best tag, the first few shops with it (Active
// ones first, then by name), and each one's match box, worked out like the
// real list's tag filter (filterMatches: where the tag shows up in the
// shop's text). null until the data has loaded, or if the tag has gone.
function findExample(query, plots, catalog) {
  if (!catalog) return null;
  const { tag, term } = tagsForQuery(query, catalog.tags)[0] ?? {};
  if (!tag) return null;
  const shops = plots
    .filter((p) => p.shop?.tags?.some((t) => t.id === tag.id))
    .sort((a, b) => isReportedActive(b) - isReportedActive(a) || displayName(a.shop).localeCompare(displayName(b.shop)))
    .slice(0, RESULT_COUNT);
  if (!shops.length) return null;
  const matches = filterMatches(shops, [{ id: 'demo', type: 'tags', mode: 'any', tagIds: [tag.id] }]);
  return { tag, term, shops, matches };
}

// The search demo on the lander (12/28): pick an example and it plays. The
// space below the search box opens (pushing the page down smoothly) with
// skeleton cards, the misspelled search types itself, the tag it suggests
// gets picked, and the shops with that tag replace the skeletons. Each part
// is in the page from the start of a run (screen readers get it whole; CSS
// only hides it until its turn).
function SearchDemo() {
  const plots = useResource(plotsResource).data;
  const catalog = useResource(tagsResource).data;
  // query: the example playing (null until one is picked). run: bumped by
  // each click, so picking the same example replays it (a new key remounts
  // its parts, which restarts their CSS animations).
  const [shown, setShown] = useState({ query: null, run: 0 });

  const found = Object.fromEntries(EXAMPLES.map((q) => [q, findExample(q, plots, catalog)]));
  const examples = EXAMPLES.filter((q) => found[q]);
  if (!examples.length) return null;
  const query = examples.includes(shown.query) ? shown.query : null;
  const result = query && found[query];
  const t = query && timeline(query.length);
  const run = `${query}-${shown.run}`;

  return (
    <div className="search-demo">
      <div className="search-demo__try">
        {/* A pointer into the chips (12/28: in place of a "demo:" label). */}
        <span className="search-demo__arrow" aria-hidden="true">&gt;</span>
        <ul aria-label="Example searches">
          {examples.map((q) => (
            <li key={q}>
              <m.button type="button" aria-pressed={q === query} whileTap={{ scale: 0.95 }}
                onClick={() => setShown((s) => ({ query: q, run: s.run + 1 }))}>
                {/* The gold border: one element (layoutId) that slides from
                    chip to chip as the pick changes. */}
                {q === query && <m.span layoutId="search-demo-pick" className="search-demo__pick" aria-hidden="true"
                  transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                {/* The "?" (12/28) is only on the chip; the demo types the word. */}
                {q}<span className="search-demo__ask" aria-hidden="true">?</span>
              </m.button>
            </li>
          ))}
        </ul>
      </div>
      <div className="search-demo__box">
        <Search size={18} aria-hidden="true" />
        {query && (
          <span key={run}>
            <span className="visually-hidden">{query}</span>
            <span className="search-demo__typed" aria-hidden="true">
              {[...query].map((letter, i) => (
                <span key={i} style={{ '--delay': `${typeStart + i * LETTER}s` }}>{letter}</span>
              ))}
            </span>
          </span>
        )}
      </div>
      {/* Read out when a run starts. The space opens on the first pick, then
          follows each example's height (AutoHeight), moving the page below
          smoothly; the parts inside replay. */}
      <div aria-live="polite">
        {result && (
          <AutoHeight from0>
            <div key={run} className="search-demo__stage"
              style={{ '--t-tags': `${t.tags}s`, '--t-pick': `${t.pick}s`, '--t-results': `${t.results}s` }}>
              <div className="search-demo__tags">
                <span className="search-demo__label">Filter by tag:</span>
                <span
                  className={`tag-chip search-demo__chip${result.tag.color ? '' : ' tag-chip--plain'}`}
                  style={result.tag.color ? { '--tag-color': result.tag.color } : undefined}
                >
                  + {result.tag.name}
                  {/* The alias it matched, as on the real chip ("White"). */}
                  {result.term !== result.tag.name && <span className="search-demo__alias">{result.term}</span>}
                </span>
              </div>
              {/* The real cards, as pictures (preview: nothing opens). The
                  match box: where the tag is in the shop's text, else its
                  About, like the list with a tag filter on. */}
              <ul className="plot-cards search-demo__results">
                {result.shops.map((plot) => {
                  const { ids, context } = result.matches[plot.id];
                  return (
                    <PlotCard key={plot.id} plot={plot} preview starred={false} context={shortLead(context)}
                      about={context ? null : plot.shop.description} filterTags={ids} />
                  );
                })}
              </ul>
            </div>
          </AutoHeight>
        )}
      </div>
    </div>
  );
}

export default SearchDemo;
