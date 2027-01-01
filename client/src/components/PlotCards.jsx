import { Megaphone, Star } from 'lucide-react';
import { memo, useCallback, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cardNames as names } from '../lib/plots';
import { rollIn } from '../lib/rollIn';
import { timeAgo } from '../lib/reports';
import Sparkles, { SparkleBurst } from './Sparkles';
import StatusLabel from './StatusLabel';
import { shortDuration } from '../lib/visits';
import './PlotCards.css';
import './TagChips.css';


// A card's body; a burst area for a supporter (Sparkles.jsx). TrafficList
// uses it too.
export function CardBody({ burst, children }) {
  return burst
    ? <SparkleBurst small className="plot-card__body">{children}</SparkleBurst>
    : <div className="plot-card__body">{children}</div>;
}

function Snippet({ snippet }) {
  return (
    <p className="plot-card__line">
      <span className="plot-card__field">{snippet.field}: </span>
      {snippet.before}
      <mark>{snippet.highlight}</mark>
      {snippet.after}
    </p>
  );
}

// The tags in the match box: the shop's categories (what kind of shop it
// is), and the stock tags the search or a tag filter found, marked.
function boxTags(shop, found) {
  return (shop?.tags ?? []).filter((t) => t.kind === 'category' || found.has(t.id))
    .map((t) => ({ ...t, found: found.has(t.id) }));
}

// One shop. The name is the button that opens it; its ::after covers the
// whole card and the match box under it, so a click anywhere opens it while
// the keyboard and screen readers get one stop per shop. A starred shop gets
// a star in the corner; it's only a sign (unstar from the shop's page).
// `searchTags` / `filterTags`: the shop's tag ids the search / a tag filter
// found (Sets), or null when there's no search / filter. The box shows when
// either is on.
// `preview` (12/28, the lander's search demo): a picture of a card, so the
// name is plain text, not a button, nothing opens, and no status.
// memo: while searching, a card whose props didn't change isn't redrawn.
// MOTDs longer than this (of 40) get the smaller size.
const MOTD_SMALL_AFTER = 24;

const EMPTY = new Set(); // one shared empty set, so cards keep equal props

// A leaderboard card's numbers (12/24), in fixed-width columns so they line
// up down the list: visitors in the period it's ranked by (labelled with the
// period), the time spent then, and (30 days) the last 24 hours' visitors.
// `by`: 'day', 'recent' or 'total'. Nothing for a plot nobody has visited
// (it's at the bottom of the board).
function VisitStats({ visits: v, by }) {
  if (!v) return null;
  const stats = {
    day: [['24h', v.day], ['Time', shortDuration(v.day_seconds)]],
    recent: [['30 days', v.recent], ['Time', shortDuration(v.recent_seconds)], ['24h', v.day]],
    total: [['All time', v.total], ['Time', shortDuration(v.total_seconds)]],
  }[by];
  return (
    <dl className="plot-card__stats">
      {stats.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{typeof value === 'number' ? value.toLocaleString('en') : value}</dd>
        </div>
      ))}
    </dl>
  );
}

// "Lime, plot 1" (sorted by Zone and plot, 12/24): the plot's number is the
// end of its id.
const placeLine = (plot) => `${plot.zone}, plot ${plot.id.split('-').at(-1)}`;

export const PlotCard = memo(function PlotCard({ plot, dimmed, starred, snippet, context, about, searchTags, filterTags, board, rank,
  showPlace, onSelectPlot, preview }) {
  const { shop, latest_report: report } = plot;
  const { title, owner } = names(shop);
  const listing = !dimmed && (searchTags || filterTags);
  const tags = listing ? boxTags(shop, new Set([...(searchTags ?? []), ...(filterTags ?? [])])) : [];
  const hasMatch = snippet || context || about || tags.length > 0;
  // The name and owner. data-plot-id: the page puts focus back here after
  // the card closes (App.jsx).
  const titleLine = (
    <p className="plot-card__title">
      {preview ? <span className="plot-card__open">{title}</span> : (
        <button type="button" className="plot-card__open" data-plot-id={plot.id} onClick={() => onSelectPlot(plot)}>
          {title}
          {shop && starred && <span className="visually-hidden">, starred</span>}
        </button>
      )}
      {owner && <span className="plot-card__owner">{owner}</span>}
    </p>
  );
  return (
    <li className={`plot-card${dimmed ? ' plot-card--dimmed' : ''}${shop ? '' : ' plot-card--vacant'}${board ? ' plot-card--board' : ''}${preview ? ' plot-card--preview' : ''}`}>
      {shop && starred && <Star className="plot-card__star" size={18} aria-hidden="true" fill="currentColor" />}
      {/* Its place on the leaderboard (12/24): a badge on the top edge, beside
          where the star goes. Read first, before the name. */}
      {board && rank && <span className="plot-card__rank"><span className="visually-hidden">Rank </span>#{rank}</span>}
      {/* A supporter's card: more sparkles burst over it when the pointer
          comes on (Sparkles.jsx). */}
      <CardBody burst={!!shop?.supporter}>
        <div className="plot-card__row">
          {/* Beside the name, so screen readers skip it (alt=""). A supporter's
              sparkles (Sparkles.jsx) go around it, or the name without one. */}
          {shop?.icon && (shop.supporter ? (
            <Sparkles small className="plot-card__icon-host">
              <img className="plot-card__icon" src={shop.icon} alt="" width={40} height={40} loading="lazy" />
            </Sparkles>
          ) : <img className="plot-card__icon" src={shop.icon} alt="" width={40} height={40} loading="lazy" />)}
          <div className="plot-card__names">
            {/* A supporter with no icon: sparkles around the name's line (the
                name's button clips what's outside it). */}
            {shop?.supporter && !shop.icon ? <Sparkles small start as="div">{titleLine}</Sparkles> : titleLine}
            {/* The MOTD (7.31) while it shows, under the name, after a small
                megaphone (1/1: no quotes or time). No label: the page has one. A
                longer one is a step smaller, so more of them fit on one line. */}
            {shop?.motd && (
              <p className={`plot-card__motd${shop.motd.length > MOTD_SMALL_AFTER ? ' plot-card__motd--long' : ''}`}>
                <Megaphone size={14} aria-hidden="true" className="plot-card__motd-icon" />
                <span>{shop.motd}</span>
              </p>
            )}
          </div>
          {/* A leaderboard (12/24): its numbers in place of the status. */}
          {/* Not in a preview: the status is noise there (12/28). */}
          {preview ? null : board ? <VisitStats visits={plot.visits} by={board.by} /> : ((shop && (report || shop.last_edit_at)) || showPlace) && (
            <div className="plot-card__status">
              {shop && report && (
                <p><StatusLabel report={report} /> <span className="plot-card__age">{timeAgo(report.created_at)}</span></p>
              )}
              {/* Sorted by Zone and plot (12/24): where it is, in place of the last edit. */}
              {showPlace ? <p className="plot-card__age">{placeLine(plot)}</p>
                : shop?.last_edit_at && <p className="plot-card__age">Edited {timeAgo(shop.last_edit_at)}</p>}
            </div>
          )}
        </div>
      </CardBody>
      {hasMatch && (
        <div className="plot-card__match">
          {snippet && <Snippet snippet={snippet} />}
          {context && <Snippet snippet={context} />}
          {/* Cut to 3 lines by CSS only, so the whole text is still there for
              Find in page and screen readers. */}
          {about && <p className="plot-card__line plot-card__about">{about}</p>}
          {tags.length > 0 && (
            <ul className="tag-chips plot-card__tags" aria-label="Tags">
              {tags.map((t) => (
                <li key={t.id} className={`tag-chip${t.color ? '' : ' tag-chip--plain'}${t.found ? ' plot-card__tag--found' : ''}`}
                  style={t.color ? { '--tag-color': t.color } : undefined}>
                  {t.name}
                  {t.found && <span className="visually-hidden"> (matches)</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
});

// The list of shops as cards (7.30). `rows` arrive already sorted (see
// lib/sort.js). Under each card, a match box says why it's in the list:
// - searching: where the text matched (`searchResults.snippets`);
// - a tag filter alone: where its tags appear in the shop's text
//   (`tagMatches`), or the About when they don't (cut to 3 lines);
// - either way, the shop's category tags and any tags found, marked;
// - neither: no box.
// `starred`: the starred plot ids (starred from the shop's page).
// The first BATCH_ROWS rows of cards, then "Show more" (12/31, was Show
// all) for as many again each time: 15, 30 or 45 cards as the list has 1,
// 2 or 3 columns. The count shown (`shownCount`) lives in App: on desktop,
// opening a card moves this list under the map (a new copy, one column
// wide), and it must keep every card shown there.
const BATCH_ROWS = 15;
const columnsOf = (list) => getComputedStyle(list).gridTemplateColumns.split(' ').length;

// `board`: while sorted by a visit leaderboard, { by: 'recent' | 'total',
// ranks: plot id -> place }; null otherwise.
// `showPlace`: sorted by Zone and plot, so each card says where it is.
function PlotCards({ rows, shownCount, onShowMore, searchResults, tagMatches, tagFiltering, starred, board, showPlace, onSelectPlot }) {
  const listRef = useRef(null);
  // How many columns the cards are in (PlotCards.css), for the batch size.
  const [columns, setColumns] = useState(1);
  // The list itself, for Show more's focus, its columns (a ResizeObserver,
  // as its width changes), and its roll-in (lib/rollIn.js). A layout switch
  // (App) asks for the columns at once: its view transition pictures the
  // new layout before the observer reports, and Both to List showed Both's
  // 15 cards in 3 columns, then jumped to 45 as it ended.
  const attachList = useCallback((list) => {
    listRef.current = list;
    const stop = rollIn(list);
    const measure = () => setColumns(columnsOf(list));
    const measureNow = () => flushSync(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    document.addEventListener('layoutswitch', measureNow);
    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener('layoutswitch', measureNow);
      listRef.current = null;
    };
  }, []);
  const batch = BATCH_ROWS * columns;
  const shown = rows.slice(0, Math.max(shownCount, batch));
  // Focus moves to the first card that wasn't there before, so keyboard and
  // screen reader users carry on from where they were. flushSync draws the
  // new cards first, so there's a card to focus.
  const showMore = () => {
    const from = shown.length;
    flushSync(() => onShowMore(from + batch));
    listRef.current?.children[from]?.querySelector('.plot-card__open')?.focus();
  };
  return (
    <>
      <ul className="plot-cards" aria-label="Shops" ref={attachList}>
        {shown.map((plot) => {
          const snippet = searchResults?.snippets[plot.id];
          const tagMatch = tagMatches?.[plot.id];
          const context = snippet ? null : tagMatch?.context;
          const about = tagFiltering && !searchResults && !context ? plot.shop?.description : null;
          return (
            <PlotCard key={plot.id} plot={plot} onSelectPlot={onSelectPlot} board={board} rank={board?.ranks.get(plot.id)} showPlace={showPlace}
              dimmed={!!searchResults && !searchResults.matchedIds.has(plot.id)}
              starred={starred.has(plot.id)} snippet={snippet} context={context} about={about}
              searchTags={searchResults ? searchResults.tagIds[plot.id] ?? null : null}
              filterTags={tagFiltering ? tagMatch?.ids ?? EMPTY : null} />
          );
        })}
      </ul>
      {shown.length < rows.length && (
        <button type="button" className="plot-cards__all" onClick={showMore}>Show more ({rows.length - shown.length} left)</button>
      )}
    </>
  );
}

// memo: skipped when its props haven't changed (App, while typing a search).
export default memo(PlotCards);
