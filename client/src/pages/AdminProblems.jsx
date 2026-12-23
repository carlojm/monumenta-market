import { useState } from 'react';
import { adminFetch } from '../lib/adminAuth';
import { displayName } from '../lib/plots';
import { problemsResource } from '../lib/problems';
import { timeAgo } from '../lib/reports';
import { useResource } from '../lib/resource';

// One report: the message, the shop it's about, when, the email (admins see
// it; moderators see that there is one), and its button.
function Problem({ problem, onToggle }) {
  const p = problem;
  return (
    <li>
      <div className="admin-comments__meta">
        {p.plot_id && (
          <a href={`/plot/${p.plot_id}`} target="_blank" rel="noreferrer">
            <span className="coord">{p.plot_id}</span> {p.owner || p.shop_name ? displayName(p) : null}
          </a>
        )}
        <span className="admin-comments__muted">{timeAgo(p.created_at)}</span>
      </div>
      <p>{p.message}</p>
      <div className="admin-comments__footer">
        {p.email ? <span>{p.email}</span>
          : p.has_email && <span className="admin-comments__muted">Email given (admins only)</span>}
        <button type="button" onClick={() => onToggle(p)}>{p.resolved_at ? 'Not resolved' : 'Resolved'}</button>
      </div>
    </li>
  );
}

// Admin → Problems: open reports first; resolved ones fold away at the end,
// like outdated comments. Resolving clears the email on the server.
function AdminProblems() {
  const { data, error: loadError } = useResource(problemsResource);
  const [error, setError] = useState(null);

  const toggle = async (p) => {
    setError(null);
    const res = await adminFetch(`/api/admin/problems/${p.id}/${p.resolved_at ? 'unresolve' : 'resolve'}`, { method: 'POST' });
    if (!res.ok) return setError('Could not update that report.');
    problemsResource.refresh();
  };

  if (!data) return loadError ? <p className="admin-comments__error">{loadError}</p> : <p>Loading…</p>;
  return (
    <div className="admin-comments admin-problems">
      {(error || loadError) && <p className="admin-comments__error" role="alert">{error || loadError}</p>}
      {data.open.length === 0 ? <p>No problems reported.</p> : (
        <ul>{data.open.map((p) => <Problem key={p.id} problem={p} onToggle={toggle} />)}</ul>
      )}
      {data.resolved.length > 0 && (
        <details className="admin-problems__resolved">
          <summary>Resolved ({data.resolved.length})</summary>
          <ul>{data.resolved.map((p) => <Problem key={p.id} problem={p} onToggle={toggle} />)}</ul>
        </details>
      )}
    </div>
  );
}

export default AdminProblems;
