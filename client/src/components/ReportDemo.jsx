import { useState } from 'react';
import StatusLabel from './StatusLabel';
import { ACTIVITY_LABELS, LOCKS, cardNames, reportLabel } from '../lib/plots';
import { plotDetailResource, plotsResource, useResource } from '../lib/resource';
import { reportRuns, runTimes, timeAgo } from '../lib/reports';
import './PlotDetail.css';
import './ReportDemo.css';

// The demo's chips: the real form's, without Unclear (12/28: not needed here).
const ACTIVITIES = ['active', 'inactive', 'wip'];
const HISTORY_LINES = 4; // the plot page shows 10; a few keeps it compact

// Which shop the demo shows (12/28): a random Active personal shop whose icon
// is its owner's head, not an upload, so the picture is predictable. Any
// personal shop with a head if none is Active. `seed` (0 to 1) is picked
// once per visit, so the choice holds while the plots load and refresh.
function pickPlot(plots, seed) {
  const heads = plots.filter((p) => !p.is_guild && p.shop?.icon && p.shop.icon_is_head);
  const active = heads.filter((p) => p.latest_report?.activity === 'active');
  const pool = active.length ? active : heads;
  return pool.length ? pool[Math.floor(seed * pool.length)] : null;
}

// The report demo on the lander (12/28): the plot page's status, history and
// report form for one real shop, starting from its real reports. Reporting
// here only adds to this demo's own list (nothing is sent), so you can
// report again and again and watch the history group repeats like the real
// one ("just now ×3").
// `onReport`: called after each test report (the section changes its line).
function ReportDemo({ onReport }) {
  const plots = useResource(plotsResource).data;
  const [seed] = useState(Math.random);
  const plot = pickPlot(plots, seed);
  if (!plot) return null;
  // key: a different shop (if the list changes) starts the demo afresh.
  return <DemoCard key={plot.id} plot={plot} onReport={onReport} />;
}

function DemoCard({ plot, onReport }) {
  const detail = useResource(plotDetailResource(plot.id)).data;
  const [mine, setMine] = useState([]); // reports made in the demo, newest first
  const [activity, setActivity] = useState(null);
  const [lock, setLock] = useState(null);

  const theirs = detail?.reports ?? (plot.latest_report ? [plot.latest_report] : []);
  const reports = [...mine, ...theirs];
  // The status: the latest real one carries the shop's score (its color);
  // a demo report has none, so it shows in the plain colors.
  const latest = mine[0] ?? plot.latest_report;
  const { title, owner } = cardNames(plot.shop);

  const toggle = (current, value, set) => set(current === value ? null : value);
  const report = () => {
    setMine((m) => [{ activity, lock, created_at: new Date().toISOString() }, ...m]);
    setActivity(null);
    setLock(null);
    onReport?.();
  };

  return (
    <div className="report-demo">
      <div className="report-demo__head">
        <img src={plot.shop.icon} alt="" width={40} height={40} />
        <p className="report-demo__name">
          {title}
          {owner && <span className="plot-detail__muted">{owner}</span>}
        </p>
        {/* Its plot, so it's clearly not the shop the section links to. */}
        <span className="report-demo__plot plot-detail__muted">{plot.id}</span>
      </div>
      <div className="report-demo__status">
        {/* role="status": the new status is read out after each report. */}
        <p role="status">
          {latest ? (
            <>
              <StatusLabel report={latest} />{' '}
              <span className="plot-detail__muted">{timeAgo(latest.created_at)}</span>
            </>
          ) : <span className="plot-detail__muted">No reports yet</span>}
        </p>
        {reports.length > 1 && (
          <ul className="report-demo__history">
            {reportRuns(reports).slice(0, HISTORY_LINES).map((r, i) => (
              <li key={i}>
                <StatusLabel report={r} /> <span className="plot-detail__muted">{runTimes(r.times)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* The real form's parts and words (PlotDetail.jsx ReportForm), but its
          prompt says it's a test. */}
      <div className="plot-detail__report-form">
        <span className="plot-detail__muted">Test the report feature</span>
        <div className="plot-detail__chips" role="group" aria-label="Activity">
          {ACTIVITIES.map((a) => (
            <button key={a} type="button" aria-pressed={activity === a} onClick={() => toggle(activity, a, setActivity)}>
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
        {(activity || lock) && (
          lock ? (
            <button type="button" className="plot-detail__submit" onClick={report}>
              {`Report ${reportLabel({ activity, lock })}`}
            </button>
          ) : (
            <span className="plot-detail__muted">Also pick locked or unlocked.</span>
          )
        )}
      </div>
    </div>
  );
}

export default ReportDemo;
