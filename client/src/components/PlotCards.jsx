import { memo } from 'react';
import { displayName } from '../lib/plots';
import { timeAgo } from '../lib/reports';
import StarButton from './StarButton';
import StatusLabel from './StatusLabel';
import './PlotCards.css';

const NO_TAGS = []; // one shared empty list, so cards without tags keep equal props

// What the card is called (7.30): a guild's tag and its shop's name; a
// player's shop name with the owner under it; or just the owner when the shop
// has no name.
function names(shop) {
  if (!shop) return { title: 'Vacant plot' };
  if (shop.guild_name) return { title: `[${shop.owner}] ${shop.shop_name || shop.guild_name}` };
  if (shop.shop_name) return { title: shop.shop_name, owner: shop.owner };
  return { title: shop.owner };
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

// One shop. The name is the button that opens it; its ::after covers the
// whole card and the match box under it, so a click anywhere opens it while
// the keyboard and screen readers get one stop per shop (plus a star).
// memo: while searching, a card whose props didn't change isn't redrawn.
const PlotCard = memo(function PlotCard({ plot, dimmed, starred, snippet, context, about, tagNames, onSelectPlot }) {
  const { shop, latest_report: report } = plot;
  const { title, owner } = names(shop);
  const hasMatch = snippet || context || about || tagNames.length > 0;
  return (
    <li className={`plot-card${dimmed ? ' plot-card--dimmed' : ''}${shop ? '' : ' plot-card--vacant'}`}>
      <div className="plot-card__body">
        {/* Unstarring removes the star, so focus goes to the name. */}
        {shop && starred && (
          <StarButton plotId={plot.id} name={displayName(shop)} starred
            onToggle={(e) => e.currentTarget.closest('.plot-card').querySelector('.plot-card__open').focus()} />
        )}
        {shop?.icon && (
          // Beside the name, so screen readers skip it (alt="").
          <img className="plot-card__icon" src={shop.icon} alt="" width={40} height={40} loading="lazy" />
        )}
        <div className="plot-card__names">
          {/* data-plot-id: the page puts focus back here after the card closes (App.jsx). */}
          <button type="button" className="plot-card__open" data-plot-id={plot.id} onClick={() => onSelectPlot(plot)}>
            {title}
          </button>
          {owner && <p className="plot-card__owner">{owner}</p>}
        </div>
        {shop && (report || shop.last_edit_at) && (
          <div className="plot-card__status">
            {report && (
              <p><StatusLabel report={report} /> <span className="plot-card__age">{timeAgo(report.created_at)}</span></p>
            )}
            {shop.last_edit_at && <p className="plot-card__age">Edited {timeAgo(shop.last_edit_at)}</p>}
          </div>
        )}
      </div>
      {hasMatch && (
        <div className="plot-card__match">
          {snippet && <Snippet snippet={snippet} />}
          {context && <Snippet snippet={context} />}
          {/* Cut to 3 lines by CSS only, so the whole text is still there for
              Find in page and screen readers. */}
          {about && <p className="plot-card__line plot-card__about">{about}</p>}
          {tagNames.length > 0 && (
            <ul className="plot-card__tags" aria-label="Matching tags">
              {tagNames.map((name) => <li key={name}><mark>{name}</mark></li>)}
            </ul>
          )}
        </div>
      )}
    </li>
  );
});

// The list of shops as cards (7.30). `rows` arrive already sorted (see
// lib/sort.js). Under each card, a match box says why it's in the list:
// - searching: where the text matched (`searchResults.snippets`), and any
//   tags a tag filter matched;
// - a tag filter alone: the matching tags, and where they appear in the
//   shop's text (`tagMatches`), or its About when they don't (cut to 3 lines);
// - neither: no box.
// `starred`: the starred plot ids. Only starred cards show a star (to
// unstar); shops are starred from their page.
function PlotCards({ rows, searchResults, tagMatches, tagFiltering, starred, onSelectPlot }) {
  return (
    <ul className="plot-cards" aria-label="Shops">
      {rows.map((plot) => {
        const snippet = searchResults?.snippets[plot.id];
        const tagMatch = tagMatches?.[plot.id];
        const context = snippet ? null : tagMatch?.context;
        const about = tagFiltering && !searchResults && !context ? plot.shop?.description : null;
        return (
          <PlotCard key={plot.id} plot={plot} onSelectPlot={onSelectPlot}
            dimmed={!!searchResults && !searchResults.matchedIds.has(plot.id)}
            starred={starred.has(plot.id)} snippet={snippet} context={context} about={about}
            tagNames={tagMatch?.names ?? NO_TAGS} />
        );
      })}
    </ul>
  );
}

// memo: skipped when its props haven't changed (App, while typing a search).
export default memo(PlotCards);
