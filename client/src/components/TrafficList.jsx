import { memo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { trafficLine, trafficRanks, trafficRows } from '../lib/traffic';
import { cardNames } from '../lib/plots';
import { shortDuration } from '../lib/visits';
import './PlotCards.css';
import './TrafficList.css';

// The first cards, then "Show all (N)", like the Shops list (PlotCards).
const FIRST_ROWS = 40;

// On desktop the cards scroll on their own (TrafficList.css), so a plot
// picked on the map may be out of view: its card is brought into view
// when it appears as the picked one. Phones scroll the whole page, so
// it's left where it is there.
const showCard = (card) => {
  if (card && matchMedia('(min-width: 900px)').matches) card.scrollIntoView({ block: 'nearest' });
};

// Traffic's list (12/31, beside the map in the Map layout): the chart
// (`chart`, TrafficChart), a search, then every plot the search matches, as
// cards like the Shops list's visit leaderboards (PlotCards): its place as
// a badge, its name and latest report, and its numbers for the picked range
// in columns, the one it's sorted by first (`sort`: 'visits' or 'time',
// the chart's Time | Visitors). A plot's name opens its chart
// (/traffic/:plot).
// App keeps the range, sort, search and numbers (`data`, the last range's
// while a new one loads: `loading`), because the map's heatmap follows
// them too, and so they stay when the layout changes.
// 24h counts different people (visitors); longer ranges add up each day's
// visitors (visits), so someone who came on three days counts three times.
function TrafficList({ plots, place, range, sort, query, onQuery, data, loading, error, chart }) {
  const rows = trafficRows(plots, data?.places, sort);
  // Places across the whole market, so a search doesn't change them.
  const ranks = trafficRanks(data?.places, sort);
  // "Show all" holds for this search; a new one starts again at the first
  // cards. The open plot's card always shows.
  const [allFor, setAllFor] = useState(null);
  const picked = rows.findIndex((r) => r.plot.id === place);
  const shown = allFor === query ? rows : rows.slice(0, Math.max(FIRST_ROWS, picked + 1));
  // Focus moves to the first new card, so keyboard and screen reader users
  // carry on from where they were (flushSync draws it first).
  const list = useRef(null);
  const showAll = () => {
    const from = shown.length;
    flushSync(() => setAllFor(query));
    list.current?.children[from]?.querySelector('a')?.focus();
  };
  const visitsLabel = range === '24h' ? 'Visitors' : 'Visits';

  return (
    <div className="traffic">
      {chart}
      {/* The search, under the chart: it narrows the list below it. */}
      <label className="traffic__search">
        <Search size={16} strokeWidth={1.75} aria-hidden="true" />
        <span className="visually-hidden">Search shops</span>
        <input type="search" value={query} placeholder="Search shops" onChange={(e) => onQuery(e.target.value)} />
      </label>
      {/* Its own scroll area on desktop, under the chart. */}
      <div className="traffic__rows">
        {error && <p className="app-error">{error}</p>}
        {rows.length === 0 ? <p className="app-main__empty">No shops match this search.</p> : (
          <ul className="plot-cards traffic__cards" aria-label="Shops" aria-busy={loading || undefined} ref={list}>
            {shown.map(({ plot, seconds, visits }) => {
              const { title } = cardNames(plot.shop);
              const current = plot.id === place;
              const rank = ranks.get(plot.id);
              const stats = [[visitsLabel, visits.toLocaleString('en')], ['Time', shortDuration(seconds)]];
              if (sort === 'time') stats.reverse();
              return (
                <li key={plot.id} ref={current ? showCard : undefined}
                  className={`plot-card plot-card--board${plot.shop ? '' : ' plot-card--vacant'}${current ? ' traffic__card--current' : ''}`}>
                  {rank && <span className="plot-card__rank"><span className="visually-hidden">Rank </span>#{rank}</span>}
                  <div className="plot-card__body">
                    <div className="plot-card__row">
                      {plot.shop?.icon && <img className="plot-card__icon" src={plot.shop.icon} alt="" width={40} height={40} loading="lazy" />}
                      <div className="plot-card__names">
                        <p className="plot-card__title">
                          <Link to={`/traffic/${plot.id}`} replace={!!place} className="plot-card__open" data-plot-id={plot.id}
                            aria-current={current ? 'page' : undefined}>
                            {title}
                          </Link>
                        </p>
                        <p className="plot-card__age">{trafficLine(plot)}</p>
                      </div>
                      {/* Nobody came in the range: no numbers, like the leaderboards. */}
                      {data && (visits > 0 || seconds > 0) && (
                        <dl className="plot-card__stats">
                          {stats.map(([label, value]) => (
                            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                          ))}
                        </dl>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {shown.length < rows.length && (
          <button type="button" className="plot-cards__all traffic__all" onClick={showAll}>Show all ({rows.length})</button>
        )}
      </div>
    </div>
  );
}

// memo: skipped while the rest of the page redraws (App).
export default memo(TrafficList);
