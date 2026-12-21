// Weekly update (12/21): the server goes down every Wednesday at 11pm
// Eastern (4am UTC in winter, 3am in summer) and is back around 1am; shops
// set to lock on weekly update lock then. For the 24 hours after 11pm, a
// locked or inactive report may only be the weekly lock, so the card says
// how long ago it was, and the report form warns.

const ZONE = 'America/New_York';
const HOUR = 60 * 60 * 1000;
export const WINDOW_HOURS = 24;

// Eastern time's parts for a moment: weekday (0 Sunday), date, hour, and its
// offset from UTC in minutes (-300 in winter, -240 in summer).
function eastern(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: ZONE, weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', hourCycle: 'h23', timeZoneName: 'longOffset',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  const [, sign, hh, mm] = parts.timeZoneName.match(/GMT([+-])(\d\d):(\d\d)/) ?? [null, '+', '00', '00'];
  return {
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday),
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour),
    offset: (sign === '-' ? -1 : 1) * (Number(hh) * 60 + Number(mm)),
  };
}

// The latest weekly update at or before `now`: the last Wednesday, 11pm Eastern.
export function lastWeeklyUpdate(now = new Date()) {
  const e = eastern(now);
  let back = (e.weekday - 3 + 7) % 7;
  if (back === 0 && e.hour < 23) back = 7; // Wednesday before 11pm: last week's
  // 11pm that Wednesday, Eastern, as UTC. (Clocks change on Sunday mornings,
  // so that Wednesday's offset is the offset now unless a Sunday came between.)
  const guess = Date.UTC(e.year, e.month - 1, e.day - back, 23, 0) - e.offset * 60 * 1000;
  return new Date(Date.UTC(e.year, e.month - 1, e.day - back, 23, 0) - eastern(new Date(guess)).offset * 60 * 1000);
}

// Hours since the last weekly update, while inside its 24-hour window (at
// least 1: "1h"), or null outside it.
export function hoursSinceWeeklyUpdate(now = new Date()) {
  const hours = (now - lastWeeklyUpdate(now)) / HOUR;
  return hours < WINDOW_HOURS ? Math.max(1, Math.floor(hours)) : null;
}
