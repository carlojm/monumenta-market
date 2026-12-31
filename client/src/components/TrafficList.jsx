import { memo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, Search } from 'lucide-react';
import { RANGES, RANGE_TEXT, placeLine, trafficRows } from '../lib/traffic';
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

// Traffic's list (12/31, beside the map in the Map layout): a search, then
// every plot it matches with its time and visits over the picked range,
// busiest first. A plot's name opens its chart (/traffic/:plot).
// App keeps the range, sort, search and numbers (`data`, the last range's
// while a new one loads: `loading`), because the map's heatmap follows
// them too, and so they stay when the layout changes.
// 24h counts different people (visitors); longer ranges add up each day's
// visitors (visits), so someone who came on three days counts three times.
function TrafficList({ plots, place, range, onRange, sort, onSort, query, onQuery, data, loading, error }) {
  const rows = trafficRows(plots, data?.places, sort);
  return (
    <div className="traffic">
      <label className="traffic__search">
        <Search size={16} strokeWidth={1.75} aria-hidden="true" />
        <span className="visually-hidden">Search shops</span>
        <input type="search" value={query} placeholder="Search shops" onChange={(e) => onQuery(e.target.value)} />
      </label>
      <div className="traffic__toggle" role="group" aria-label="Range">
        {RANGES.map((key) => (
          <button key={key} type="button" aria-pressed={range === key} onClick={() => onRange(key)}>{RANGE_TEXT[key]}</button>
        ))}
      </div>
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
          <tbody>
            {rows.map(({ plot, seconds, visits }) => {
              const { title } = cardNames(plot.shop);
              const current = plot.id === place;
              return (
                <tr key={plot.id} className={current ? 'traffic__row--current' : undefined}>
                  <th scope="row">
                    <Link to={`/traffic/${plot.id}`} replace={!!place} className="traffic__name" data-plot-id={plot.id}
                      aria-current={current ? 'page' : undefined}>
                      {title}
                    </Link>
                    <span className="traffic__place">{placeLine(plot)}</span>
                  </th>
                  <td className="traffic__num">{data ? shortDuration(seconds) : ''}</td>
                  <td className="traffic__num">{data ? visits.toLocaleString('en') : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

// memo: skipped while the rest of the page redraws (App).
export default memo(TrafficList);
