import { Suspense, use, useState } from 'react';
import Clamp from './Clamp';
import RevisionChanges from './RevisionChanges';
import { UNDO, loadHistory, what } from '../lib/history';
import { SHOP_FIELDS, maintainersOf } from '../lib/shopFields';
import { formatDate, parseUtc, timeAgo } from '../lib/reports';
import './ShopHistory.css';

// The card's History tab (3.9): every saved change to this plot's page,
// newest first, then the older Update lines. Mounted when the tab is first
// opened, so it loads then (useState's initializer, no effect); the card
// gives it a new key after an edit, so it loads again.
// With `account` and the current `shop`, older versions can be restored;
// `onRestored(result)` gets the server's answer, like the edit form's onDone.
function ShopHistory({ plotId, shop = null, account = null, onRestored }) {
  const [first] = useState(() => loadHistory(plotId));
  return (
    <Suspense fallback={<p className="plot-detail__empty">Loading…</p>}>
      <HistoryPages plotId={plotId} first={first} restore={account && shop ? { plotId, shop, account, onRestored } : null} />
    </Suspense>
  );
}

function HistoryPages({ plotId, first, restore }) {
  const page = use(first);
  const [changes, setChanges] = useState(page.changes ?? []);
  const [earlier, setEarlier] = useState(page.earlier ?? []);
  const [hasMore, setHasMore] = useState(page.hasMore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  if (page.error) return <p className="plot-detail__error" role="alert">{page.error}</p>;
  if (!changes.length && !earlier.length) return <p className="plot-detail__empty">No changes yet</p>;

  const loadMore = async () => {
    setLoading(true);
    setError(null);
    const next = await loadHistory(plotId, changes.length);
    if (next.error) setError(next.error);
    else {
      setChanges([...changes, ...next.changes]);
      setEarlier(next.earlier ?? []);
      setHasMore(next.hasMore);
    }
    setLoading(false);
  };

  return (
    <>
      {changes.length > 0 && (
        <ul className="shop-history">
          {changes.map((c) => <Change key={c.id} change={c} restore={restore} />)}
        </ul>
      )}
      {error && <p className="plot-detail__error" role="alert">{error}</p>}
      {hasMore && (
        <button type="button" className="shop-history__more" disabled={loading} onClick={loadMore}>
          {loading ? 'Loading…' : 'Load more'}
        </button>
      )}
      {!hasMore && earlier.length > 0 && (
        <>
          <h4 className="shop-history__earlier">Earlier changes</h4>
          <ul className="shop-history">
            {earlier.map((e) => (
              <li key={e.id} className="shop-history__item">
                <div className="shop-history__head">
                  <span>{e.body}</span>
                  <When at={e.created_at} />
                </div>
                {e.author && <p className="plot-detail__muted">by {e.author}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}


// One saved change (also What's new's, 7.33). An edit's changes are folded
// under "Show changes" (RevisionChanges). `showTime` false: What's new leaves
// out a time that's the same as the entry above.
// What's new passes `icon`, a small icon before the row for the kind of
// change, and `inline`: the changes shown as they are (cut to a few lines,
// with "more"), not folded under "Show changes".
// Who made a saved change: the site's own head check is "Lofy" (1/1); no
// name otherwise means the account was deleted.
const byName = (c) => c.author ?? (c.automatic ? 'Lofy' : 'A deleted account');

export function Change({ change: c, restore, showTime = true, icon = null, inline = false }) {
  const itemClass = `shop-history__item${icon ? ' shop-history__item--icon' : ''}`;
  const iconBox = icon && <span className="shop-history__icon" aria-hidden="true">{icon}</span>;
  // A MOTD (7.31): its line says what happened, then who.
  if (c.action === 'motd') {
    return (
      <li className={itemClass}>
        {iconBox}
        <div className="shop-history__head">
          <span>{c.summary}</span>
          {showTime && <When at={c.saved_at} />}
        </div>
        <p className="plot-detail__muted">by {byName(c)}</p>
      </li>
    );
  }
  const summary = c.summary && !UNDO.test(c.summary) ? c.summary : null;
  const current = restore && snapshotOf(restore.shop);
  return (
    <li className={itemClass}>
      {iconBox}
      <div className="shop-history__head">
        <span>
          <strong>{byName(c)}</strong> {what(c)}
          {c.reviewer && <span className="plot-detail__muted">, approved by {c.reviewer}</span>}
        </span>
        {showTime && <When at={c.saved_at} />}
      </div>
      {summary && <p className="shop-history__note">“{summary}”</p>}
      {c.note && <p className="shop-history__note"><span className="plot-detail__muted">{c.reviewer ?? 'Reviewer'}:</span> “{c.note}”</p>}
      {c.action === 'edit' && (inline
        ? <Clamp><RevisionChanges kind="publish" d={c} inline /></Clamp>
        : <RevisionChanges kind="publish" d={c} />)}
      {current && c.version && !sameVersion(c.version, current) && (
        <Restore change={c} current={current} {...restore} />
      )}
    </li>
  );
}

// Defined once, so React calls it only when the button first appears (an
// inline arrow would run again on every render and pull focus back).
const focusOnMount = (el) => { el?.focus(); };

// The current page as a revision snapshot (what an edit is based on).
function snapshotOf(shop) {
  return { ...Object.fromEntries(SHOP_FIELDS.map((f) => [f, shop[f] ?? null])), tag_ids: (shop.tags ?? []).map((t) => t.id) };
}
const sorted = (ids) => [...ids].sort((a, b) => a - b).join();
const sameVersion = (a, b) => SHOP_FIELDS.every((f) => (a[f] ?? null) === (b[f] ?? null)) && sorted(a.tag_ids) === sorted(b.tag_ids);

// "Restore this version": sent as a normal edit (the current page as base,
// that version proposed), so the usual rules decide who publishes and who
// suggests. The label says which, the same way the server decides
// (canPublish in lib/revisions.js): staff, the owner, or a maintainer unless
// it changes the maintainers.
function Restore({ change: c, current, plotId, shop, account, onRestored }) {
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const me = account.name.toLowerCase();
  const staff = account.role === 'moderator' || account.role === 'admin';
  const owner = me === shop.owner.toLowerCase();
  const maintainer = maintainersOf(shop).some((n) => n.toLowerCase() === me);
  const publishes = staff || owner || (maintainer && (c.version.maintainers ?? null) === (current.maintainers ?? null));

  const send = async () => {
    setSending(true);
    setError(null);
    const res = await fetch(`/api/plots/${plotId}/revisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'edit', base: current, proposed: { ...c.version, owner: shop.owner },
        summary: `Restored the version from ${formatDate(c.saved_at)}`,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSending(false);
    if (!res.ok) return setError(data.error || 'Could not restore it. Please try again.');
    setAsking(false);
    onRestored?.(data);
  };

  if (!asking) {
    return (
      <div className="shop-history__actions">
        <button type="button" onClick={() => setAsking(true)}>
          {publishes ? 'Restore this version' : 'Suggest restoring this version'}
        </button>
      </div>
    );
  }
  return (
    <div className="shop-history__confirm">
      <p>
        {publishes
          ? 'The page goes back to how it was after this change.'
          : 'The owner or a moderator reviews it before it shows.'}
      </p>
      {error && <p className="plot-detail__error" role="alert">{error}</p>}
      <div className="shop-history__actions">
        <button type="button" disabled={sending} onClick={send}>
          {sending ? 'Sending…' : publishes ? 'Restore' : 'Suggest'}
        </button>
        {/* Focus on the safe choice, as in the card's other confirmations. */}
        <button type="button" ref={focusOnMount} onClick={() => setAsking(false)}>Cancel</button>
      </div>
    </div>
  );
}

export function When({ at }) {
  const date = parseUtc(at);
  return (
    <time className="plot-detail__muted" dateTime={date.toISOString()} title={date.toLocaleString()}>
      {timeAgo(at)}
    </time>
  );
}

export default ShopHistory;
