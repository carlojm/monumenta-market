import { memo, useMemo, useState } from 'react';
import { entryKey, feedFor, groupFeed, loadMoreFeed } from '../lib/feed';
import { timeAgo } from '../lib/reports';
import { useResource } from '../lib/resource';
import { cardNames as names } from '../lib/plots';
import { Change, When } from './ShopHistory';
import './ShopHistory.css';
import './WhatsNew.css';

// Comments longer than this are cut (at a word) to about CUT_AT, with "more".
const LONG = 280;
const CUT_AT = 240;

function cut(text) {
  if (text.length <= LONG) return null;
  const start = text.slice(0, CUT_AT);
  const space = start.lastIndexOf(' ');
  return (space > CUT_AT * 0.75 ? start.slice(0, space) : start).trimEnd();
}

// A comment in the feed, in full unless it's long: then the start, and a
// grey "more" that shows the rest in place (focus moves to the comment, as
// the button goes away).
function Comment({ comment: c, showTime }) {
  const [full, setFull] = useState(false);
  const start = cut(c.body);
  const focusText = (el) => { if (el && full && start) el.focus(); };
  return (
    <li className="shop-history__item">
      <div className="shop-history__head">
        <span><strong>{c.author ?? 'A deleted account'}</strong> commented</span>
        {showTime && <When at={c.created_at} />}
      </div>
      <p className="whats-new__comment" tabIndex={full && start ? -1 : undefined} ref={focusText}>
        {start && !full ? (
          <>
            {start}…{' '}
            <button type="button" className="whats-new__more" aria-expanded="false" onClick={() => setFull(true)}>more</button>
          </>
        ) : c.body}
      </p>
    </li>
  );
}

// What's new (7.33): the feed, grouped by plot (each plot's entries within
// 48 hours of its newest), newest first. `plotIds`: the plots the search and
// filters show (null: all); `kinds`: the Show menu's picks. A group's name
// opens the plot's card, like a card in the list.
function WhatsNew({ plots, plotIds, kinds, onSelectPlot }) {
  // The server sends only these plots and kinds (lib/feed.js).
  const resource = useMemo(() => feedFor(plotIds, kinds), [plotIds, kinds]);
  const { data, error } = useResource(resource);
  const [loading, setLoading] = useState(false);
  const [moreError, setMoreError] = useState(null);
  const byId = useMemo(() => new Map(plots.map((p) => [p.id, p])), [plots]);
  const groups = useMemo(() => (data ? groupFeed(data.entries) : []), [data]);

  if (error && !data) return <p className="plot-detail__error" role="alert">{error}</p>;
  if (!data) return <p className="app-main__empty">Loading…</p>;

  const loadMore = async () => {
    setLoading(true);
    setMoreError(null);
    try {
      await loadMoreFeed(resource);
    } catch (err) {
      setMoreError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="whats-new">
      {groups.length > 0 && (
        <ul className="whats-new__groups">
          {groups.map((g) => {
            const plot = byId.get(g.plotId);
            const shop = plot?.shop ?? null;
            const { title, owner } = names(shop);
            return (
              <li key={g.key} className="whats-new__group">
                <div className="whats-new__head">
                  {shop?.icon && <img className="whats-new__icon" src={shop.icon} alt="" width={24} height={24} loading="lazy" />}
                  <button type="button" className="whats-new__open" data-plot-id={g.plotId}
                    onClick={() => plot && onSelectPlot(plot)}>
                    {title}
                  </button>
                  {owner && <span className="whats-new__owner">{owner}</span>}
                  <span className="whats-new__plot">{g.plotId}</span>
                </div>
                <ul className="shop-history whats-new__entries">
                  {g.entries.map((e, i) => {
                    // A time only where it changes (several "1d ago" in a row is noise).
                    const showTime = i === 0 || timeAgo(e.at) !== timeAgo(g.entries[i - 1].at);
                    return e.kind === 'comment'
                      ? <Comment key={entryKey(e)} comment={e.comment} showTime={showTime} />
                      : <Change key={entryKey(e)} change={e.change} showTime={showTime} />;
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      {moreError && <p className="plot-detail__error" role="alert">{moreError}</p>}
      {data.next ? (
        <button type="button" className="whats-new__load" disabled={loading} onClick={loadMore}>
          {loading ? 'Loading…' : 'Load more'}
        </button>
      ) : (
        <p className="app-main__empty">
          {groups.length > 0 ? "That's everything from the last 90 days."
            : plotIds ? 'Nothing new at these shops in the last 90 days.' : 'Nothing new in the last 90 days.'}
        </p>
      )}
    </div>
  );
}

// memo: skipped while typing a search (its props only change once it runs).
export default memo(WhatsNew);
