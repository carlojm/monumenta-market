import { useRef, useState } from 'react';
import { managesImages } from '../lib/images';
import { maintainersOf } from '../lib/shopFields';
import './ShopMotd.css';

export const MOTD_MAX = 60; // as the server (lib/motd.js); counted like the browser does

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

// The shop's MOTD (7.31), as the first row of the page's info list. Everyone
// sees it while it shows. The shop's owner, maintainers and moderators (the
// people who manage its images) also get the post box, and:
// - while it shows: when it expires, and Take down (a moderator who doesn't
//   run the shop: Remove, which also clears the text);
// - after it expires (or was taken down): Post again.
// `onChanged` reloads the page (and the list, for the card and the status).
function ShopMotd({ plotId, shop, account, onChanged }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = useRef(null);
  const info = shop.motd_info;
  const manages = managesImages(account, shop);
  const me = account?.name.toLowerCase();
  const runs = manages && (shop.owner?.toLowerCase() === me || maintainersOf(shop).some((m) => m.toLowerCase() === me));
  if (!shop.motd && !manages) return null;

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const post = (value) => run(async () => {
    await send(`/api/plots/${plotId}/motd`, 'POST', { text: value });
    setText('');
  });
  // The button goes with it: focus moves to the box.
  const takeDown = () => run(async () => {
    await send(`/api/plots/${plotId}/motd`, 'DELETE');
    field.current?.focus();
  });

  const when = expiry(info);
  const left = MOTD_MAX - text.length;

  return (
    <>
      <dt id="plot-detail-motd">MOTD</dt>
      <dd className="shop-motd">
        {shop.motd && <p className="shop-motd__text">{shop.motd}</p>}
        {manages && shop.motd && (
          <p className="shop-motd__line">
            {when && <span className="plot-detail__muted">{when}</span>}
            <button type="button" onClick={takeDown} disabled={busy}>{runs ? 'Take down' : 'Remove'}</button>
          </p>
        )}
        {manages && !shop.motd && info && (
          <p className="shop-motd__line">
            <span className="shop-motd__old">{info.text}</span>
            {when && <span className="plot-detail__muted">{when}</span>}
            <button type="button" onClick={() => post(info.text)} disabled={busy}>Post again</button>
          </p>
        )}
        {manages && (
          <form className="shop-motd__form" onSubmit={(e) => { e.preventDefault(); post(text); }}>
            <input ref={field} type="text" value={text} maxLength={MOTD_MAX} aria-labelledby="plot-detail-motd"
              aria-describedby="shop-motd-left" onChange={(e) => setText(e.target.value)} />
            <button type="submit" disabled={busy || !text.trim()}>Post</button>
            <span id="shop-motd-left" className="shop-motd__left plot-detail__muted">{left} characters left</span>
          </form>
        )}
        {error && <p className="plot-detail__error" role="alert">{error}</p>}
      </dd>
    </>
  );
}

export default ShopMotd;
