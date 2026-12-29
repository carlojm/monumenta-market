import { Suspense, use, useState } from 'react';
import { Link } from 'react-router-dom';
import Footer from '../components/Footer';
import Navbar from '../components/Navbar';
import { useAccount } from '../lib/account';
import AdminPlotEditor from './AdminPlotEditor';
import AdminComments from './AdminComments';
import AdminAccounts from './AdminAccounts';
import AdminModLog from './AdminModLog';
import AdminTags from './AdminTags';
import AdminTools from './AdminTools';
import AdminReview from './AdminReview';
import AdminProblems from './AdminProblems';
import { problemsResource } from '../lib/problems';
import { useResource } from '../lib/resource';
import { loadReview } from '../lib/review';
import PageTitle from '../components/PageTitle';

// The number on the Needs review tab, once the queue has loaded.
function ReviewCount({ promise, reviewed }) {
  const data = use(promise);
  if (data.error) return null;
  return ` (${data.list.filter((e) => e.can_review && !reviewed.includes(e.id)).length})`;
}

// The number on the Problems tab: open reports, once loaded.
function ProblemCount() {
  const { data } = useResource(problemsResource);
  return data ? ` (${data.open.length})` : null;
}

// The tabs, for staff. Needs review comes first and opens by default: it's
// the moderators' main job. Its queue starts loading as soon as this appears
// (in useState's initializer, which runs once), and again on Refresh.
function StaffArea({ account }) {
  const [tab, setTab] = useState('review');
  const [reviewPromise, setReviewPromise] = useState(() => loadReview());
  const [reviewed, setReviewed] = useState([]); // ids approved or rejected since loading
  const refreshReview = () => {
    setReviewPromise(loadReview());
    setReviewed([]);
  };

  return (
    <>
      <div className="admin-page__tabs">
        <button onClick={() => setTab('review')} aria-pressed={tab === 'review'}>
          Needs review
          <Suspense fallback={null}><ReviewCount promise={reviewPromise} reviewed={reviewed} /></Suspense>
        </button>
        <button onClick={() => setTab('plots')} aria-pressed={tab === 'plots'}>Plots</button>
        <button onClick={() => setTab('comments')} aria-pressed={tab === 'comments'}>Comments</button>
        <button onClick={() => setTab('problems')} aria-pressed={tab === 'problems'}>Problems<ProblemCount /></button>
        <button onClick={() => setTab('tags')} aria-pressed={tab === 'tags'}>Tags</button>
        {/* Accounts (making moderators) and Tools (jobs over every shop) are for admins only. */}
        {account.role === 'admin' && (
          <button onClick={() => setTab('accounts')} aria-pressed={tab === 'accounts'}>Accounts</button>
        )}
        {account.role === 'admin' && (
          <button onClick={() => setTab('tools')} aria-pressed={tab === 'tools'}>Tools</button>
        )}
        <button onClick={() => setTab('modlog')} aria-pressed={tab === 'modlog'}>Mod log</button>
      </div>
      {tab === 'review' && (
        <Suspense fallback={<p>Loading…</p>}>
          <AdminReview promise={reviewPromise} reviewed={reviewed}
            onReviewed={(id) => setReviewed((ids) => [...ids, id])} onRefresh={refreshReview} />
        </Suspense>
      )}
      {tab === 'plots' && <AdminPlotEditor />}
      {tab === 'comments' && <AdminComments />}
      {tab === 'problems' && <AdminProblems />}
      {tab === 'tags' && <AdminTags />}
      {tab === 'accounts' && account.role === 'admin' && <AdminAccounts />}
      {tab === 'tools' && account.role === 'admin' && <AdminTools />}
      {/* A Revert can send a suggestion back to Needs review: its count reloads. */}
      {tab === 'modlog' && <AdminModLog onReverted={refreshReview} />}
    </>
  );
}

// Staff only: moderators and admins. Access comes from the logged-in account.
function AdminPage() {
  const { account } = useAccount();
  const isStaff = account && (account.role === 'moderator' || account.role === 'admin');

  return (
    <div className="page">
      <PageTitle name="Admin" />
      <Navbar />
      <div className="admin-page">
        {account === undefined ? null : !account ? (
          <p>
            <Link to="/account">Log in</Link> with a moderator or admin account to use this page.
          </p>
        ) : !isStaff ? (
          <p>You don't have access to this page.</p>
        ) : (
          <StaffArea account={account} />
        )}
      </div>
      <Footer />
    </div>
  );
}

export default AdminPage;
