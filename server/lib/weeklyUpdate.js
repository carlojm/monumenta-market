// Weekly update (12/21): every Wednesday at 11pm Eastern; shops set to lock
// then do so when the server is back (~1am). The 24 hours after 11pm are its
// window. (The same rule as client/src/lib/weeklyUpdate.js.)

const ZONE = 'America/New_York';
const HOUR = 60 * 60 * 1000;
const WINDOW_HOURS = 24;

// Eastern time's parts for a moment, and its offset from UTC in minutes.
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

// The latest weekly update at or before `when`: the last Wednesday, 11pm Eastern.
export function lastWeeklyUpdate(when) {
  const e = eastern(when);
  let back = (e.weekday - 3 + 7) % 7;
  if (back === 0 && e.hour < 23) back = 7;
  const guess = Date.UTC(e.year, e.month - 1, e.day - back, 23, 0) - e.offset * 60 * 1000;
  return new Date(Date.UTC(e.year, e.month - 1, e.day - back, 23, 0) - eastern(new Date(guess)).offset * 60 * 1000);
}

// Was `when` within the 24 hours after a weekly update?
export const inWeeklyWindow = (when) => when - lastWeeklyUpdate(when) < WINDOW_HOURS * HOUR;
