import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LazyMotion, MotionConfig } from 'motion/react';
import { ChartToggle } from './ChartToggle';
import TrafficPlot from './TrafficPlot';
import BusiestTimes from './BusiestTimes';
import { useResource } from '../lib/resource';
import { RANGES, RANGE_TEXT, stripColor, trafficChartResource, trafficLine } from '../lib/traffic';
import { MAP_CATEGORIES, cardNames } from '../lib/plots';
import { shortDuration } from '../lib/visits';
import './TrafficChart.css';

const loadMotionFeatures = () => import('../lib/motionFeatures').then((mod) => mod.default);
const RANGE_OPTIONS = RANGES.map((key) => ({ key, text: RANGE_TEXT[key] }));
const METRICS = [{ key: 'time', text: 'Time' }, { key: 'visits', text: 'Visitors' }];
// The activity strip's key: the map's colours for what players reported.
const STRIP_KEY = MAP_CATEGORIES.filter((c) => c.key !== 'quiet');
// The whole market's chart: inside the plots only, or anywhere on the island.
const AREAS = [{ key: '_shops', text: 'Inside shops' }, { key: '_island', text: 'Whole island' }];
const OWNERS = [{ key: 'owners', text: 'Maintainers' }];

// Traffic's chart card (12/31), laid out like the Stonks page's: the name,
// its totals for the range, the options, then the bars. `plot`: the picked
// plot, or null for the whole market. `range` and `metric` are App's, shared
// with the list (its sort) and the map's heatmap. `places`: the list's
// numbers for the range, for the totals ({ place: { seconds, visits } }).
// With no plot picked, Inside shops | Whole island picks what "the whole
// market" is. Maintainers (off at first) stacks the time of the shops' owners and maintainers
// on the bars, in another colour; the numbers above leave them out.
function TrafficChart({ plot, range, onRange, metric, onMetric, places }) {
  const [area, setArea] = useState('_shops');
  const [owners, setOwners] = useState(false);
  // Busiest times loads once it's first opened.
  const [weekOpen, setWeekOpen] = useState(false);
  const place = plot?.id ?? area;
  const totals = places?.[place];
  // The island's visits have no owners: everyone there is a visitor.
  const canOwn = place !== '_island';
  const { data, error } = useResource(trafficChartResource(place, range));
  // While a new chart loads, the last one stays up (so the new one can
  // sweep in over it, as on the Stonks page). React's "adjusting state
  // while rendering" pattern, no effect needed.
  const [lastChart, setLastChart] = useState(data);
  if (data && data !== lastChart) setLastChart(data);
  const chart = data ?? lastChart;
  const bars = chart?.bars ?? [];
  const visited = bars.some((b) => b.seconds > 0 || b.visits > 0);
  const title = plot ? cardNames(plot.shop).title : area === '_island' ? 'Whole island' : 'All shops';
  const label = `${title}, ${metric === 'time' ? 'time' : 'visitors'} per ${chart?.interval ?? 'hour'}, ${RANGE_TEXT[range]}`;

  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <section className="traffic-chart" aria-labelledby="traffic-chart-title">
          <div className="traffic-chart__head">
            <div>
              <h3 id="traffic-chart-title">{title}</h3>
              {plot && <p className="traffic-chart__muted">{trafficLine(plot)}</p>}
            </div>
            {plot && (
              <div className="traffic-chart__links">
                <Link to="/traffic">All shops</Link>
                {plot.shop && <Link to={`/plot/${plot.id}`} state={{ fromApp: true }}>Open shop</Link>}
              </div>
            )}
          </div>

          <dl className="traffic-chart__stats">
            <div><dt>Time</dt><dd>{totals ? shortDuration(totals.seconds) : '0m'}</dd></div>
            <div><dt>{range === '24h' ? 'Visitors' : 'Visits'}</dt><dd>{(totals?.visits ?? 0).toLocaleString('en')}</dd></div>
          </dl>

          <div className="traffic-chart__options">
            <ChartToggle label="Range" options={RANGE_OPTIONS} value={range} onChange={onRange} />
            {!plot && <ChartToggle label="Area" options={AREAS} value={area} onChange={setArea} />}
            {/* What the bars show, together at the end (one row on phones). */}
            <div className="traffic-chart__view">
              {/* One button, pressed while the owners show. */}
              {canOwn && <ChartToggle label="Maintainers" options={OWNERS} value={owners ? 'owners' : null} onChange={() => setOwners((o) => !o)} />}
              <ChartToggle label="Chart shows" options={METRICS} value={metric} onChange={onMetric} />
            </div>
          </div>

          {error && <p className="traffic-chart__empty">{error}</p>}
          {!error && data && !visited && <p className="traffic-chart__empty">No visits in this range</p>}
          {!error && chart && visited && (
            <TrafficPlot bars={bars} interval={chart.interval} metric={metric} label={label} status={chart.status ?? null}
              owners={owners && canOwn} />
          )}
          {/* With owners: what the bars' two colours are. */}
          {!error && chart && visited && owners && canOwn && (
            <ul className="traffic-chart__key" aria-hidden="true">
              <li><span className="traffic-chart__swatch traffic-chart__swatch--visitors" />Visitors</li>
              <li><span className="traffic-chart__swatch traffic-chart__swatch--owners" />Maintainers</li>
            </ul>
          )}
          {/* The strip's key, under the chart: what its colours mean, and
              that they're what players reported (the hover card says it in
              words, and screen readers hear it with each bar). */}
          {!error && chart?.status && visited && (
            <ul className="traffic-chart__key" aria-hidden="true">
              <li className="traffic-chart__muted">Reported</li>
              {STRIP_KEY.map((c) => (
                <li key={c.key}>
                  <span className={`traffic-chart__swatch${c.key === 'locked' ? ' traffic-chart__swatch--locked' : ''}`}
                    style={{ background: stripColor(c.color) }} />
                  {c.label}
                </li>
              ))}
            </ul>
          )}
          {!error && !chart && <div className="traffic-chart__empty" />}
          <details className="traffic-chart__more" onToggle={(e) => setWeekOpen(e.currentTarget.open)}>
            <summary>Busiest times</summary>
            {weekOpen && <BusiestTimes place={place} metric={metric} />}
          </details>
        </section>
      </MotionConfig>
    </LazyMotion>
  );
}

export default TrafficChart;
