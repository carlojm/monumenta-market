import { Lock, LockOpen } from 'lucide-react';
import { ACTIVITY_LABELS, SCORE_STEPS, scoreStep } from '../lib/plots';
import './StatusLabel.css';

// The padlock (12/21), in the score steps' colors so it matches the map:
// red for anything inactive (inactive outranks the lock, as before); for
// unclear, red when locked and yellow when not (never a confident green);
// otherwise yellow when locked, green when unlocked.
const RED = SCORE_STEPS[0].text;
const YELLOW = SCORE_STEPS[3].text;
const GREEN = SCORE_STEPS.at(-1).text;
function lockColor(activity, lock) {
  if (activity === 'inactive') return RED;
  if (activity === 'unclear') return lock === 'locked' ? RED : YELLOW;
  return lock === 'locked' ? YELLOW : GREEN;
}

// A status as an icon and a word (7.8): a padlock, shut or open, then the
// activity ("Active"). Screen readers get the words: "Active, locked".
// Either part may be missing. With a score (a shop's current status), the
// words take its step's color (12/21: how reliably it has been open lately).
function StatusLabel({ report }) {
  if (!report) return null;
  const { activity, lock } = report;
  const Icon = lock === 'locked' ? Lock : LockOpen;
  // "Unclear" with no score (nothing else reported) reads red (12/21).
  const color = scoreStep(report.score)?.text ?? (report.score === null && activity === 'unclear' ? RED : undefined);
  return (
    <span className="status-label" style={color ? { color } : undefined}>
      {lock && (
        <Icon size="0.95em" aria-hidden="true" className="status-label__lock" style={{ color: lockColor(activity, lock) }} />
      )}
      {activity ? ACTIVITY_LABELS[activity] : lock === 'locked' ? 'Locked' : 'Unlocked'}
      {activity && lock && <span className="visually-hidden">, {lock}</span>}
    </span>
  );
}

export default StatusLabel;
