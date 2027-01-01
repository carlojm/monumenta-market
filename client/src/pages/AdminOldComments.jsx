import { useState } from 'react';
import { Link } from 'react-router-dom';
import { adminFetch } from '../lib/adminAuth';
import { displayName } from '../lib/plots';
import { formatDate } from '../lib/reports';
import { createResource, useResource } from '../lib/resource';

// The list loads when the fold-out first opens (lib/resource.js: the first
// reader starts the load), and again after marking.
const oldResource = createResource(() => adminFetch('/api/admin/comments/old')
  .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Could not load comments. Is your admin token still valid?')))));

// Admin → Tools (1/1): comments over a year old that aren't outdated yet,
// all ticked, marked outdated in one go. Each gets an outdated vote from
// you, like pressing the button by hand, so one can still be taken back on
// its page. Kept as the ids you unticked, so "all ticked" is the start.
function AdminOldComments() {
  const { data, error: loadError } = useResource(oldResource);
  const [unticked, setUnticked] = useState(() => new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  if (loadError) return <p className="admin-comments__error">{loadError}</p>;
  if (!data) return <p>Finding old comments…</p>;

  const comments = data.comments;
  const ticked = comments.filter((c) => !unticked.has(c.id));
  const toggle = (id) => setUnticked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const mark = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch('/api/admin/comments/outdated', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ticked.map((c) => c.id) }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error();
      setMessage(`Marked ${result.marked} comments as outdated.`);
      setConfirming(false);
      setUnticked(new Set());
      await oldResource.refresh();
    } catch {
      setError('Could not mark the comments.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-autotag">
      <p className="admin-editor__hint">
        Comments over a year old that aren't marked outdated yet. Untick any that are still right.
      </p>
      {message && <p className="admin-autotag__done" role="status">{message}</p>}
      {error && <p className="admin-comments__error" role="alert">{error}</p>}

      {comments.length === 0 ? (
        <p className="admin-editor__hint">No comments over a year old left to mark.</p>
      ) : (
        <>
          <div className="admin-autotag__bar">
            <span>
              {ticked.length} ticked <span className="admin-autotag__muted">of {comments.length} comments</span>
            </span>
            {confirming ? (
              <span className="admin-autotag__confirm">
                <button type="button" onClick={mark} disabled={busy}>Yes, mark {ticked.length} as outdated</button>
                <button type="button" onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
              </span>
            ) : (
              <span className="admin-autotag__confirm">
                <button type="button" onClick={() => setUnticked(new Set())}>Tick all</button>
                <button type="button" onClick={() => setUnticked(new Set(comments.map((c) => c.id)))}>Untick all</button>
                <button type="button" onClick={() => setConfirming(true)} disabled={ticked.length === 0}>
                  Mark ticked as outdated
                </button>
              </span>
            )}
          </div>

          <ul className="admin-autotag__list">
            {comments.map((c) => (
              <li key={c.id}>
                {/* The whole line is the box's label; the text below describes it. */}
                <label className="admin-old-comments__pick">
                  <input type="checkbox" checked={!unticked.has(c.id)} onChange={() => toggle(c.id)}
                    aria-describedby={`old-comment-${c.id}`} />
                  <span>
                    <strong>{c.author}</strong> on {displayName(c)}{' '}
                    <span className="admin-autotag__muted">{formatDate(c.created_at)}</span>
                  </span>
                </label>
                <p className="admin-autotag__text" id={`old-comment-${c.id}`}>{c.body}</p>
                <Link to={`/plot/${c.plot_id}`} className="admin-autotag__muted">{c.plot_id}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export default AdminOldComments;
