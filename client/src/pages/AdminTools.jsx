import { useCallback, useRef, useState } from 'react';
import { adminFetch } from '../lib/adminAuth';
import AdminAutoTag from './AdminAutoTag';
import AdminOldComments from './AdminOldComments';
import { timeAgo } from '../lib/reports';

const POLL_MS = 1000;
const FAILED = 'Something went wrong. Please try again.';

// "120 heads added, 3 updated, …": only the counts that aren't 0.
function summary(counts) {
  const parts = [
    [counts.added, (n) => `${n} head${n === 1 ? '' : 's'} added`],
    [counts.updated, (n) => `${n} updated`],
    [counts.renamed, (n) => `${n} owner${n === 1 ? '' : 's'} renamed`],
    [counts.unchanged, (n) => `${n} unchanged`],
    [counts['not-found'], (n) => `${n} not found`],
    [counts.failed, (n) => `${n} failed`],
  ];
  return parts.filter(([n]) => n > 0).map(([n, say]) => say(n)).join(', ');
}

// Player heads (7.35): starts the server's check of every player shop with
// Mojang (lib/heads.js) and follows its progress. The check runs on the
// server, so leaving the tab doesn't stop it; coming back picks it up again.
// The polling starts from the section's ref callback (when it appears, and
// stops when it goes) and from the button: no effect needed.
function PlayerHeads() {
  const [job, setJob] = useState(null);
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(false);
  const shown = useRef(false);
  const watching = useRef(false);

  // Reads the job's progress, and keeps reading while it runs.
  const watch = useCallback(async () => {
    if (watching.current) return;
    watching.current = true;
    try {
      while (shown.current) {
        const res = await adminFetch('/api/admin/heads');
        if (!res.ok) throw new Error(FAILED);
        const { job: now } = await res.json();
        if (shown.current) setJob(now);
        if (!now?.running) break;
        await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
      }
    } catch {
      if (shown.current) setError(FAILED);
    } finally {
      watching.current = false;
    }
  }, []);

  // Stable (12/23), like `watch`: a new function each render makes React run
  // the cleanup and call it again on every render, and each call fetches,
  // which renders again: a request loop.
  const sectionShown = useCallback((el) => {
    if (!el) return undefined;
    shown.current = true;
    watch();
    return () => { shown.current = false; };
  }, [watch]);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      const res = await adminFetch('/api/admin/heads/check', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || FAILED);
      setJob(body.job);
      watch();
    } catch (err) {
      setError(err.message);
    } finally {
      setStarting(false);
    }
  };

  const running = job?.running;
  return (
    <section className="admin-tools__section" ref={sectionShown}>
      <h3>Player heads</h3>
      <p className="admin-editor__hint">
        Gives player shops without an icon their owner's Minecraft head. Also updates heads, names and UUIDs that changed.
      </p>
      <div className="admin-tools__row">
        <button type="button" onClick={start} disabled={running || starting}>Check heads</button>
        {/* Announced as it changes: progress, then the result. */}
        <p className="admin-tools__status" role="status">
          {running && `Checking… ${job.done} of ${job.total} shops`}
          {job && !running && job.stopped === 'busy'
            && `Mojang asked us to slow down. Stopped after ${job.done} of ${job.total} shops. Try again in a few minutes.`}
          {job && !running && !job.stopped && `Done: ${summary(job.counts)}.`}
        </p>
      </div>
      {running && <progress className="admin-tools__progress" max={job.total} value={job.done} aria-hidden="true" />}
      {error && <p className="admin-comments__error">{error}</p>}
    </section>
  );
}

// The Dynmap map image (12/23): fetches the island's tiles now, instead of
// waiting for the daily run (server/lib/dynmapMap.js), and follows it the
// same way as the head check above.
function MapImage() {
  const [state, setState] = useState(null); // { job, image }
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(false);
  const shown = useRef(false);
  const watching = useRef(false);

  const watch = useCallback(async () => {
    if (watching.current) return;
    watching.current = true;
    try {
      while (shown.current) {
        const res = await adminFetch('/api/admin/map-image');
        if (!res.ok) throw new Error(FAILED);
        const now = await res.json();
        if (shown.current) setState(now);
        if (!now.job?.running) break;
        await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
      }
    } catch {
      if (shown.current) setError(FAILED);
    } finally {
      watching.current = false;
    }
  }, []);

  // Stable (12/23), like `watch`: a new function each render makes React run
  // the cleanup and call it again on every render, and each call fetches,
  // which renders again: a request loop.
  const sectionShown = useCallback((el) => {
    if (!el) return undefined;
    shown.current = true;
    watch();
    return () => { shown.current = false; };
  }, [watch]);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      const res = await adminFetch('/api/admin/map-image/refresh', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || FAILED);
      setState((s) => ({ ...s, job: body.job }));
      watch();
    } catch (err) {
      setError(err.message);
    } finally {
      setStarting(false);
    }
  };

  const job = state?.job;
  const running = job?.running;
  return (
    <section className="admin-tools__section" ref={sectionShown}>
      <h3>Map image</h3>
      <p className="admin-editor__hint">
        Fetches the market island from Dynmap and brightens it. Runs by itself every day at 5am UTC.
        {state?.image && ` Last checked ${timeAgo(state.image.checked_at)}.`}
      </p>
      <div className="admin-tools__row">
        <button type="button" onClick={start} disabled={running || starting}>Refresh map image</button>
        <p className="admin-tools__status" role="status">
          {running && `Fetching… ${job.done} of ${job.total} tiles`}
          {job && !running && job.error && `Stopped: ${job.error}. The last image stays.`}
          {job && !running && !job.error && (job.saved ? 'Done: new image saved.' : 'Done: no tiles changed.')}
        </p>
      </div>
      {running && <progress className="admin-tools__progress" max={job.total} value={job.done} aria-hidden="true" />}
      {error && <p className="admin-comments__error">{error}</p>}
    </section>
  );
}

// Admin → Tools (admins only): jobs that change many shops at once.
function AdminTools() {
  const [autoTagOpen, setAutoTagOpen] = useState(false); // only load it when opened
  const [oldOpen, setOldOpen] = useState(false); // the same
  return (
    <div className="admin-tools">
      <PlayerHeads />
      <MapImage />
      <details className="admin-tags__groups" onToggle={(e) => setAutoTagOpen(e.currentTarget.open)}>
        <summary>Auto-tag shops from their descriptions</summary>
        {autoTagOpen && <AdminAutoTag />}
      </details>
      <details className="admin-tags__groups" onToggle={(e) => setOldOpen(e.currentTarget.open)}>
        <summary>Mark old comments as outdated</summary>
        {oldOpen && <AdminOldComments />}
      </details>
    </div>
  );
}

export default AdminTools;
