import { Suspense, use, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BadgeCheck } from 'lucide-react';
import Footer from '../components/Footer';
import Navbar from '../components/Navbar';
import YourEdits from '../components/YourEdits';
import { loadMyComments } from '../lib/myActivity';
import { useAccount } from '../lib/account';
import { formatDate, timeAgo } from '../lib/reports';
import { displayName } from '../lib/plots';
import './AccountPage.css';
import PageTitle from '../components/PageTitle';

async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

function LogInForm({ onForgot }) {
  const { setAccount } = useAccount();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { account } = await postJson('/api/auth/login', { name, password });
      setAccount(account);
      navigate('/market'); // signed in: on to the market (the lander is /)
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="account-form" onSubmit={submit}>
      <label>
        Minecraft username
        <input type="text" autoComplete="username" value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      <label>
        Password
        <input type="password" autoComplete="current-password" value={password}
          onChange={(e) => setPassword(e.target.value)} required />
      </label>
      {error && <p className="account-form__error" role="alert">{error}</p>}
      <button type="submit" className="account-form__submit" disabled={busy}>
        {busy ? 'Logging in…' : 'Log in'}
      </button>
      <button type="button" className="account-form__link" onClick={onForgot}>Forgot password?</button>
    </form>
  );
}

// The verify server runs on the same domain as the site, on Minecraft's default port.
function ServerAddress() {
  const address = window.location.hostname;
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the address is still there to select by hand.
    }
  };

  return (
    <div className="account-address">
      <code>{address}</code>
      <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

function LinkAccountForm({ resetting }) {
  const { setAccount } = useAccount();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { account } = await postJson('/api/auth/claim', { code, password });
      setAccount(account);
      navigate('/market');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div>
      {resetting ? (
        <p className="account-note">
          To set a new password, link your account again. You'll get logged out on other devices.
        </p>
      ) : (
        <p className="account-note">
          Linking verifies you own your Minecraft account. Verified players can contribute to the directory
          through status voting, comments, and page revisions.
        </p>
      )}

      <ol className="account-steps">
        <li>
          In Minecraft (Java 1.20.4+), go to <strong>Multiplayer → Add Server</strong> and enter this address:
          <ServerAddress />
        </li>
        <li>You'll be kicked and given a verification code.</li>
        <li>
          Enter the code below and create a password to use for future logins.
          <form className="account-form" onSubmit={submit}>
            <label>
              Code
              <input type="text" className="account-form__code" autoComplete="one-time-code" autoCapitalize="characters"
                spellCheck={false} maxLength={5} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
                required />
            </label>
            <label>
              {resetting ? 'New password' : 'Create Password'}
              <input type="password" autoComplete="new-password" minLength={8} value={password}
                onChange={(e) => setPassword(e.target.value)} required />
              <span className="account-form__hint">At least 8 characters.</span>
            </label>
            {error && <p className="account-form__error" role="alert">{error}</p>}
            <button type="submit" className="account-form__submit" disabled={busy}>
              {busy ? 'Linking…' : resetting ? 'Set new password' : 'Link account'}
            </button>
          </form>
        </li>
      </ol>
    </div>
  );
}

// The logged-in account page (12/21): who you are on the left (on phones,
// on top), and your activity on the right, as Edits | Comments tabs (the
// same underline tabs as Log in | Link a new account, 12/29). The open tab is in the address
// (?tab=comments), so it survives a refresh; each list loads when shown.
function LoggedInView({ account }) {
  const { logout } = useAccount();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const tab = params.get('tab') === 'comments' ? 'comments' : 'edits';
  const [changingPassword, setChangingPassword] = useState(false);

  const logOut = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="account-home">
      <section className="account-home__me" aria-labelledby="account-title">
        <h2 id="account-title">Account</h2>
        <div className="account-identity">
          {/* Their Minecraft face (lib/heads.js), crisp: 8px per skin pixel. */}
          {account.head_url && (
            <img className="account-identity__face" src={account.head_url} alt="" width={64} height={64} />
          )}
          <span className="account-identity__name">{account.name}</span>
          <BadgeCheck size={18} className="account-identity__check" aria-label="Linked" />
          {account.role !== 'player' && (
            <span className="account-identity__role">{account.role === 'admin' ? 'Admin' : 'Moderator'}</span>
          )}
        </div>
        <dl className="account-meta">
          <dt>UUID</dt>
          <dd><span className="coord">{account.uuid}</span></dd>
          {account.created_at && (
            <>
              <dt>Linked since</dt>
              <dd>{formatDate(account.created_at)}</dd>
            </>
          )}
        </dl>
        <p className="account-note">Your Minecraft account is linked.</p>

        <div className="account-actions">
          <button type="button" onClick={() => setChangingPassword((v) => !v)} aria-expanded={changingPassword}>
            {changingPassword ? 'Cancel' : 'Change password'}
          </button>
          <button type="button" onClick={logOut}>Log out</button>
        </div>

        {changingPassword && (
          <div className="account-change-password">
            <LinkAccountForm resetting />
          </div>
        )}

        <VisitHistory account={account} />
        <DeleteAccount account={account} />
      </section>
      <section className="account-home__activity">
        <nav className="account-tabs" aria-label="Your activity">
          <Link to="?tab=edits" className="account-tabs__link" aria-current={tab === 'edits' ? 'page' : undefined}>Edits</Link>
          <Link to="?tab=comments" className="account-tabs__link" aria-current={tab === 'comments' ? 'page' : undefined}>
            Comments
          </Link>
        </nav>
        {tab === 'edits' ? <YourEdits /> : <YourComments />}
      </section>
    </div>
  );
}

// Visit history on or off (12/31, server/lib/visitLog.js). Off deletes the
// history right away and stops recording; the note says so before the click.
function VisitHistory({ account }) {
  const { setAccount } = useAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const toggle = async (e) => {
    const on = e.target.checked;
    setBusy(true);
    setError(null);
    const res = await fetch('/api/auth/me/visit-history', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ on }),
    });
    setBusy(false);
    if (!res.ok) return setError('Could not save that. Please try again.');
    setAccount({ ...account, visit_history: on });
  };

  return (
    <section className="account-visits">
      <h3>Visit history</h3>
      <label className="account-check">
        <input type="checkbox" checked={account.visit_history !== false} disabled={busy} onChange={toggle}
          aria-describedby="visit-history-note" />
        Record my visits to the market
      </label>
      <p id="visit-history-note" className="account-note">
        Turning this off deletes your visit history and stops future recording.
      </p>
      {error && <p className="account-form__error" role="alert">{error}</p>}
    </section>
  );
}

// Asks for the Minecraft name to be typed before deleting, since it can't be undone.
function DeleteAccount({ account }) {
  const { setAccount } = useAccount();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [deleteVisits, setDeleteVisits] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const matches = typed.trim().toLowerCase() === account.name.toLowerCase();

  const remove = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch('/api/auth/me', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm_name: typed, delete_visits: deleteVisits }),
    });
    if (!res.ok) {
      setBusy(false);
      return setError((await res.json().catch(() => ({}))).error || 'Could not delete your account.');
    }
    setAccount(null);
    navigate('/');
  };

  return (
    <section className="account-delete">
      <h3>Delete account</h3>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)}>Delete my account…</button>
      ) : (
        <form className="account-form" onSubmit={remove}>
          <ul className="account-delete__effects">
            <li>Your comments stay on the site but will show as <strong>Anonymous</strong>.</li>
            <li>Your votes on comments are removed.</li>
            <li>You're logged out everywhere, and this can't be undone.</li>
            <li>You can link your Minecraft account again later as a new account.</li>
          </ul>
          {account.visit_history !== false && (
            <label className="account-check">
              <input type="checkbox" checked={deleteVisits} onChange={(e) => setDeleteVisits(e.target.checked)} />
              Also delete my visit history and stop recording my visits
            </label>
          )}
          <label>
            <span>Type <strong>{account.name}</strong> to confirm</span>
            <input type="text" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
          {error && <p className="account-form__error" role="alert">{error}</p>}
          <div className="account-actions">
            <button type="submit" className="account-delete__confirm" disabled={!matches || busy}>
              {busy ? 'Deleting…' : 'Delete my account'}
            </button>
            <button type="button" onClick={() => { setOpen(false); setTyped(''); }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}

const COMMENTS_PAGE = 10; // 12/21: was 20; ten at a time reads easier

// The logged-in account's comments. Each links to its plot's card; deleting
// asks for confirmation inline. Mounted when its section first opens, so the
// list loads then (useState's initializer, no effect), with Suspense inside.
function YourComments() {
  const [first] = useState(() => loadMyComments());
  return (
    <Suspense fallback={<p className="account-note">Loading…</p>}>
      <CommentList first={first} />
    </Suspense>
  );
}

function CommentList({ first }) {
  const loaded = use(first);
  const [comments, setComments] = useState(loaded.error ? [] : loaded);
  const [shown, setShown] = useState(COMMENTS_PAGE);
  const [confirmingId, setConfirmingId] = useState(null);
  const [error, setError] = useState(null);

  const remove = async (id) => {
    setError(null);
    const res = await fetch(`/api/comments/${id}`, { method: 'DELETE' });
    if (!res.ok) return setError('Could not delete that comment. Please try again.');
    setComments((list) => list.filter((c) => c.id !== id));
    setConfirmingId(null);
  };

  if (loaded.error) return <p className="account-form__error" role="alert">{loaded.error}</p>;

  return (
    <div className="account-comments">
      {comments.length === 0 ? (
        <p className="account-note">You haven't commented yet. Open a shop on the map to leave one.</p>
      ) : (
        <ul>
          {comments.slice(0, shown).map((c) => (
            <li key={c.id}>
              <Link to={`/plot/${c.plot_id}`} className="account-comment">
                <span className="account-comment__shop">
                  {displayName(c)} <span className="coord">{c.plot_id}</span>
                  {c.shop_closed_at && <span className="account-comment__muted"> shop closed</span>}
                </span>
                <span className="account-comment__body">{c.body}</span>
                <span className="account-comment__footer">
                  <span className="account-comment__muted">{timeAgo(c.created_at)}</span>
                  {c.accuracy && (
                    <span className={`account-comment__accuracy account-comment__accuracy--${c.accuracy}`}>
                      {c.accuracy === 'outdated' ? 'Outdated' : 'Accurate'}{' '}
                      <span className="account-comment__muted">{timeAgo(c.accuracy_at)}</span>
                    </span>
                  )}
                </span>
              </Link>
              {confirmingId === c.id ? (
                <div className="account-comment__confirm">
                  <span>Delete this comment?</span>
                  <button type="button" onClick={() => remove(c.id)}>Yes</button>
                  <button type="button" onClick={() => setConfirmingId(null)}>Cancel</button>
                </div>
              ) : (
                <button type="button" className="account-comment__delete" onClick={() => setConfirmingId(c.id)}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="account-form__error" role="alert">{error}</p>}
      {comments.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + COMMENTS_PAGE)}>Load more</button>
      )}
    </div>
  );
}

const TABS = [
  { id: 'login', label: 'Log in' },
  { id: 'link', label: 'Link a new account' },
];

function AccountPage() {
  const { account } = useAccount();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'link' ? 'link' : 'login';
  const [resetting, setResetting] = useState(false);

  const showTab = (id) => {
    setResetting(false);
    setParams(id === 'link' ? { tab: 'link' } : {}, { replace: true });
  };
  const forgotPassword = () => {
    setParams({ tab: 'link' }, { replace: true });
    setResetting(true);
  };

  return (
    <div className="page">
      <PageTitle name="Account" />
      <Navbar />
      <main className={`account-page${account ? ' account-page--wide' : ''}`}>
        {account === undefined ? null : account ? (
          <LoggedInView account={account} />
        ) : (
          <>
            <h2>Account</h2>
            <div className="account-tabs" role="tablist">
              {TABS.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => showTab(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>
            {tab === 'login' ? <LogInForm onForgot={forgotPassword} /> : <LinkAccountForm resetting={resetting} />}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}

export default AccountPage;
