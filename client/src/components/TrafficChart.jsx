import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LazyMotion, MotionConfig } from 'motion/react';
import { ChartToggle } from './ChartToggle';
import TrafficPlot from './TrafficPlot';
import { useResource } from '../lib/resource';
import { RANGES, RANGE_TEXT, trafficChartResource, trafficLine } from '../lib/traffic';
import { cardNames } from '../lib/plots';
import { shortDuration } from '../lib/visits';
import './TrafficChart.css';

const loadMotionFeatures = () => import('../lib/motionFeatures').then((mod) => mod.default);
const RANGE_OPTIONS = RANGES.map((key) => ({ key, text: RANGE_TEXT[key] }));
const METRICS = [{ key: 'time', text: 'Time' }, { key: 'visits', text: 'Visitors' }];

// Traffic's chart card (12/31), laid out like the Stonks page's: the name,
// its totals for the range, the options, then the bars. `plot`: the picked
// plot, or null for the whole market. `range` and `metric` are App's, shared
// with the list (its sort) and the map's heatmap. `totals`: the place's
// { seconds, visits } for the range, from the list's numbers.
function TrafficChart({ plot, range, onRange, metric, onMetric, totals }) {
  const place = plot?.id ?? '_shops';
  const { data, error } = useResource(trafficChartResource(place, range));
  // While a new chart loads, the last one stays up (so the new one can
  // sweep in over it, as on the Stonks page). React's "adjusting state
  // while rendering" pattern, no effect needed.
  const [lastChart, setLastChart] = useState(data);
  if (data && data !== lastChart) setLastChart(data);
  const chart = data ?? lastChart;
  const bars = chart?.bars ?? [];
  const visited = bars.some((b) => b.seconds > 0 || b.visits > 0);
  const title = plot ? cardNames(plot.shop).title : 'All shops';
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
            <ChartToggle label="Chart shows" options={METRICS} value={metric} onChange={onMetric} />
          </div>

          {error && <p className="traffic-chart__empty">{error}</p>}
          {!error && data && !visited && <p className="traffic-chart__empty">No visits in this range</p>}
          {!error && chart && visited && <TrafficPlot bars={bars} interval={chart.interval} metric={metric} label={label} />}
          {!error && !chart && <div className="traffic-chart__empty" />}
        </section>
      </MotionConfig>
    </LazyMotion>
  );
}

export default TrafficChart;
