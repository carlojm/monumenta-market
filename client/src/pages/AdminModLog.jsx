import { Suspense, use, useRef, useState, useTransition } from 'react';
import RevisionChanges from '../components/RevisionChanges';
import { changedFields } from '../lib/shopFields';
import { dayLabel, loadLog } from '../lib/modLog';
import { parseUtc } from '../lib/reports';
import { adminFetch } from '../lib/adminAuth';

const FILTERS = [['all', 'All'], ['edits', 'Page edits'], ['comments', 'Comments'], ['staff', 'Accounts and tags']];

// Staff: every staff action, comment and page revision, newest first, under
// day headings. A filter or search starts a new request right away (no
// effect): React keeps showing the current list until the new one is ready
// (useTransition), so the page doesn't jump while you type.
// `onReverted`: something was undone from the log (the review queue reloads: a
// revert or a reopen can send a suggestion back to it).
function AdminModLog({ onReverted }) {
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState(() => ({ id: 0, kind: 'all', q: '', promise: loadLog() }));
  const [isPending, startTransition] = useTransition();
  const typing = useRef(null);
  const queries = useRef(0);

  // The request starts here, in the handler: React may run a state updater
  // more than once, so starting it inside setQuery(prev => …) would loop.
  // `again`: the same query loaded again after a change made from the log
  // (a Revert): the same key, so the list stays and focus stays put.
  const run = (next, again = false) => {
    clearTimeout(typing.current);
    if (!again) queries.current += 1;
    const query = { id: queries.current, ...next, promise: loadLog(next) };
    startTransition(() => setQuery(query));
  };
  const choose = (k) => {
    setKind(k);
    run({ kind: k, q: q.trim() });
  };
  // Searches once you pause typing, or at once on Enter.
  const type = (e) => {
    const value = e.target.value;
    setQ(value);
    clearTimeout(typing.current);
    typing.current = setTimeout(() => run({ kind, q: value.trim() }), 300);
  };

  return (
    <div className="admin-modlog">
      <h2>Mod log</h2>
      <div className="admin-modlog__controls">
        <div className="admin-modlog__filters" role="group" aria-label="Show">
          {FILTERS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={kind === key} onClick={() => choose(key)}>{label}</button>
          ))}
        </div>
        <form role="search" onSubmit={(e) => { e.preventDefault(); run({ kind, q: q.trim() }); }}>
          <label className="visually-hidden" htmlFor="modlog-search">Search the mod log</label>
          <input id="modlog-search" type="search" value={q} onChange={type} placeholder="Plot, name or text" maxLength={100} />
        </form>
      </div>
      <div className={isPending ? 'admin-modlog__results admin-modlog__results--busy' : 'admin-modlog__results'} aria-busy={isPending}>
        <Suspense fallback={<p className="admin-modlog__muted">Loading…</p>}>
          {/* A new key per query, so "Load more" starts over. */}
          <LogPages key={query.id} query={query} onChanged={() => { run({ kind: query.kind, q: query.q }, true); onReverted?.(); }} />
        </Suspense>
      </div>
    </div>
  );
}

// The first page (from the query's promise) and any pages loaded after it.
function LogPages({ query, onChanged }) {
  const first = use(query.promise);
  const [more, setMore] = useState([]);
  const [hasMore, setHasMore] = useState(first.hasMore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  if (first.error) return <p role="alert">{first.error}</p>;
  const entries = [...first.entries, ...more];
  if (!entries.length) {
    return <p className="admin-modlog__muted" role="status">{query.q || query.kind !== 'all' ? 'Nothing matches.' : 'Nothing logged yet.'}</p>;
  }

  const loadMore = async () => {
    setLoading(true);
    setError(null);
    const data = await loadLog({ kind: query.kind, q: query.q, offset: entries.length });
    if (data.error) setError(data.error);
    else {
      setMore([...more, ...data.entries]);
      setHasMore(data.hasMore);
    }
    setLoading(false);
  };

  // Consecutive entries from the same day share a heading.
  const days = [];
  for (const e of entries) {
    const day = dayLabel(e.created_at);
    if (days.at(-1)?.day === day) days.at(-1).entries.push(e);
    else days.push({ day, entries: [e] });
  }

  return (
    <>
      {days.map(({ day, entries: list }) => (
        <section key={day} className="admin-modlog__day" aria-label={day}>
          <h3>{day}</h3>
          <ul>
            {list.map((e) => <LogEntry key={e.id} entry={e} onChanged={onChanged} />)}
          </ul>
        </section>
      ))}
      {error && <p role="alert">{error}</p>}
      {hasMore && (
        <button type="button" className="admin-modlog__more" disabled={loading} onClick={loadMore}>
          {loading ? 'Loading…' : 'Load more'}
        </button>
      )}
    </>
  );
}

// --- One entry ---

// What a page revision entry did, after the person's name.
function verb(kind, d) {
  const author = d.author ?? 'a deleted account';
  switch (kind) {
    case 'suggest': return 'suggested';
    case 'publish': return 'Force edited';
    case 'withdraw': return 'withdrew a suggestion';
    case 'approve': return `approved ${author}'s suggestion${d.edited?.length || d.tags_fixed || d.images_fixed ? ', with changes' : ''}`;
    case 'reject': return `rejected ${author}'s suggestion`;
    case 'undo': return `undid Force edit #${d.undid}`;
    case 'revert': return `reverted #${d.undid}`;
    case 'reopen': return `reopened ${author}'s rejected suggestion #${d.reopened}`;
    default: return null;
  }
}


// Which shop and what about it.
function subject(kind, d) {
  const reopened = d.moved_back ? `, and their shop at ${d.moved_back} reopened` : '';
  const back = kind === 'undo' || kind === 'revert';
  if (back && d.action === 'open') return `Brought back ${d.owner}'s shop${reopened}`;
  if (back && d.action === 'vacate') return `${d.shop} closed again${reopened}`;
  if (d.action === 'open') {
    return `New shop by ${d.owner}${d.shop ? `, replacing ${d.shop}` : ''}${d.moved_from ? `, moved from ${d.moved_from}` : ''}`;
  }
  if (d.action === 'vacate') return `${d.shop} closed, the plot is now empty`;
  return `${d.shop}: ${changedFields(d) ?? 'nothing left to change'}`;
}

function LogEntry({ entry: e, onChanged }) {
  const kind = e.action.startsWith('revision.') && e.data ? e.action.slice('revision.'.length) : null;
  const d = e.data ?? {};
  const actor = e.actor ?? 'Admin token';
  const [targetKind, targetId] = (e.target ?? '').split(':');
  const when = parseUtc(e.created_at);
  // The author's note: on a review it's the suggester's, otherwise it's theirs.
  const summaryBy = kind === 'approve' || kind === 'reject' ? d.author ?? 'A deleted account' : actor;

  return (
    <li className="modlog-entry">
      <div className="modlog-entry__head">
        <span>
          <strong>{actor}</strong>
          {!!e.actor_deleted && <span className="admin-modlog__muted"> (deleted account)</span>}
          {kind && ` ${verb(kind, d)}`}
        </span>
        <time className="admin-modlog__muted" dateTime={when.toISOString()} title={when.toLocaleString()}>
          {when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
        </time>
      </div>
      <p className="modlog-entry__what">{kind ? subject(kind, d) : e.details}</p>
      {(targetKind === 'plot' || e.revision_id) && (
        <div className="modlog-entry__where">
          {targetKind === 'plot' && (
            <a href={`/plot/${targetId}`} target="_blank" rel="noreferrer"><span className="coord">{targetId}</span></a>
          )}
          {e.revision_id && <span className="admin-modlog__muted">#{e.revision_id}</span>}
        </div>
      )}
      {d.summary && <Note by={summaryBy} text={d.summary} />}
      {d.note && <Note by={actor} text={d.note} />}
      {d.replaced && <p className="admin-modlog__muted">Replaced their earlier suggestion</p>}
      {d.requeued && <p className="admin-modlog__muted">The suggestion is back in Needs review</p>}
      {d.lost_images > 0 && (
        <p className="admin-modlog__muted">
          Without its {d.lost_images === 1 ? 'image' : `${d.lost_images} images`}: deleted 48 hours after the rejection
        </p>
      )}
      {kind && <RevisionChanges kind={kind} d={d} />}
      {e.restorable && <RestoreComment id={d.comment_id} />}
      {e.undo && <LogUndo undo={e.undo} onChanged={onChanged} />}
    </li>
  );
}

// A comment a moderator deleted, still hidden (2.10): Restore brings it back.
// The button stays, saying "Restored", so focus isn't lost (aria-disabled:
// a disabled button would drop it).
function RestoreComment({ id }) {
  const [state, setState] = useState('idle'); // 'busy' | 'done' | 'idle'
  const [error, setError] = useState('');
  const restore = async () => {
    if (state !== 'idle') return;
    setState('busy');
    setError('');
    const res = await adminFetch(`/api/admin/comments/${id}/restore`, { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return setState('done');
    setState('idle');
    setError(body.error ?? 'Could not restore it.');
  };
  return (
    <div className="modlog-entry__restore">
      <button type="button" onClick={restore} aria-disabled={state !== 'idle'}>
        {state === 'done' ? 'Restored' : state === 'busy' ? 'Restoring…' : 'Restore comment'}
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

// Undo from the Mod log (7.20): Revert a page change, Reopen a rejected
// suggestion, Retire or Bring back a tag, Unban, and so on. The server says
// what's possible (`undo` on the entry): { ready: { label, method, url, body,
// question } }, { done } (already put back) or { problem } (why not). The
// button asks first, since it changes the live site; after it, the log
// reloads in place, and focus moves to what replaced the button.
function LogUndo({ undo, onChanged }) {
  const [step, setStep] = useState('idle'); // 'asking' | 'busy' | 'idle'
  const [error, setError] = useState('');
  const refocus = useRef(false);
  const focusIfAsked = (el) => {
    if (el && refocus.current) {
      refocus.current = false;
      el.focus();
    }
  };

  if (!undo.ready) {
    return <p className="admin-modlog__muted modlog-entry__revert" tabIndex={-1} ref={focusIfAsked}>{undo.done ?? undo.problem}</p>;
  }
  const { label, method, url, body, question } = undo.ready;

  const run = async () => {
    if (step === 'busy') return;
    setStep('busy');
    setError('');
    const res = await adminFetch(url, {
      method,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const answer = await res.json().catch(() => ({}));
    if (!res.ok) {
      setStep('asking');
      return setError(answer.error ?? 'That didn’t work. Please try again.');
    }
    // Stays busy until the reload replaces the buttons.
    refocus.current = true;
    onChanged();
  };

  return (
    <div className="modlog-entry__restore modlog-entry__revert">
      {step === 'idle' ? (
        <button type="button" ref={focusIfAsked} onClick={() => setStep('asking')}>{label}</button>
      ) : (
        <>
          <span className="admin-modlog__muted">{question}</span>
          <button type="button" onClick={run} aria-disabled={step === 'busy'}>{step === 'busy' ? 'Working…' : label}</button>
          {/* Focus starts on the safe choice. */}
          <button type="button" autoFocus aria-disabled={step === 'busy'}
            onClick={() => { if (step === 'busy') return; refocus.current = true; setStep('idle'); }}>
            Cancel
          </button>
        </>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

function Note({ by, text }) {
  return <p className="modlog-entry__note"><span className="admin-modlog__muted">{by}:</span> “{text}”</p>;
}

export default AdminModLog;
