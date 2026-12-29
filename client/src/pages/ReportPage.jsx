import { useState } from 'react';
import Footer from '../components/Footer';
import Navbar from '../components/Navbar';
import { displayName } from '../lib/plots';
import { plotsResource, useResource } from '../lib/resource';
import './AboutPage.css';
import './ReportPage.css';
import PageTitle from '../components/PageTitle';

const MESSAGE_MAX = 2000; // the server's limit too (routes/problems.js)

// The shop field's suggestions: each shop as "Name (plot)", so two shops
// with the same name can still be told apart.
const shopLabel = (plot) => `${displayName(plot.shop)} (${plot.id})`;

// Report a problem (12/23): anonymous, with an optional shop and an optional
// email for a reply (copyright notices). Staff see these in Admin → Problems.
function ReportPage() {
  const plots = useResource(plotsResource).data;
  const shops = plots.filter((p) => p.shop);
  const [message, setMessage] = useState('');
  const [shop, setShop] = useState('');
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setSent(false);
    const picked = shop.trim() ? shops.find((p) => shopLabel(p) === shop.trim()) : null;
    if (shop.trim() && !picked) return setError('Pick a shop from the list, or leave this empty.');
    setSending(true);
    try {
      const res = await fetch('/api/problems', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, plot_id: picked?.id ?? null, email }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not send the report. Try again.');
      setMessage('');
      setShop('');
      setEmail('');
      setSent(true);
    } catch (err) {
      setError(err.message);
    }
    setSending(false);
  };

  return (
    <div className="page">
      <PageTitle name="Report a problem" />
      <Navbar />
      <main className="about-page report-page">
        <h2>Report a problem</h2>
        <p>Something wrong on the site, or something here that belongs to you? Reports are anonymous.</p>
        {/* Focus moves here once sent, so screen readers hear it. */}
        {sent && (
          <p className="report-page__sent" tabIndex={-1} ref={(el) => el?.focus()}>Thanks for the report.</p>
        )}
        <form className="report-page__form" onSubmit={submit}>
          <label htmlFor="report-message">What's the problem?</label>
          <textarea id="report-message" required rows={6} maxLength={MESSAGE_MAX} value={message}
            onChange={(e) => setMessage(e.target.value)} />

          <label htmlFor="report-shop">Shop (optional)</label>
          <input id="report-shop" type="text" list="report-shops" autoComplete="off" value={shop}
            onChange={(e) => setShop(e.target.value)} />
          <datalist id="report-shops">
            {shops.map((p) => <option key={p.id} value={shopLabel(p)} />)}
          </datalist>

          <label htmlFor="report-email">Email (optional)</label>
          <input id="report-email" type="email" autoComplete="email" maxLength={254} value={email}
            aria-describedby="report-email-hint" onChange={(e) => setEmail(e.target.value)} />
          <p id="report-email-hint" className="about-page__muted report-page__hint">
            Only add an email if you would like a reply, for example to a copyright notice. This is only seen by the admin
            and is deleted when the report is resolved.
          </p>

          {error && <p className="report-page__error" role="alert">{error}</p>}
          <button type="submit" disabled={sending}>{sending ? 'Sending…' : 'Send report'}</button>
        </form>
      </main>
      <Footer />
    </div>
  );
}

export default ReportPage;
