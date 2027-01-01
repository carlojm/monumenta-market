import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, X } from 'lucide-react';
import './PlotDetail.css';
import { useAccount } from '../lib/account';
import { plotDetailResource, useResource } from '../lib/resource';
import TagChips from './TagChips';
import PendingEdits from './PendingEdits';
import ShopEditForm from './ShopEditForm';
import ShopHistory from './ShopHistory';
import Sparkles, { SparkleBurst } from './Sparkles';
import StatusLabel from './StatusLabel';
import ShopMotd from './ShopMotd';
import StarButton from './StarButton';
import MiniMap from './MiniMap';
import { FollowControls } from './FollowMode';
import { dayLine, duration } from '../lib/visits';
import ShopGallery from './ShopGallery';
import { useFavorites } from '../lib/favorites';
import { ZONE_COLORS } from '../lib/zones';
import {
  canReport, clearReport, recordReport, cooldownRemainingMinutes, reportRuns, runTimes, timeAgo, formatDate,
} from '../lib/reports';
import { hoursSinceWeeklyUpdate } from '../lib/weeklyUpdate';
import { ACTIVITY_LABELS, REPORT_ACTIVITIES, LOCKS, displayName, ownerLabel, reportLabel } from '../lib/plots';

async function postJson(url, body, method = 'POST') {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
  return res.json();
}

const ACCURACY_LABELS = { accurate: 'Accurate', outdated: 'Outdated' };

// One comment. With `interactive` (the current shop's comments), logged-in
// players can vote on its accuracy, and delete it if it's theirs.
// The icon and mini-map row over the banner's edge; a burst area for a
// supporter (Sparkles.jsx).
function Badges({ burst, children }) {
  return burst
    ? <SparkleBurst className="plot-detail__badges">{children}</SparkleBurst>
    : <div className="plot-detail__badges">{children}</div>;
}

function CommentItem({ comment: c, interactive, onDeleted }) {
  const { account } = useAccount();
  // `mine`: the latest vote is this player's, so tapping it again takes it back.
  const [accuracy, setAccuracy] = useState({ value: c.accuracy, at: c.accuracy_at, mine: !!c.accuracy_mine });
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState(null);
  // Cancelling the delete confirmation puts focus back on the Delete button
  // (it was replaced by the confirmation, so focus would otherwise be lost).
  // The button's ref callback does it when the button comes back.
  const refocusDelete = useRef(false);
  const deleteButtonMounted = (el) => {
    if (el && refocusDelete.current) {
      refocusDelete.current = false;
      el.focus();
    }
  };
  const isOwn = !!account && !!c.verified && c.author === account.name;
  const isStaff = account?.role === 'moderator' || account?.role === 'admin';
  const canAct = interactive && !!account && !c.is_system;
  // Players can delete their own comments; staff can delete anyone's.
  const canDelete = isOwn || isStaff;

  // Tapping the other button votes; tapping your own pressed vote takes it
  // back (the status returns to the vote before it). Someone else's vote
  // can't be taken back, only voted against.
  const vote = async (value) => {
    const takeBack = accuracy.value === value;
    if (takeBack && !accuracy.mine) return;
    setError(null);
    try {
      const url = `/api/comments/${c.id}/vote`;
      const result = takeBack ? await postJson(url, undefined, 'DELETE') : await postJson(url, { vote: value });
      setAccuracy({ value: result.accuracy, at: result.accuracy_at, mine: result.accuracy_mine });
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async () => {
    // Staff removing someone else's comment go through the admin route, so it's
    // recorded in the mod log.
    const url = isOwn ? `/api/comments/${c.id}` : `/api/admin/comments/${c.id}`;
    const res = await fetch(url, { method: 'DELETE' });
    if (!res.ok) return setError('Could not delete the comment. Please try again.');
    onDeleted(c.id);
  };

  const classes = [
    c.is_system && 'plot-detail__comment--system',
    accuracy.value === 'outdated' && 'plot-detail__comment--outdated',
  ].filter(Boolean).join(' ');

  return (
    <li className={classes}>
      {c.is_system ? (
        <span>
          <span className="plot-detail__comment-tag">Update</span>
          {/* Staff edits record who made them. */}
          {c.author && <span className="plot-detail__muted"> by {c.author}</span>}
        </span>
      ) : c.verified ? (
        // Linked accounts stand out by brightness rather than an icon.
        <>
          <strong className="plot-detail__author plot-detail__author--linked" title="Linked Minecraft account">
            {c.author}
          </strong>
          {!!c.author_supporter && <>{' '}<span className="plot-detail__supporter">(Lofy Supporter)</span></>}
        </>
      ) : (
        <strong className={`plot-detail__author${c.author ? '' : ' plot-detail__author--anonymous'}`}>
          {c.author || 'Anonymous'}
        </strong>
      )}
      <p>{c.body}</p>
      <div className="plot-detail__comment-footer">
        <time>{formatDate(c.created_at)}</time>
        {accuracy.value && (
          <span className="plot-detail__accuracy">
            {ACCURACY_LABELS[accuracy.value]} <span className="plot-detail__muted">{timeAgo(accuracy.at)}</span>
          </span>
        )}
      </div>

      {canAct && (
        confirmingDelete ? (
          <div className="plot-detail__comment-actions">
            <span className="plot-detail__muted">
              {isOwn ? 'Delete this comment?' : `Delete ${c.author || 'Anonymous'}'s comment?`}
            </span>
            <button type="button" onClick={remove}>Yes</button>
            {/* Focus starts on the safe choice. */}
            <button type="button" autoFocus onClick={() => { refocusDelete.current = true; setConfirmingDelete(false); }}>
              Cancel
            </button>
          </div>
        ) : (
          <div className="plot-detail__comment-actions">
            <button type="button" aria-pressed={accuracy.value === 'accurate'} onClick={() => vote('accurate')}>
              Still accurate
            </button>
            <button type="button" aria-pressed={accuracy.value === 'outdated'} onClick={() => vote('outdated')}>
              Outdated
            </button>
            {canDelete && (
              <button type="button" ref={deleteButtonMounted} onClick={() => setConfirmingDelete(true)}>Delete</button>
            )}
          </div>
        )
      )}
      {error && <p className="plot-detail__error" role="alert">{error}</p>}
    </li>
  );
}

// The phone card while no plot is open: nothing to load. `get` returns the
// same object every time, as useSyncExternalStore requires.
const NOTHING = { data: null, error: null };
const NO_DETAIL = { subscribe: () => () => {}, get: () => NOTHING };

// Left/Right, Home/End move focus between the tabs (Enter or a click selects).
function moveBetweenTabs(e) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const tabs = [...e.currentTarget.querySelectorAll('[role="tab"]')];
  const at = tabs.indexOf(document.activeElement);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1
    : (at + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus();
}

// A tab panel that isn't selected is hidden="until-found": hidden, but Find in
// page still searches it, and reveals it (firing `beforematch`) on a match.
// React only renders `hidden` as on or off, so a ref callback sets it.
// Returns the cleanup, for a ref callback.
function hideUntilFound(el, hidden, onReveal) {
  if (!el) return undefined;
  if (hidden) el.setAttribute('hidden', 'until-found');
  else el.removeAttribute('hidden');
  el.addEventListener('beforematch', onReveal);
  return () => el.removeEventListener('beforematch', onReveal);
}

// Players' comments. The automatic Update lines (is_system) aren't listed
// here: History has the changes (3.9). Comments voted outdated go in a closed
// "Outdated comments" section at the end (7.10). Which section a comment is
// in is decided when the card loads, so one marked outdated now grays out
// where it is instead of jumping away, and one voted accurate again moves
// back up the next time the card opens.
function CommentList({ comments: all, interactive = false, onDeleted }) {
  const comments = all.filter((c) => !c.is_system);
  if (!comments.length) return <p className="plot-detail__empty">No comments yet</p>;
  const current = comments.filter((c) => c.accuracy !== 'outdated');
  const outdated = comments.filter((c) => c.accuracy === 'outdated');
  const list = (items) => (
    <ul className="plot-detail__comments">
      {items.map((c) => (
        <CommentItem key={c.id} comment={c} interactive={interactive} onDeleted={onDeleted} />
      ))}
    </ul>
  );
  return (
    <>
      {current.length > 0 && list(current)}
      {outdated.length > 0 && (
        <details className="plot-detail__outdated-comments">
          <summary>Outdated comments ({outdated.length})</summary>
          {list(outdated)}
        </details>
      )}
    </>
  );
}

// About and Keywords rows. They go inside the card's <dl>, so their labels
// share one column with Owner, Plot and Status. The shop's stock tags sit
// under Keywords.
function ShopText({ shop, tags }) {
  const showKeywords = shop.stock || tags.length > 0;
  return (
    <>
      {shop.description && (
        <>
          <dt>About</dt>
          <dd className="plot-detail__text">{shop.description}</dd>
        </>
      )}
      {showKeywords && (
        <>
          <dt>Keywords</dt>
          <dd className="plot-detail__text">
            {shop.stock}
            <TagChips tags={tags} className="plot-detail__stock-tags" />
          </dd>
        </>
      )}
    </>
  );
}

// Earlier shops on this plot, in the History tab (3.9).
function PastShops({ shops }) {
  if (!shops.length) return null;
  return (
    <section className="plot-detail__past-shops" aria-labelledby="plot-detail-past-shops">
      <h4 id="plot-detail-past-shops">Earlier shops on this plot</h4>
      {shops.map((s) => <PastShop key={s.id} summary={s} />)}
    </section>
  );
}

// A past shop, loaded the first time it's expanded: who ran it (when its
// name isn't the owner's), what it said, and its comments, folded.
function PastShop({ summary }) {
  const [shop, setShop] = useState(null);
  const load = (e) => {
    if (!e.currentTarget.open || shop) return;
    fetch(`/api/shops/${summary.id}`).then((res) => res.json()).then(setShop);
  };
  const comments = shop?.comments.filter((c) => !c.is_system) ?? [];
  return (
    <details className="plot-detail__past-shop" onToggle={load}>
      <summary>
        {displayName(summary)}
        {' '}<span className="plot-detail__muted">closed {formatDate(summary.closed_at)}</span>
      </summary>
      {!shop ? (
        <p className="plot-detail__muted">Loading…</p>
      ) : (
        <>
          <dl className="plot-detail__meta">
            {displayName(shop) !== shop.owner && (
              <>
                <dt>{shop.guild_name ? 'Guild' : 'Owner'}</dt>
                <dd>{ownerLabel(shop)}</dd>
              </>
            )}
            <ShopText shop={shop} tags={shop.tags} />
            {shop.palette && (
              <>
                <dt>Appearance</dt>
                <dd>{shop.palette}</dd>
              </>
            )}
          </dl>
          {comments.length > 0 && (
            <details className="plot-detail__past-comments">
              <summary>Comments ({comments.length})</summary>
              <CommentList comments={comments} />
            </details>
          )}
        </>
      )}
    </details>
  );
}

// `onUndone`: the report just sent was taken back.
// The report history's lines: repeats in a row are one line (reportRuns).
const HISTORY_LINES = 10;

// Whether the shop locks on weekly update (12/21), under its status: in the
// day after the update, also how long ago it was ("6h"; hours, since a day
// is too vague here).
function WeeklyLine({ weeklyLock }) {
  if (weeklyLock === 'no') return <p className="plot-detail__weekly plot-detail__muted">Doesn't lock on weekly update</p>;
  const hours = hoursSinceWeeklyUpdate();
  return (
    <p className="plot-detail__weekly plot-detail__muted">
      Locks on weekly update{hours && `, which was ${hours}h ago`}
    </p>
  );
}

// Before a locked or inactive report in the day after weekly update (12/21):
// it may only be the weekly lock. Not for a shop known not to lock then.
function weeklyWarning(weeklyLock, hours) {
  if (!hours || weeklyLock === 'no') return null;
  return weeklyLock === 'yes'
    ? `This shop locks on weekly update, which was ${hours}h ago. We recommend coming back a bit later before marking it locked or inactive.`
    : `Weekly update was ${hours}h ago, and many shops lock for a day after it. We recommend coming back a bit later before marking this shop locked or inactive.`;
}

function ReportForm({ plotId, weeklyLock, onReported, onUndone }) {
  const [activity, setActivity] = useState(null);
  const [lock, setLock] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  // The report sent from this card ({ id, undo }), which can be taken back
  // for a few minutes: the server answered it with a one-time undo code.
  const [sent, setSent] = useState(null);
  // After an undo the form comes back, and focus goes to its first button.
  const refocusForm = useRef(false);
  const firstChipMounted = (el) => {
    if (el && refocusForm.current) {
      refocusForm.current = false;
      el.focus();
    }
  };
  const allowed = canReport(plotId);

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const result = await postJson(`/api/plots/${plotId}/report`, { activity, lock });
      setSent({ id: result.id, undo: result.undo });
      recordReport(plotId);
      onReported({ activity, lock, created_at: new Date().toISOString() });
      setActivity(null);
      setLock(null);
    } catch (err) {
      setError(`Could not submit report: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const undo = async () => {
    setError(null);
    try {
      await postJson(`/api/reports/${sent.id}`, { undo: sent.undo }, 'DELETE');
      clearReport(plotId);
      setSent(null);
      refocusForm.current = true;
      onUndone();
    } catch (err) {
      setError(err.message);
    }
  };

  if (!allowed) {
    return (
      <div className="plot-detail__report-sent">
        <p className="plot-detail__muted">
          Thanks for reporting. You can report again in {cooldownRemainingMinutes(plotId)}m.
        </p>
        {/* The Report button is gone, so focus lands here instead of being lost. */}
        {sent && <button type="button" autoFocus onClick={undo}>Undo</button>}
        {error && <p className="plot-detail__error" role="alert">{error}</p>}
      </div>
    );
  }

  const toggle = (current, value, set) => set(current === value ? null : value);
  // A lock state is required.
  const canSubmit = !!lock;
  const warning = (lock === 'locked' || activity === 'inactive') ? weeklyWarning(weeklyLock, hoursSinceWeeklyUpdate()) : null;

  return (
    <div className="plot-detail__report-form">
      <span className="plot-detail__muted">Report what you see here</span>
      <div className="plot-detail__chips" role="group" aria-label="Activity">
        {REPORT_ACTIVITIES.map((a, i) => (
          <button key={a} type="button" aria-pressed={activity === a} onClick={() => toggle(activity, a, setActivity)}
            ref={i === 0 ? firstChipMounted : undefined}>
            {ACTIVITY_LABELS[a]}
          </button>
        ))}
      </div>
      <div className="plot-detail__chips" role="group" aria-label="Lock">
        {LOCKS.map((l) => (
          <button key={l} type="button" aria-pressed={lock === l} onClick={() => toggle(lock, l, setLock)}>
            {l === 'locked' ? 'Locked' : 'Unlocked'}
          </button>
        ))}
      </div>
      {/* Read out when it appears; the Report button points to it. */}
      <div aria-live="polite">
        {warning && <p id={`weekly-warning-${plotId}`} className="plot-detail__weekly-warning">{warning}</p>}
      </div>
      {(activity || lock) && (
        canSubmit ? (
          <button type="button" className="plot-detail__submit" onClick={submit} disabled={submitting}
            aria-describedby={warning ? `weekly-warning-${plotId}` : undefined}>
            {submitting ? 'Sending…' : `Report ${reportLabel({ activity, lock })}`}
          </button>
        ) : (
          <span className="plot-detail__muted">Also pick locked or unlocked.</span>
        )
      )}
      {error && <p className="plot-detail__error" role="alert">{error}</p>}
    </div>
  );
}

// Dragging the phone sheet down to close it (12/21), by its handle or by
// pulling down on the card while it's scrolled to the top. The sheet follows
// the finger; far or fast enough down closes it, else it snaps back. Closing
// goes the way Esc does (a cancel event, then close), so unsaved edits ask
// first and the sheet snaps back.
const CLOSE_DRAG_PX = 120;

function closeSheet(sheet) {
  const cancel = new Event('cancel', { cancelable: true });
  sheet.dispatchEvent(cancel);
  if (!cancel.defaultPrevented) sheet.close();
  return !sheet.open;
}

function startDrag(sheet, y, at) {
  sheet.style.transition = 'none'; // follow the finger exactly
  return { sheet, y, at, dy: 0 };
}

function dragTo(d, y) {
  d.dy = Math.max(0, y - d.y);
  d.sheet.style.transform = `translateY(${d.dy}px)`;
}

function endDrag(d, at) {
  d.sheet.style.transition = '';
  const flick = d.dy > 30 && d.dy / Math.max(1, at - d.at) > 0.6; // px per ms
  if ((d.dy > CLOSE_DRAG_PX || flick) && closeSheet(d.sheet)) return;
  d.sheet.style.transform = '';
}

// The handle: a pill at the top middle. Pointer only, and hidden from screen
// readers: the close button and Back do the same.
function SheetHandle() {
  const drag = useRef(null);
  const down = (e) => {
    drag.current = startDrag(e.currentTarget.closest('dialog'), e.clientY, e.timeStamp);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => { if (drag.current) dragTo(drag.current, e.clientY); };
  const up = (e) => {
    if (drag.current) endDrag(drag.current, e.timeStamp);
    drag.current = null;
  };
  return (
    <div className="plot-detail__handle" aria-hidden="true">
      <div className="plot-detail__handle-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up}
        onPointerCancel={up} />
    </div>
  );
}

// While the phone card is open, the page behind it can't move (12/21): iOS
// otherwise scrolls the page when a text box in the card is focused, and the
// page showed under the keyboard. The page is fixed in place where it was,
// then put back where it was when the card closes. Returns the undo.
function lockPage() {
  const y = window.scrollY;
  const { style } = document.body;
  Object.assign(style, { position: 'fixed', top: `-${y}px`, insetInline: '0' });
  return () => {
    Object.assign(style, { position: '', top: '', insetInline: '' });
    window.scrollTo(0, y);
  };
}

// Pulling down on the card while it's at the top (touch). A gesture that
// starts by scrolling, or sideways (the pictures), is left alone. So is any
// pull while typing (12/21: with the keyboard up, the card's top is out of
// sight, so "at the top" fired mid-scroll) or while a comment box holds
// unsent text (a pull would throw it away); the handle and × still close. Listeners
// added by hand: the move must be able to stop the page's own scrolling,
// which React's touch handlers can't. Returns the cleanup.
function pullToClose(sheet) {
  let touch = null; // { x, y, at, drag }
  const busy = () => {
    const focused = document.activeElement;
    const typing = sheet.contains(focused) && (focused.matches('textarea, input:not([type="radio"], [type="checkbox"], [type="button"])')
      || focused.isContentEditable);
    return typing || [...sheet.querySelectorAll('textarea')].some((t) => t.value.trim());
  };
  const start = (e) => {
    // (Not in a popup over the card, like the mini-map's.)
    touch = e.touches.length === 1 && !busy() && e.target.closest('dialog') === sheet
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp, drag: null } : null;
  };
  const move = (e) => {
    if (!touch) return;
    const { clientX, clientY } = e.touches[0];
    if (!touch.drag) {
      const dx = clientX - touch.x;
      const dy = clientY - touch.y;
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return; // not sure yet
      if (dy <= 0 || Math.abs(dx) > dy || sheet.scrollTop > 0) {
        touch = null; // a scroll or a sideways swipe
        return;
      }
      touch.drag = startDrag(sheet, touch.y, touch.at);
    }
    e.preventDefault();
    dragTo(touch.drag, clientY);
  };
  const end = (e) => {
    if (touch?.drag) endDrag(touch.drag, e.timeStamp);
    touch = null;
  };
  sheet.addEventListener('touchstart', start, { passive: true });
  sheet.addEventListener('touchmove', move, { passive: false });
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
  return () => {
    sheet.removeEventListener('touchstart', start);
    sheet.removeEventListener('touchmove', move);
    sheet.removeEventListener('touchend', end);
    sheet.removeEventListener('touchcancel', end);
  };
}

// Older browsers without `closedby` need tap-outside-to-close done by hand.
const SUPPORTS_CLOSEDBY = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

function PlotDetail({ plot, plots = [], catalog = null, onClose, onReported, inline = false, openedInApp = false }) {
  // The plot's details (comments, reports, pending edits, past shops). The
  // card shows right away from the map's data and fills in when they arrive
  // (lib/resource.js). The phone card is mounted with no plot while closed.
  const detailResource = plot ? plotDetailResource(plot.id) : NO_DETAIL;
  const { data: detail, error: loadError } = useResource(detailResource);
  const starred = useFavorites();
  // Phones: the card is a native modal dialog. The browser keeps focus inside
  // it, closes it on Esc (and on a tap outside, with closedby="any"), and
  // tells screen readers it opened. Closing it closes the card (onClose
  // updates the URL). It's removed rather than closed when the URL changes
  // (e.g. the Back button), so focus is put back on what opened it by hand.
  // A ref callback: it runs when the dialog appears; its cleanup, when it goes.
  const dialogMounted = useCallback((dialog) => {
    if (!dialog) return undefined;
    const opener = document.activeElement;
    dialog.showModal();
    // Focus on the card itself, not its first button: on a phone that button
    // would show a focus ring until the next tap. Screen readers still hear
    // the card's name, and Tab goes on to the first button.
    dialog.focus();
    const stopPulling = pullToClose(dialog);
    const unlockPage = lockPage();
    return () => {
      stopPulling();
      unlockPage();
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  // Desktop: the card replaces the list, so focus moves to its title, or
  // keyboard and screen reader users wouldn't know it opened. Not on a page
  // opened straight from a link: the card is already the page, and the
  // browser would draw a focus ring on the title. Stable, so it runs only
  // when the title first appears.
  const headingMounted = useCallback((el) => {
    if (el && inline && openedInApp) el.focus({ preventScroll: true });
  }, [inline, openedInApp]);
  const commentsTabRef = useRef(null);
  // The Comments / History tabs at the bottom of the card. History mounts
  // (and loads) the first time it's opened.
  const [tab, setTab] = useState('comments');
  const [historyOpened, setHistoryOpened] = useState(false);
  // Goes up each time the card reloads after a change, so History loads again.
  const [reloads, setReloads] = useState(0);
  const showTab = (name) => {
    setTab(name);
    if (name === 'history') setHistoryOpened(true);
  };
  // The panels: the other tab's is hidden until found; if Find in page
  // reveals it, its tab is selected to match. Rerun when the tab changes.
  const commentsPanel = useCallback((el) => hideUntilFound(el, tab !== 'comments', () => setTab('comments')), [tab]);
  const historyPanel = useCallback((el) => hideUntilFound(el, tab !== 'history', () => {
    setTab('history');
    setHistoryOpened(true);
  }), [tab]);
  // Read out by screen readers (visually hidden): "Report sent", etc.
  const [announcement, setAnnouncement] = useState('');
  const [error, setError] = useState(null);
  const { account } = useAccount();
  // Editing the shop (ShopEditForm). `editDirty`: it has unsaved changes, so
  // closing the card or leaving the form asks first (`confirmingClose`: what
  // Discard then does, 'close' or 'stop'). `notice`: what happened to the last
  // edit, shown at the top of the card.
  const [editing, setEditing] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  const [confirmingClose, setConfirmingClose] = useState(null);
  const [notice, setNotice] = useState(null);
  const [showLinkPrompt, setShowLinkPrompt] = useState(false);
  const editButtonRef = useRef(null);
  // Esc or a tap outside with unsaved edits asks first. (Browsers may skip
  // this when the page hasn't been interacted with since the last time.)
  const handleDialogCancel = (e) => {
    if (!(editing && editDirty)) return;
    e.preventDefault();
    setConfirmingClose('close');
  };
  // A close event arrives a moment after the close. If the dialog has been
  // opened again since (React mounts it twice in development), it's stale.
  const handleDialogClose = (e) => {
    if (!e.currentTarget.open) onClose();
  };
  // Back on the card, focus returns to the Edit button. It's only rendered
  // again after the form closes, so its ref callback does the focusing.
  const refocusEdit = useRef(false);
  const editButtonMounted = (el) => {
    editButtonRef.current = el;
    if (el && refocusEdit.current) {
      refocusEdit.current = false;
      el.focus();
    }
  };

  const [commentBody, setCommentBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [myComments, setMyComments] = useState([]);
  const [deletedIds, setDeletedIds] = useState([]);
  const [myReports, setMyReports] = useState([]);



  if (!plot) return null;

  const shop = detail ? detail.shop : plot.shop;
  const comments = [...myComments, ...(shop?.comments || [])].filter((c) => !deletedIds.includes(c.id));
  const reports = [...myReports, ...(detail?.reports || [])];
  const historyRuns = reportRuns(reports).slice(0, HISTORY_LINES);
  // The server's latest_report already fills in a missing part from earlier
  // reports. A report submitted here is merged on top the same way.
  const serverReport = detail?.latest_report ?? plot.latest_report;
  const myReport = myReports[0];
  const latestReport = myReport
    ? {
        activity: myReport.activity ?? serverReport?.activity ?? null,
        lock: myReport.lock ?? serverReport?.lock ?? null,
        created_at: myReport.created_at,
        // The list reloads after a report, so its score already counts this one.
        score: plot.latest_report?.score ?? serverReport?.score,
      }
    : serverReport;
  const pastShops = detail?.past_shops || [];
  const categoryTags = (shop?.tags ?? []).filter((t) => t.kind === 'category');
  const stockTags = (shop?.tags ?? []).filter((t) => t.kind === 'stock');
  // Closing with unsaved edits asks first.
  const requestClose = () => (editing && editDirty ? setConfirmingClose('close') : onClose());

  // Logged-out visitors get a prompt to link their account instead.
  const startEditing = () => {
    if (!account) return setShowLinkPrompt(true);
    setNotice(null);
    setEditing(true);
  };

  const stopEditing = () => {
    setEditing(false);
    setEditDirty(false);
    setConfirmingClose(null);
  };

  const handleEditCancelled = () => {
    refocusEdit.current = true;
    stopEditing();
  };
  // The header's back arrow: like the form's Cancel.
  const requestStop = () => (editDirty ? setConfirmingClose('stop') : handleEditCancelled());

  // Loads the page again after a change. Comments and reports added here
  // come back with it. The plot list is refreshed too, so search sees it.
  const reload = () => {
    detailResource.refresh().then(() => {
      setMyComments([]);
      setMyReports([]);
      setReloads((n) => n + 1);
    });
    onReported?.();
  };

  const handleEditDone = (result) => {
    refocusEdit.current = true;
    stopEditing();
    setNotice(result);
    if (result.status === 'approved') {
      setAnnouncement('Edit saved.');
      reload();
    } else {
      setAnnouncement('Edit sent for review.');
      reload(); // it shows up under "waiting for review"
    }
  };

  // Right after a Force edit: put the page back. Focus goes to Edit, since
  // the Undo button goes away.
  const undo = async () => {
    try {
      await postJson(`/api/revisions/${notice.id}/undo`, {});
      setNotice({ status: 'undone' });
      setAnnouncement('Edit undone.');
      reload();
      editButtonRef.current?.focus();
    } catch (err) {
      setNotice({ ...notice, error: err.message });
      reload(); // most likely the page changed since: show it as it is now
      editButtonRef.current?.focus();
    }
  };

  // Approved or rejected from the pending list (owners and mods). The page
  // reloads to show the change; focus goes to Edit, as the buttons are gone.
  const handleReviewed = (outcome) => {
    // Not 'approved': that's your own Force edit, with Undo.
    setNotice({ status: outcome === 'approved' ? 'accepted' : 'rejected' });
    setAnnouncement(outcome === 'approved' ? 'Edit approved.' : 'Edit rejected.');
    reload();
    editButtonRef.current?.focus();
  };

  // From the pending list. The button goes away, so focus goes to Edit.
  const withdraw = async (id) => {
    try {
      await postJson(`/api/revisions/${id}/withdraw`, {});
      setNotice({ status: 'withdrawn' });
      setAnnouncement('Suggestion withdrawn.');
      reload();
    } catch (err) {
      setNotice({ status: 'withdrawn', error: err.message });
    }
    editButtonRef.current?.focus();
  };

  const handleSubmitComment = async (e) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setSubmitting(true);
    try {
      // The server returns the saved comment (already approved and linked).
      const saved = await postJson(`/api/plots/${plot.id}/comments`, { body: commentBody.trim() });
      setMyComments((prev) => [saved, ...prev]);
      setCommentBody('');
      setAnnouncement('Comment posted.');
    } catch (err) {
      setError(`Could not submit comment: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReported = (report) => {
    setMyReports((prev) => [report, ...prev]);
    setAnnouncement(`Report sent: ${reportLabel(report)}. Thanks!`);
    onReported?.();
  };

  const handleReportUndone = () => {
    setMyReports((prev) => prev.slice(1));
    setAnnouncement('Report undone.');
    onReported?.();
  };

  // The deleted comment had focus; move it to the Comments tab.
  const handleDeleted = (id) => {
    setDeletedIds((ids) => [...ids, id]);
    setAnnouncement('Comment deleted.');
    commentsTabRef.current?.focus({ preventScroll: true });
  };

  // Fallback for browsers without closedby: a click on the dialog itself but
  // outside its box landed on the backdrop.
  const handleBackdropClick = (e) => {
    if (SUPPORTS_CLOSEDBY || e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) requestClose();
  };

  // The banner's color: the shop's own, when it's a real color (some are
  // still words from the old notes), or else its zone's.
  const bannerColor = [shop?.primary_color, shop?.guild_color].find((c) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c ?? ''))
    ?? ZONE_COLORS[plot.zone] ?? null;

  // `inline` (desktop): the card sits in the page's right column. Otherwise
  // (phones): a bottom sheet dialog over the page.
  const content = (
      <>
        {/* Following (12/24): the refresh and End follow, pinned top left. */}
        {!editing && <FollowControls place="page" />}
        {/* Notion-style: a banner edge to edge at the top (the screenshots, or
            the shop's color), the shop's icon overlapping its bottom edge, the
            name below. Until the full page loads, the list's count keeps the
            screenshots' space, so nothing jumps. The edit view lists them itself. */}
        {!editing && (
          <ShopGallery images={detail || !shop ? shop?.images ?? [] : null} expected={plot.shop?.image_count ?? 0}
            color={bannerColor} />
        )}
        {/* Over the banner's bottom edge: the shop's icon and the mini-map
            beside it (12/22: on desktop too). */}
        {!editing && (
          // A supporter's (Sparkles.jsx): sparkles around the icon, and more
          // over this row each time the pointer comes on.
          <Badges burst={!!shop?.supporter}>
            {shop?.icon && (shop.supporter ? (
              <Sparkles key={plot.id} className="plot-detail__icon-host">
                <img className="plot-detail__shop-icon" src={shop.icon} alt="" width={64} height={64} />
              </Sparkles>
            ) : <img className="plot-detail__shop-icon" src={shop.icon} alt="" width={64} height={64} />)}
            <MiniMap plot={plot} plots={plots} />
          </Badges>
        )}

        {/* The name, then its buttons in one row of same-size icons: star,
            edit and close. They float over the banner, top right, as round
            buttons; while editing (no banner), they sit beside the name. */}
        <div className={`plot-detail__header${editing ? '' : ' plot-detail__header--over'}`}>
          <h2 id="plot-detail-title" ref={headingMounted} tabIndex={-1}>
            {/* A supporter's sparkles go on the name when there's no icon. */}
            {shop?.supporter && !shop.icon && !editing ? (
              <Sparkles key={plot.id}>{displayName(shop)}</Sparkles>
            ) : displayName(shop)}
          </h2>
          <div className="plot-detail__actions">
            {shop && <StarButton plotId={plot.id} name={displayName(shop)} starred={starred.has(plot.id)} />}
            {/* Shown once the full page has loaded: an edit starts from it.
                A vacant plot's form starts at "A new shop is here"; it's the
                only button there, so it keeps its words. While editing, a back
                arrow in its place leaves the form, like its Cancel. */}
            {detail && account !== undefined && (editing ? (
              <button type="button" className="plot-detail__icon-button" ref={editButtonMounted} onClick={requestStop}
                aria-label="Cancel edit" title="Cancel edit">
                <ArrowLeft size={16} aria-hidden="true" />
              </button>
            ) : shop ? (
              <button type="button" className="plot-detail__icon-button" ref={editButtonMounted} onClick={startEditing}
                aria-label="Edit" title="Edit">
                <Pencil size={16} aria-hidden="true" />
              </button>
            ) : (
              <button type="button" className="plot-detail__add-shop" ref={editButtonMounted} onClick={startEditing}>
                <Plus size={14} aria-hidden="true" /> Add shop
              </button>
            ))}
            <button type="button" className="plot-detail__icon-button" onClick={requestClose} aria-label="Close" title="Close">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
        <p className="visually-hidden" role="status">{announcement}</p>

        {showLinkPrompt && !account && (
          <p className="plot-detail__link-prompt">
            <Link to="/account?tab=link">Link your Minecraft account</Link> to edit.
          </p>
        )}

        {confirmingClose && (
          <div className="plot-detail__notice">
            <span>Discard your unsaved edit?</span>
            <div className="plot-detail__notice-actions">
              <button type="button" onClick={confirmingClose === 'close' ? onClose : handleEditCancelled}>Discard</button>
              {/* Focus starts on the safe choice. */}
              <button type="button" autoFocus onClick={() => setConfirmingClose(null)}>Keep editing</button>
            </div>
          </div>
        )}

        {notice && (
          <div className="plot-detail__notice">
            {notice.status === 'pending' ? (
              <span>
                Sent for review.
                {notice.replaced > 0 && ' It replaces your earlier suggestion.'}
              </span>
            ) : notice.status === 'approved' ? (
              <>
                <span>Edit saved.</span>
                {/* Gone once undo turns out to be impossible (the page changed since). */}
                {!notice.error && (
                  <div className="plot-detail__notice-actions">
                    <button type="button" onClick={undo}>Undo</button>
                  </div>
                )}
              </>
            ) : notice.status === 'undone' ? (
              <span>Edit undone.</span>
            ) : notice.status === 'accepted' ? (
              <span>Edit approved.</span>
            ) : notice.status === 'rejected' ? (
              <span>Edit rejected.</span>
            ) : (
              <span>{notice.error ? 'Could not withdraw it.' : 'Suggestion withdrawn.'}</span>
            )}
            {notice.error && <p className="plot-detail__error" role="alert">{notice.error}</p>}
          </div>
        )}

        {!editing && detail?.pending_edits && (
          <PendingEdits edits={detail.pending_edits} catalog={catalog} shopTags={shop?.tags ?? []} onWithdraw={withdraw}
            onReviewed={handleReviewed} />
        )}

        {editing ? (
          <ShopEditForm plot={plot} plots={plots} shop={shop} account={account} catalog={catalog} onDone={handleEditDone}
            onCancel={handleEditCancelled} onDirtyChange={setEditDirty} />
        ) : (
          <>

          <dl className="plot-detail__meta">
            {shop && detail && <ShopMotd plotId={plot.id} shop={shop} account={account} onChanged={reload} />}
            {shop && (
              <>
                <dt>{shop.guild_name ? 'Guild' : 'Owner'}</dt>
                <dd>
                  {ownerLabel(shop)}
                  {shop.supporter && <>{' '}<span className="plot-detail__supporter">(Lofy Supporter)</span></>}
                </dd>
              </>
            )}
            {shop?.maintainers && (
              <>
                <dt>Maintainers</dt>
                <dd>{shop.maintainers}</dd>
              </>
            )}
            {categoryTags.length > 0 && (
              <>
                <dt>{categoryTags.length > 1 ? 'Categories' : 'Category'}</dt>
                {/* Plain words (12/29): the label says they're categories. */}
                <dd>{categoryTags.map((t) => t.name).join(', ')}</dd>
              </>
            )}
            {/* One row (12/22), worded like the mini-map popup. */}
            <dt>Plot</dt>
            <dd><span className="coord">{plot.id}</span> at <span className="coord">{plot.x}, {plot.z}</span></dd>
            {shop?.palette && (
              <>
                <dt>Appearance</dt>
                <dd>{shop.palette}</dd>
              </>
            )}
          </dl>
          {/* Status and the report form, between lines (12/22). */}
          <dl className="plot-detail__meta plot-detail__meta--status">
            <dt>Status</dt>
            <dd className="plot-detail__status">
              {/* A vacant plot has no shop to report on: no history, no report form. */}
              {!shop ? (
                <span>Vacant</span>
              ) : latestReport ? (
                <span>
                  <StatusLabel report={latestReport} />{' '}
                  <span className="plot-detail__muted">{timeAgo(latestReport.created_at)}</span>
                </span>
              ) : (
                <span className="plot-detail__muted">No reports yet</span>
              )}
              {shop && reports.length > 1 && (
                // Repeats in a row as one line (12/21), the last 10 lines.
                <details className="plot-detail__history">
                  <summary>History ({historyRuns.reduce((n, r) => n + r.times.length, 0)})</summary>
                  <ul>
                    {historyRuns.map((r, i) => (
                      <li key={i}>
                        <StatusLabel report={r} /> <span className="plot-detail__muted">{runTimes(r.times)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {shop?.weekly_lock && <WeeklyLine weeklyLock={shop.weekly_lock} />}
              {shop && <ReportForm plotId={plot.id} weeklyLock={shop.weekly_lock} onReported={handleReported}
                onUndone={handleReportUndone} />}
            </dd>
            {/* Foot traffic (12/23), from Dynmap: only once someone has
                visited. Without the shop's own people. */}
            {plot.visits && (
              <>
                <dt>Visitors</dt>
                <dd className="plot-detail__visits">
                  <span>{dayLine(plot.visits)}</span>
                  <span className="plot-detail__muted">
                    {plot.visits.recent} in the last 30 days, {plot.visits.total} all time
                  </span>
                  {plot.visits.recent_seconds > 0 && (
                    <span className="plot-detail__muted">{duration(plot.visits.recent_seconds)} spent here in the last 30 days</span>
                  )}
                  {/* Its chart and more, in the Map layout's Traffic (12/31). */}
                  <Link className="plot-detail__traffic" to={`/traffic/${plot.id}`}>See traffic</Link>
                </dd>
              </>
            )}
          </dl>
          {/* The shop's own words, under a line (12/21: the card lacked a
              "middle" between the facts above and the page's content). */}
          <dl className="plot-detail__meta plot-detail__meta--body">
            {shop && <ShopText shop={shop} tags={stockTags} />}
            {shop?.last_edit_at && (
              <>
                <dt>Last edit</dt>
                <dd className="plot-detail__muted">{timeAgo(shop.last_edit_at)}</dd>
              </>
            )}
          </dl>

          {(error || loadError) && <p className="plot-detail__error" role="alert">{error || loadError}</p>}

          {shop ? (
            <>
              {/* No line above: the tabs' own underline is this section's
                  line (12/29), so there aren't two. */}
              {/* Tabs (Modern Web Guidance): selection on activation, since
                  History loads when opened; arrow keys move between them. */}
              <div className="plot-detail__tabs" role="tablist" aria-label="Comments and history" onKeyDown={moveBetweenTabs}>
                <button type="button" role="tab" id="plot-detail-tab-comments" ref={commentsTabRef}
                  aria-selected={tab === 'comments'} tabIndex={tab === 'comments' ? 0 : -1} onClick={() => showTab('comments')}>
                  Comments
                </button>
                <button type="button" role="tab" id="plot-detail-tab-history"
                  aria-selected={tab === 'history'} tabIndex={tab === 'history' ? 0 : -1} onClick={() => showTab('history')}>
                  History
                </button>
              </div>
              <div role="tabpanel" aria-labelledby="plot-detail-tab-comments" className="plot-detail__tabpanel"
                ref={commentsPanel}>
                {/* <p className="plot-detail__comment-hint">
                  Leave a comment if this shop is different from described.
                </p> */}

                {/* Commenting needs a linked account. Nothing shows while that's still loading. */}
                {account === undefined ? null : !account ? (
                  <p className="plot-detail__link-prompt">
                    <Link to="/account?tab=link">Link your Minecraft account</Link> to comment.
                  </p>
                ) : (
                  <form className="plot-detail__comment-form" onSubmit={handleSubmitComment}>
                    <label htmlFor="plot-detail-comment">
                      Add a comment{' '}
                      <span className="plot-detail__muted">
                        as <strong className="plot-detail__author--linked">{account.name}</strong>
                      </span>
                    </label>
                    <textarea
                      id="plot-detail-comment"
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      required
                    />
                    <button type="submit" disabled={submitting}>
                      {submitting ? 'Posting…' : 'Post comment'}
                    </button>
                  </form>
                )}

                <CommentList
                  comments={comments}
                  interactive
                  onDeleted={handleDeleted}
                />
              </div>
              <div role="tabpanel" aria-labelledby="plot-detail-tab-history" className="plot-detail__tabpanel"
                ref={historyPanel}>
                {historyOpened && <ShopHistory key={reloads} plotId={plot.id} shop={shop} account={account} onRestored={handleEditDone} />}
                <PastShops shops={pastShops} />
              </div>
            </>
          ) : (
            <>
              <hr />
              <h3>History</h3>
              <ShopHistory key={reloads} plotId={plot.id} />
              <PastShops shops={pastShops} />
            </>
          )}

          </>
        )}
      </>
  );

  if (inline) {
    return (
      <section className="plot-detail__sheet plot-detail__sheet--inline" aria-labelledby="plot-detail-title">
        {content}
      </section>
    );
  }
  return (
    <dialog ref={dialogMounted} className="plot-detail__sheet plot-detail__dialog" tabIndex={-1} aria-labelledby="plot-detail-title"
      closedby="any" onClick={handleBackdropClick} onCancel={handleDialogCancel} onClose={handleDialogClose}>
      <SheetHandle />
      {content}
    </dialog>
  );
}

export default PlotDetail;
