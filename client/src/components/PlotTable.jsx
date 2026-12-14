import { memo } from 'react';
import { displayName } from '../lib/plots';
import { timeAgo } from '../lib/reports';
import StarButton from './StarButton';
import StatusLabel from './StatusLabel';
import './PlotTable.css';

function Snippet({ snippet }) {
  return (
    <div>
      <span className="plot-table__match-field">{snippet.field}: </span>
      {snippet.before}
      <mark>{snippet.highlight}</mark>
      {snippet.after}
    </div>
  );
}

// `rows` arrive already sorted (see lib/sort.js). `tagMatches` (plot id ->
// { names, context }) is set while a tag filter is on; the Match column shows
// the matching tags, then where they appear in the shop's text. A search
// snippet, if any, comes first instead.
// The third column depends on what's narrowing the list: searching shows
// where the text matched; a tag filter alone (any kind, "has none of" too)
// shows what each shop says it is (About, cut to 3 lines); otherwise, the zone
// (not on phones: name and status only).
// `starred`: the starred plot ids. Only starred rows show a star (to unstar);
// shops are starred from their card. The star and the icon take room only
// when they're there, so names don't line up, but the columns do.
function PlotTable({ rows, searchResults, tagMatches, tagFiltering, starred, onSelectPlot }) {
  const third = searchResults ? 'match' : tagFiltering ? 'about' : 'zone';
  return (
    <table className={`plot-table plot-table--${third}`}>
      <thead>
        <tr>
          <th className="plot-table__shop">Shop</th>
          {third === 'zone' && <th className="plot-table__zone">Zone</th>}
          <th className="plot-table__status">Status</th>
          {third === 'match' && <th>Match</th>}
          {third === 'about' && <th>About</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((plot) => {
          const isMatch = searchResults ? searchResults.matchedIds.has(plot.id) : true;
          const snippet = searchResults?.snippets[plot.id];
          const tagNames = tagMatches?.[plot.id]?.names ?? [];
          const context = snippet ? null : tagMatches?.[plot.id]?.context;
          const report = plot.latest_report;

          return (
            <tr
              key={plot.id}
              onClick={() => onSelectPlot(plot)}
              className={[
                searchResults && !isMatch && 'plot-table__row--dimmed',
                !plot.shop && 'plot-table__row--vacant',
              ].filter(Boolean).join(' ')}
            >
              {/* The row is clickable; this button is how the keyboard (and screen
                  readers) open it. data-plot-id lets the page return focus here. */}
              <td className="plot-table__shop">
                <div className="plot-table__shop-cell">
                  {/* Unstarring removes the star, so focus goes to the name. */}
                  {plot.shop && starred.has(plot.id) && (
                    <StarButton plotId={plot.id} name={displayName(plot.shop)} starred
                      onToggle={(e) => e.currentTarget.parentElement.querySelector('.plot-table__open').focus()} />
                  )}
                  {plot.shop?.icon && (
                    <img className="plot-table__icon" src={plot.shop.icon} alt="" width={24} height={24} loading="lazy" />
                  )}
                  <button type="button" className="plot-table__open" data-plot-id={plot.id}
                    onClick={(e) => { e.stopPropagation(); onSelectPlot(plot); }}>
                    {displayName(plot.shop)}
                  </button>
                </div>
              </td>
              {third === 'zone' && <td className="plot-table__zone">{plot.zone}</td>}
              <td>
                {!plot.shop ? 'Vacant' : report ? (
                  <>
                    <StatusLabel report={report} />{' '}
                    <span className="plot-table__age">{timeAgo(report.created_at)}</span>
                  </>
                ) : '—'}
              </td>
              {third === 'about' && (
                // Cut to 3 lines by CSS only, so the whole text is still there
                // for Find in page and screen readers.
                <td><div className="plot-table__about">{plot.shop?.description || '—'}</div></td>
              )}
              {third === 'match' && (
                <td className="plot-table__match">
                  {snippet && <Snippet snippet={snippet} />}
                  {tagNames.length > 0 && (
                    <div>
                      <span className="plot-table__match-field">Tags: </span>
                      {tagNames.map((name, i) => (
                        <span key={name}>{i > 0 && ', '}<mark>{name}</mark></span>
                      ))}
                    </div>
                  )}
                  {context && <Snippet snippet={context} />}
                  {!snippet && tagNames.length === 0 && '—'}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// memo: skipped when its props haven't changed (App, while typing a search).
export default memo(PlotTable);
