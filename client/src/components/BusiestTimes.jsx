import { useState } from 'react';
import { useResource } from '../lib/resource';
import { trafficWeekResource, weekSpan } from '../lib/traffic';
import { heat, shortDuration } from '../lib/visits';
import { hourText } from '../lib/chartTime';
import './BusiestTimes.css';

// The reader's first day of the week (0 is Sunday), from their language
// (Monday when the browser won't say).
function firstDay() {
  try {
    const locale = new Intl.Locale(navigator.language);
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    return (info?.firstDay ?? 1) % 7;
  } catch {
    return 1;
  }
}
const START = firstDay();
const DAYS = Array.from({ length: 7 }, (_, i) => (START + i) % 7);
const HOURS = Array.from({ length: 24 }, (_, h) => h);
// January 4, 2026 was a Sunday.
const dayName = (d, weekday) => new Date(Date.UTC(2026, 0, 4 + d)).toLocaleDateString('en-US', { weekday, timeZone: 'UTC' });
const hourName = (h) => hourText(new Date(2026, 0, 4, h)); // "7pm"

const visitorsText = (n) => `${n.toLocaleString('en', { maximumFractionDigits: 1 })} ${n === 1 ? 'visitor' : 'visitors'}`;
const timeText = (s) => (s < 60 ? `${s}s` : shortDuration(s));

// Busiest times (12/31), in Traffic's chart card: a week of hours, each
// coloured by how busy that weekday and hour usually is (the average over
// the last four weeks, in the reader's time zone). `metric`: 'time' or
// 'visits', the chart's. A table, so screen readers can go by day and
// hour; the line under it names the busiest hour, or the hovered one's
// number.
function BusiestTimes({ place, metric }) {
  const { data, error } = useResource(trafficWeekResource(place));
  const [hover, setHover] = useState(null);
  if (error) return <p className="busiest__note">{error}</p>;
  if (!data) return <div className="busiest__wait" />;
  if (data.days < 7) return <p className="busiest__note">Not enough history yet. Need one week of data.</p>;

  const grid = metric === 'time' ? data.seconds : data.visits;
  const text = metric === 'time' ? timeText : visitorsText;
  let top = { d: 0, h: 0, n: 0 };
  for (const d of DAYS) for (const h of HOURS) if (grid[d][h] > top.n) top = { d, h, n: grid[d][h] };
  if (!top.n) return <p className="busiest__note">No visits in the last 4 weeks</p>;

  const span = weekSpan(data.days);
  // The map's heatmap colours (lib/visits.js), so busy looks the same everywhere.
  const color = (n) => (n ? heat(n / top.n) : undefined);
  // The square under the pointer. Found by position, not by the event's
  // target: a finger dragged across the grid keeps sending its events to
  // the square it first touched.
  const pick = (e) => {
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest('td[data-d]');
    if (cell) setHover({ d: Number(cell.dataset.d), h: Number(cell.dataset.h) });
    else if (e.pointerType === 'mouse') setHover(null);
  };
  // A mouse leaving puts the summary back; a lifted finger leaves its
  // square picked, to read.
  const leave = (e) => { if (e.pointerType === 'mouse') setHover(null); };

  return (
    <div className="busiest">
      <table className="busiest__grid" aria-label={`Busiest times, ${metric === 'time' ? 'time' : 'visitors'} per hour on average, ${span}`}>
        <thead>
          <tr>
            <td />
            {HOURS.map((h) => (
              <th key={h} scope="col">
                <span className={h % 6 ? 'visually-hidden' : 'busiest__hour'}>{hourName(h)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody onPointerDown={pick} onPointerMove={pick} onPointerLeave={leave}>
          {DAYS.map((d) => (
            <tr key={d}>
              <th scope="row"><abbr title={dayName(d, 'long')}>{dayName(d, 'short')}</abbr></th>
              {HOURS.map((h) => (
                <td key={h} data-d={d} data-h={h} style={{ background: color(grid[d][h]) }}
                  className={hover?.d === d && hover?.h === h ? 'busiest__cell--on' : undefined}>
                  <span className="visually-hidden">{text(grid[d][h])}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="busiest__line">
        {hover
          ? `${dayName(hover.d, 'long')} ${hourName(hover.h)}: ${text(grid[hover.d][hover.h])} on average in the ${span}`
          : `Busiest: ${dayName(top.d, 'long')} ${hourName(top.h)}, ${text(top.n)} on average in the ${span}`}
      </p>
    </div>
  );
}

export default BusiestTimes;
