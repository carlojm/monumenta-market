import { Pencil } from 'lucide-react';
import { useRef, useState } from 'react';
import { managesImages } from '../lib/images';
import { maintainersOf } from '../lib/shopFields';
import './ShopMotd.css';

export const MOTD_MAX = 40; // as the server (lib/motd.js); counted like the browser does

// "6 days", "5 hours", "1 minute"
function span(ms) {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / 60000));
  const [n, unit] = minutes >= 1440 ? [Math.floor(minutes / 1440), 'day'] : minutes >= 60 ? [Math.floor(minutes / 60), 'hour'] : [minutes, 'minute'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

// "Expires in 6 days" or "Expired 2 days ago" (null when there's no time:
// taken down).
function expiry(info) {
  if (!info?.expires_at) return null;
  const ms = new Date(info.expires_at).getTime() - Date.now();
  return ms > 0 ? `Expires in ${span(ms)}` : `Expired ${span(ms)} ago`;
}

async function send(url, method, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

// The shop's MOTD (7.31), as the first row of the page's info list: the
// text in quotes. The shop's owner, maintainers and moderators (the people
// who manage its images) also get a pencil (or "Post a MOTD" when there's
// none) that opens the editor in the row: the box with what a MOTD is for
// and the characters remaining, when it expires with Take down (Remove for
// a moderator who doesn't run the shop), Post again after it expired, and
// Post / Cancel. Posting or taking down closes it, and focus goes back to
// the pencil or "Post a MOTD" (a ref callback: whichever appears next).
// `onChanged` reloads the page (and the list, for the card and the status).
function ShopMotd({ plotId, shop, account, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const refocus = useRef(false);
  const info = shop.motd_info;
  const manages = managesImages(account, shop);
  const me = account?.name.toLowerCase();
  const runs = manages && (shop.owner?.toLowerCase() === me || maintainersOf(shop).some((m) => m.toLowerCase() === me));
  if (!shop.motd && !manages) return null;

  const opener = (el) => {
    if (el && refocus.current) {
      refocus.current = false;
      el.focus();
    }
  };
  const close = () => {
    refocus.current = true;
    setEditing(false);
    setText('');
    setError('');
  };
  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
      close();
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const post = (value) => run(() => send(`/api/plots/${plotId}/motd`, 'POST', { text: value }));
  const takeDown = () => run(() => send(`/api/plots/${plotId}/motd`, 'DELETE'));
  const when = expiry(info);

  return (
    <>
      <dt id="plot-detail-motd">MOTD</dt>
      <dd className="shop-motd">
        {(shop.motd || (manages && !editing)) && (
          <p className="shop-motd__shown">
            {shop.motd && <q className="shop-motd__text">{shop.motd}</q>}
            {manages && !editing && (shop.motd ? (
              <button type="button" ref={opener} className="shop-motd__edit" aria-label="Edit MOTD" title="Edit MOTD"
                onClick={() => setEditing(true)}>
                <Pencil size={14} aria-hidden="true" />
              </button>
            ) : (
              <button type="button" ref={opener} className="shop-motd__post-one" onClick={() => setEditing(true)}>Post a MOTD</button>
            ))}
          </p>
        )}

        {editing && (
          <form className="shop-motd__editor" onSubmit={(e) => { e.preventDefault(); if (text.trim()) post(text); }}
            onKeyDown={(e) => {
              // Esc closes the editor only, not the page's dialog around it.
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
            }}>
            {/* One line: Enter posts (the box only wraps long text). */}
            <textarea rows={2} value={text} maxLength={MOTD_MAX} aria-labelledby="plot-detail-motd"
              aria-describedby="shop-motd-help" autoFocus onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.form.requestSubmit(); } }} />
            <p id="shop-motd-help" className="shop-motd__help">
              Owners/Maintainers can post a Message of the Day. This will expire after 7 days. Don&apos;t say anything
              crass! This is only for promoting your shop. {MOTD_MAX - text.length} characters remaining
            </p>
            {shop.motd && (
              <p className="shop-motd__line">
                {when && <span className="plot-detail__muted">{when}</span>}
                <button type="button" onClick={takeDown} disabled={busy}>{runs ? 'Take down' : 'Remove'}</button>
              </p>
            )}
            {!shop.motd && info && (
              <p className="shop-motd__line">
                <q className="shop-motd__old">{info.text}</q>
                {when && <span className="plot-detail__muted">{when}</span>}
                <button type="button" onClick={() => post(info.text)} disabled={busy}>Post again</button>
              </p>
            )}
            <p className="shop-motd__actions">
              <button type="submit" disabled={busy || !text.trim()}>Post</button>
              <button type="button" onClick={close} disabled={busy}>Cancel</button>
            </p>
            {error && <p className="plot-detail__error" role="alert">{error}</p>}
          </form>
        )}
      </dd>
    </>
  );
}

export default ShopMotd;
