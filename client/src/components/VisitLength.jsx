import { useResource } from '../lib/resource';
import { trafficWeekResource, weekSpan } from '../lib/traffic';
import { heat, shortDuration } from '../lib/visits';
import './VisitLength.css';

// The server's groups (server/lib/traffic.js LENGTH_GROUPS), shortest
// first, each in a heatmap colour: longer stays look busier.
const GROUPS = [
  { text: 'Under 1m', color: heat(0.1) },
  { text: '1–5m', color: heat(0.4) },
  { text: '5–15m', color: heat(0.7) },
  { text: '15m+', color: heat(1) },
];
// Fewer visits than this say little: no split.
const ENOUGH = 10;

// "30s", "1m 30s", "12m", "1.5h": visits are sampled every 30 seconds, so
// short ones keep their seconds.
function lengthText(s) {
  if (s < 60) return `${s}s`;
  if (s < 600 && s % 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return shortDuration(s);
}

// Visit length (12/31), in Traffic's chart card: how long visits to the
// place lasted over the last four weeks (as Busiest times, from the same
// data): the typical one, then the share in each group, as a bar and in
// words (screen readers get the words).
function VisitLength({ place }) {
  const { data, error } = useResource(trafficWeekResource(place));
  if (error) return <p className="visit-length__note">{error}</p>;
  if (!data) return <div className="visit-length__wait" />;
  const { visits, median, groups } = data.lengths;
  if (visits < ENOUGH) return <p className="visit-length__note">Too few visits yet to tell</p>;

  const share = groups.map((n) => Math.round((n / visits) * 100));
  return (
    <div className="visit-length">
      <p className="visit-length__line">
        Typical visit: {lengthText(median)}, from {visits.toLocaleString('en')} visits in the {weekSpan(data.days)}
      </p>
      <div className="visit-length__bar" aria-hidden="true">
        {GROUPS.map((g, i) => groups[i] > 0 && (
          <span key={g.text} style={{ flexGrow: groups[i], background: g.color }} />
        ))}
      </div>
      <ul className="visit-length__groups">
        {GROUPS.map((g, i) => (
          <li key={g.text}>
            <span className="visit-length__swatch" style={{ background: g.color }} />
            {g.text}
            <span className="visit-length__share">{share[i]}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default VisitLength;
