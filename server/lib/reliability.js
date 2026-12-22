// How reliably a shop has been open lately (12/21): a score from 0 (closed)
// to 1 (open) from its recent reports, for the color of its map square and
// status. The newest reports count most, so it's forgiving: one fresh good
// report lifts a shop a lot, and one bad one doesn't sink a reliable shop.
import { inWeeklyWindow } from './weeklyUpdate.js';

export const COUNTED = 5; // the last five reports that say something
const HALF_LIFE_DAYS = 14; // a report counts half as much for every 14 days of age
const DAY = 24 * 60 * 60 * 1000;

// What one report says, from 0 to 1; null for one that says nothing about
// open or closed (unclear, vacant).
export function reportValue({ activity, lock }) {
  if (activity === 'unclear' || activity === 'vacant') return null;
  if (activity === 'inactive') return 0;
  if (activity === 'wip') return 0.25; // a little better than inactive
  if (lock === 'locked') return 0.5;
  if (lock === 'unlocked' || activity === 'active') return 1;
  return null;
}

const parseUtc = (s) => new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);

// The score for `reports` (newest first; { activity, lock, created_at }), or
// null when none say anything. Each counted report weighs half the one after
// it, and half again for every HALF_LIFE_DAYS of age, so after a long gap
// the newer ones count for far more. For a shop that locks on weekly update
// (`weeklyLock` 'yes'), a locked report in the day after the update is only
// the weekly lock: it's skipped.
export function reliability(reports, weeklyLock = null, now = new Date()) {
  let total = 0;
  let weights = 0;
  let counted = 0;
  for (const r of reports) {
    if (counted === COUNTED) break;
    const value = reportValue(r);
    if (value === null) continue;
    const at = parseUtc(r.created_at);
    if (weeklyLock === 'yes' && r.lock === 'locked' && r.activity !== 'inactive' && inWeeklyWindow(at)) continue;
    const weight = 0.5 ** counted * 0.5 ** (Math.max(0, now - at) / DAY / HALF_LIFE_DAYS);
    total += value * weight;
    weights += weight;
    counted++;
  }
  return counted ? Math.round((total / weights) * 100) / 100 : null; // two decimals: plenty for a color
}
