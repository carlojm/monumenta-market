import { memo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { trafficLine, trafficRanks, trafficRows } from '../lib/traffic';
import { cardNames } from '../lib/plots';
import { CardBody } from './PlotCards';
import Sparkles from './Sparkles';
import { shortDuration } from '../lib/visits';
import './PlotCards.css';
import './TrafficList.css';

// The first BATCH cards, then "Show more" for as many again, like the
// Shops list (PlotCards; one column here).
const BATCH = 15;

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
  // How many cards Show more has brought in, for this search; a new one
  // starts again at the first batch. The open plot's card always shows.
  const [more, setMore] = useState({ query: null, count: 0 });
  const picked = rows.findIndex((r) => r.plot.id === place);
  const shown = rows.slice(0, Math.max(BATCH, more.query === query ? more.count : 0, picked + 1));
  // Focus moves to the first new card, so keyboard and screen reader users
  // carry on from where they were (flushSync draws it first).
  const list = useRef(null);
  const showMore = () => {
    const from = shown.length;
    flushSync(() => setMore({ query, count: from + BATCH }));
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
              const titleLink = (
                <p className="plot-card__title">
                  <Link to={`/traffic/${plot.id}`} replace={!!place} className="plot-card__open" data-plot-id={plot.id}
                    aria-current={current ? 'page' : undefined}>
                    {title}
                  </Link>
                </p>
              );
              const stats = [[visitsLabel, visits.toLocaleString('en')], ['Time', shortDuration(seconds)]];
              if (sort === 'time') stats.reverse();
              return (
                <li key={plot.id}
                  className={`plot-card plot-card--board${plot.shop ? '' : ' plot-card--vacant'}${current ? ' traffic__card--current' : ''}`}>
                  {rank && <span className="plot-card__rank"><span className="visually-hidden">Rank </span>#{rank}</span>}
                  <CardBody burst={!!plot.shop?.supporter}>
                    <div className="plot-card__row">
                      {/* A supporter's sparkles (Sparkles.jsx), like the market's cards. */}
                      {plot.shop?.icon && (plot.shop.supporter ? (
                        <Sparkles small className="plot-card__icon-host">
                          <img className="plot-card__icon" src={plot.shop.icon} alt="" width={40} height={40} loading="lazy" />
                        </Sparkles>
                      ) : <img className="plot-card__icon" src={plot.shop.icon} alt="" width={40} height={40} loading="lazy" />)}
                      <div className="plot-card__names">
                        {plot.shop?.supporter && !plot.shop.icon ? <Sparkles small start as="div">{titleLink}</Sparkles> : titleLink}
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
                  </CardBody>
                </li>
              );
            })}
          </ul>
        )}
        {shown.length < rows.length && (
          <button type="button" className="plot-cards__all traffic__all" onClick={showMore}>Show more ({rows.length - shown.length} left)</button>
        )}
      </div>
    </div>
  );
}

// memo: skipped while the rest of the page redraws (App).
export default memo(TrafficList);
