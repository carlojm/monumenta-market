import { useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import AutoHeight from './AutoHeight';
import StatusLabel from './StatusLabel';
import { ACTIVITY_LABELS, LOCKS, cardNames, reportLabel } from '../lib/plots';
import { plotDetailResource, plotsResource, useResource } from '../lib/resource';
import { reportRuns, runTimes, timeAgo } from '../lib/reports';
import './PlotDetail.css';
import './ReportDemo.css';

const UNPICK_AFTER = 400; // ms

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

  // A tap picks a chip; a tap on the picked chip unpicks it. But not within
  // UNPICK_AFTER of picking it (12/29): on phones, fast taps sometimes undid
  // a pick, likely one tap counted twice, and nobody means to unpick a chip
  // that fast. When each chip was last picked is kept in a ref (no render
  // needed), timed by the click's own timestamp. From the latest value, not
  // this render's, in case two taps land before a re-render.
  const pickedAt = useRef({});
  const toggle = (value, set, at) => {
    const tooSoon = at - (pickedAt.current[value] ?? -Infinity) < UNPICK_AFTER;
    set((current) => {
      if (current === value) return tooSoon ? current : null;
      pickedAt.current[value] = at;
      return value;
    });
  };
  const report = () => {
    setMine((list) => [{ activity, lock, created_at: new Date().toISOString() }, ...list]);
    setActivity(null);
    setLock(null);
    onReport?.();
  };

  // What shows under the chips: the Report button once a lock is picked, a
  // hint if only an activity is, else nothing.
  const next = lock ? 'submit' : activity ? 'hint' : null;
  const tap = { scale: 0.95 };

  return (
    <div className="report-demo">
      {/* The card's height follows what's in it (AutoHeight), so a new
          history line or the Report button eases the card open. */}
      <AutoHeight>
        <div className="report-demo__inner">
          <div className="report-demo__head">
            <img src={plot.shop.icon} alt="" width={40} height={40} />
            <p className="report-demo__name">
              {title}
              {owner && <span className="plot-detail__muted">{owner}</span>}
            </p>
            {/* Its plot, so it's clearly not the shop the section links to. */}
            <span className="report-demo__plot">{plot.id}</span>
          </div>
          <div className="report-demo__status">
            {/* role="status": the new status is read out after each report.
                The old and new cross-fade in the same spot (CSS stacks them),
                so the line never empties and the card doesn't jump. */}
            <p role="status" className="report-demo__now-line">
              <AnimatePresence initial={false}>
                <m.span key={latest?.created_at ?? 'none'} className="report-demo__now"
                  initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.2 }}>
                  {latest ? (
                    <>
                      <StatusLabel report={latest} plain />{' '}
                      <span className="plot-detail__muted">{timeAgo(latest.created_at)}</span>
                    </>
                  ) : <span className="plot-detail__muted">No reports yet</span>}
                </m.span>
              </AnimatePresence>
            </p>
            {/* The history itself grows in when it first shows (at the first
                test report), instead of popping in. */}
            <AnimatePresence initial={false}>
              {reports.length > 1 && (
                <m.div key="history" className="report-demo__history-wrap"
                  initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
                  <ul className="report-demo__history">
                    {/* A new line grows in at the top while the one pushed past
                        the last shrinks away, over the same time, so with a full
                        list the height stays put (nothing bumps). A run's key is
                        its oldest time, which a repeat doesn't change, so a repeat
                        updates its line ("×2") instead of adding one. */}
                    <AnimatePresence initial={false}>
                      {reportRuns(reports).slice(0, HISTORY_LINES).map((r) => (
                        <m.li key={`${r.activity}-${r.lock}-${r.times.at(-1)}`} className="report-demo__line"
                          initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
                          <StatusLabel report={r} plain /> <span className="plot-detail__muted">{runTimes(r.times)}</span>
                        </m.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                </m.div>
              )}
            </AnimatePresence>
          </div>
          {/* The real form's parts and words (PlotDetail.jsx ReportForm), but
              its prompt says it's a test. */}
          <div className="plot-detail__report-form">
            <span className="plot-detail__muted">Test the report feature</span>
            <div className="plot-detail__chips" role="group" aria-label="Activity">
              {ACTIVITIES.map((a) => (
                <button key={a} type="button" aria-pressed={activity === a} onClick={(e) => toggle(a, setActivity, e.timeStamp)}>
                  {ACTIVITY_LABELS[a]}
                </button>
              ))}
            </div>
            <div className="plot-detail__chips" role="group" aria-label="Lock">
              {LOCKS.map((l) => (
                <button key={l} type="button" aria-pressed={lock === l} onClick={(e) => toggle(l, setLock, e.timeStamp)}>
                  {l === 'locked' ? 'Locked' : 'Unlocked'}
                </button>
              ))}
            </div>
            {/* They ease in but leave at once (no exit): on Report, the
                button going and the new history line arriving then change
                the card's height together, in one move. */}
            <AnimatePresence initial={false}>
              {next === 'submit' && (
                <m.button key="submit" type="button" className="plot-detail__submit" onClick={report} whileTap={tap}
                  initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
                  {`Report ${reportLabel({ activity, lock })}`}
                </m.button>
              )}
              {next === 'hint' && (
                <m.span key="hint" className="plot-detail__muted"
                  initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
                  Also pick locked or unlocked.
                </m.span>
              )}
            </AnimatePresence>
          </div>
        </div>
      </AutoHeight>
    </div>
  );
}

export default ReportDemo;
