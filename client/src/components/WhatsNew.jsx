import { memo, useMemo, useState } from 'react';
import { DoorClosed, Megaphone, MessageSquare, Pencil, Store, Undo2 } from 'lucide-react';
import { buildFeed, entryKey, feedFor, kindOf, loadMoreFeed } from '../lib/feed';
import { UNDO, what } from '../lib/history';
import { cardNames as names } from '../lib/plots';
import { timeAgo } from '../lib/reports';
import { useResource } from '../lib/resource';
import { Change, When } from './ShopHistory';
import StatusLabel from './StatusLabel';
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

// Each kind of row has its icon: a speech bubble for a comment, a megaphone
// for a MOTD, a shop front for a new shop, a shut door for a closed one, an
// undo arrow for an undo, a pencil for an edit. Muted, in one column.
const ICON = { size: 14 };
function rowIcon(entry) {
  if (entry.kind === 'comment') return <MessageSquare {...ICON} />;
  const c = entry.change;
  if (c.action === 'motd') return <Megaphone {...ICON} />;
  if (c.action === 'open') return <Store {...ICON} />;
  if (c.action === 'vacate') return <DoorClosed {...ICON} />;
  if (c.summary && UNDO.test(c.summary)) return <Undo2 {...ICON} />;
  return <Pencil {...ICON} />;
}

// The group's counts, by kind: an icon and a number each (screen readers
// hear "2 edits, 3 comments").
const COUNTS = [
  { kind: 'edits', Icon: Pencil, one: 'edit', many: 'edits' },
  { kind: 'comments', Icon: MessageSquare, one: 'comment', many: 'comments' },
  { kind: 'motds', Icon: Megaphone, one: 'MOTD', many: 'MOTDs' },
  { kind: 'shops', Icon: Store, one: 'shop opened or closed', many: 'shops opened or closed' },
];

function Counts({ entries }) {
  const counts = COUNTS.map((c) => ({ ...c, n: entries.filter((e) => kindOf(e) === c.kind).length })).filter((c) => c.n);
  return (
    <span className="whats-new__counts">
      <span className="visually-hidden">{counts.map((c) => `${c.n} ${c.n === 1 ? c.one : c.many}`).join(', ')}</span>
      {counts.map(({ kind, Icon, n }) => (
        <span key={kind} className="whats-new__count" aria-hidden="true"><Icon size={12} />{n}</span>
      ))}
    </span>
  );
}

function Row({ icon, children }) {
  return (
    <li className="shop-history__item shop-history__item--icon">
      <span className="shop-history__icon" aria-hidden="true">{icon}</span>
      {children}
    </li>
  );
}

// A comment, as a quote with a line down its side: in full unless it's
// long, then the start and a grey "more" that shows the rest in place
// (focus moves to the comment, as the button goes away).
function Comment({ entry, showTime }) {
  const c = entry.comment;
  const [full, setFull] = useState(false);
  const start = cut(c.body);
  const focusText = (el) => { if (el && full && start) el.focus(); };
  return (
    <Row icon={rowIcon(entry)}>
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
    </Row>
  );
}

// A posted MOTD reads like the rest ("carlo_m posted a MOTD"), with its text
// in the card's italic quotes. Take-downs and removals keep History's line.
const POSTED = /^Posted MOTD: "([\s\S]*)"$/;
function Entry({ entry, showTime }) {
  if (entry.kind === 'comment') return <Comment entry={entry} showTime={showTime} />;
  const c = entry.change;
  const posted = c.action === 'motd' && c.summary?.match(POSTED);
  if (!posted) return <Change change={c} showTime={showTime} icon={rowIcon(entry)} />;
  return (
    <Row icon={rowIcon(entry)}>
      <div className="shop-history__head">
        <span><strong>{c.author ?? 'A deleted account'}</strong> posted a MOTD</span>
        {showTime && <When at={c.saved_at} />}
      </div>
      <p><q className="whats-new__motd">{posted[1]}</q></p>
    </Row>
  );
}

// One person's same edit at many shops (the head check, auto-tagging), as
// one item: "carlo_m edited icon at 121 shops", the note, and the shops
// under "Show shops".
function Bulk({ item, byId, onSelectPlot }) {
  const c = item.change;
  return (
    <li className="whats-new__group whats-new__group--bulk">
      <ul className="shop-history whats-new__entries">
        <Row icon={<Pencil {...ICON} />}>
          <div className="shop-history__head">
            <span><strong>{c.author}</strong> {what(c)} at {item.plotIds.length} shops</span>
            <When at={item.at} />
          </div>
          {c.summary && <p className="shop-history__note">“{c.summary}”</p>}
          <details className="whats-new__shops">
            <summary>Show shops</summary>
            <ul>
              {item.plotIds.map((id) => {
                const plot = byId.get(id);
                return (
                  <li key={id}>
                    <button type="button" className="whats-new__shop" onClick={() => plot && onSelectPlot(plot)}>
                      {names(plot?.shop ?? null).title}
                    </button>
                    <span className="whats-new__plot">{id}</span>
                  </li>
                );
              })}
            </ul>
          </details>
        </Row>
      </ul>
    </li>
  );
}

// What's new (7.33): the feed, newest first, as groups per plot (each
// plot's entries within 48 hours of its newest) and bulk items (lib/feed.js).
// `plotIds`: the plots the search and filters show (null: all); `kinds`: the
// Show menu's picks. A group's name opens the plot's card, like a card in
// the list; its head also has its counts by kind and the shop's status.
function WhatsNew({ plots, plotIds, kinds, onSelectPlot }) {
  // The server sends only these plots and kinds (lib/feed.js).
  const resource = useMemo(() => feedFor(plotIds, kinds), [plotIds, kinds]);
  const { data, error } = useResource(resource);
  const [loading, setLoading] = useState(false);
  const [moreError, setMoreError] = useState(null);
  const byId = useMemo(() => new Map(plots.map((p) => [p.id, p])), [plots]);
  const items = useMemo(() => (data ? buildFeed(data.entries) : []), [data]);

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
      {items.length > 0 && (
        <ul className="whats-new__groups">
          {items.map((g) => {
            if (g.type === 'bulk') return <Bulk key={g.key} item={g} byId={byId} onSelectPlot={onSelectPlot} />;
            const plot = byId.get(g.plotId);
            const shop = plot?.shop ?? null;
            const { title, owner } = names(shop);
            return (
              <li key={g.key} className="whats-new__group">
                <div className="whats-new__head">
                  {shop?.icon && <img className="whats-new__icon" src={shop.icon} alt="" width={24} height={24} loading="lazy" />}
                  <div className="whats-new__names">
                    <button type="button" className="whats-new__open" data-plot-id={g.plotId}
                      onClick={() => plot && onSelectPlot(plot)}>
                      {title}
                    </button>
                    {owner && <span className="whats-new__owner">{owner}</span>}
                    <span className="whats-new__plot">{g.plotId}</span>
                  </div>
                  <div className="whats-new__meta">
                    {g.entries.length > 1 && <Counts entries={g.entries} />}
                    <StatusLabel report={plot?.latest_report} />
                  </div>
                </div>
                <ul className="shop-history whats-new__entries">
                  {g.entries.map((e, i) => (
                    // A time only where it changes (several "1d ago" in a row is noise).
                    <Entry key={entryKey(e)} entry={e}
                      showTime={i === 0 || timeAgo(e.at) !== timeAgo(g.entries[i - 1].at)} />
                  ))}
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
          {items.length > 0 ? "That's everything from the last 90 days."
            : plotIds ? 'Nothing new at these shops in the last 90 days.' : 'Nothing new in the last 90 days.'}
        </p>
      )}
    </div>
  );
}

// memo: skipped while typing a search (its props only change once it runs).
export default memo(WhatsNew);
