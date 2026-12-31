import { memo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import { ArrowDown, Search } from 'lucide-react';
import { trafficLine, trafficRows } from '../lib/traffic';
import { cardNames } from '../lib/plots';
import { shortDuration } from '../lib/visits';
import './TrafficList.css';

// A column that sorts the list (most first) when its heading is pressed.
// aria-sort tells screen readers which one the list is sorted by.
function SortHeading({ by, sort, onSort, children }) {
  const on = sort === by;
  return (
    <th scope="col" className="traffic__num" aria-sort={on ? 'descending' : undefined}>
      <button type="button" className="traffic__sort" onClick={() => onSort(by)}>
        {children}
        <ArrowDown className={on ? undefined : 'traffic__sort-off'} size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </th>
  );
}

// The first rows, then "Show all (N)", like the Shops list (PlotCards).
const FIRST_ROWS = 40;

// On desktop the rows scroll on their own (TrafficList.css), so a plot
// picked on the map may be out of view: its row is brought into view
// when it appears as the picked one. Phones scroll the whole page, so
// it's left where it is there.
const showRow = (row) => {
  if (row && matchMedia('(min-width: 900px)').matches) row.scrollIntoView({ block: 'nearest' });
};

// Traffic's list (12/31, beside the map in the Map layout): a search, the
// chart (`chart`, TrafficChart), then every plot the search matches with
// its time and visits over the picked range, busiest first. A plot's name
// opens its chart (/traffic/:plot).
// App keeps the range, sort, search and numbers (`data`, the last range's
// while a new one loads: `loading`), because the map's heatmap follows
// them too, and so they stay when the layout changes.
// 24h counts different people (visitors); longer ranges add up each day's
// visitors (visits), so someone who came on three days counts three times.
function TrafficList({ plots, place, range, sort, onSort, query, onQuery, data, loading, error, chart }) {
  const rows = trafficRows(plots, data?.places, sort);
  // "Show all" holds for this search; a new one starts again at the first
  // rows. The open plot's row always shows.
  const [allFor, setAllFor] = useState(null);
  const picked = rows.findIndex((r) => r.plot.id === place);
  const shown = allFor === query ? rows : rows.slice(0, Math.max(FIRST_ROWS, picked + 1));
  // Focus moves to the first new row, so keyboard and screen reader users
  // carry on from where they were (flushSync draws it first).
  const body = useRef(null);
  const showAll = () => {
    const from = shown.length;
    flushSync(() => setAllFor(query));
    body.current?.children[from]?.querySelector('a')?.focus();
  };
  return (
    <div className="traffic">
      <label className="traffic__search">
        <Search size={16} strokeWidth={1.75} aria-hidden="true" />
        <span className="visually-hidden">Search shops</span>
        <input type="search" value={query} placeholder="Search shops" onChange={(e) => onQuery(e.target.value)} />
      </label>
      {chart}
      {/* Its own scroll area on desktop, under the chart. */}
      <div className="traffic__rows">
        {error && <p className="app-error">{error}</p>}
        {rows.length === 0 ? <p className="app-main__empty">No shops match this search.</p> : (
          <table className="traffic__table" aria-busy={loading || undefined}>
            <thead>
              <tr>
                <th scope="col">Shop</th>
                <SortHeading by="time" sort={sort} onSort={onSort}>Time</SortHeading>
                <SortHeading by="visits" sort={sort} onSort={onSort}>{range === '24h' ? 'Visitors' : 'Visits'}</SortHeading>
              </tr>
            </thead>
            <tbody ref={body}>
              {shown.map(({ plot, seconds, visits }) => {
                const { title } = cardNames(plot.shop);
                const current = plot.id === place;
                return (
                  <tr key={plot.id} className={current ? 'traffic__row--current' : undefined} ref={current ? showRow : undefined}>
                    <th scope="row">
                      <Link to={`/traffic/${plot.id}`} replace={!!place} className="traffic__name" data-plot-id={plot.id}
                        aria-current={current ? 'page' : undefined}>
                        {title}
                      </Link>
                      <span className="traffic__line">{trafficLine(plot)}</span>
                    </th>
                    <td className="traffic__num">{data ? shortDuration(seconds) : ''}</td>
                    <td className="traffic__num">{data ? visits.toLocaleString('en') : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {shown.length < rows.length && (
          <button type="button" className="traffic__all" onClick={showAll}>Show all ({rows.length})</button>
        )}
      </div>
    </div>
  );
}

// memo: skipped while the rest of the page redraws (App).
export default memo(TrafficList);
