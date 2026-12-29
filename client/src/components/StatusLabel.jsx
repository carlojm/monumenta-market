import { Lock, LockOpen } from 'lucide-react';
import { ACTIVITY_LABELS, SCORE_STEPS, scoreStep, scoreStepIndex } from '../lib/plots';
import './StatusLabel.css';

// The padlock's color (12/21), from the score steps so it matches the map.
// With a score (a shop's current status): one step from the words' color, a
// step greener when unlocked and a step redder when locked (held at the
// ends), so it never clashes with them. Without one (History's lines): red
// for anything inactive (inactive outranks the lock); for unclear, red when
// locked and yellow when not (never a confident green); otherwise yellow when
// locked, green when unlocked.
const RED = SCORE_STEPS[0].text;
const YELLOW = SCORE_STEPS[3].text;
const GREEN = SCORE_STEPS.at(-1).text;
function lockColor(activity, lock, score) {
  // "Unclear" with no score reads red, so its padlock goes by the bottom step.
  const i = scoreStepIndex(score) ?? (score === null && activity === 'unclear' ? 0 : null);
  if (i !== null) {
    const next = Math.min(SCORE_STEPS.length - 1, Math.max(0, i + (lock === 'locked' ? -1 : 1)));
    return SCORE_STEPS[next].text;
  }
  if (activity === 'inactive' || activity === 'unclear') return lock === 'locked' || activity === 'inactive' ? RED : YELLOW;
  return lock === 'locked' ? YELLOW : GREEN;
}

// A status as an icon and a word (7.8): a padlock, shut or open, then the
// activity ("Active"). Screen readers get the words: "Active, locked".
// Either part may be missing. With a score (a shop's current status), the
// words take its step's color (12/21: how reliably it has been open lately).
// plain (12/28, the lander's demo): none of these colors; data-activity and
// data-lock say what it shows, so the page can color it its own way.
function StatusLabel({ report, plain = false }) {
  if (!report) return null;
  const { activity, lock } = report;
  const Icon = lock === 'locked' ? Lock : LockOpen;
  // "Unclear" with no score (nothing else reported) reads red (12/21).
  const color = plain ? undefined
    : scoreStep(report.score)?.text ?? (report.score === null && activity === 'unclear' ? RED : undefined);
  return (
    <span className="status-label" style={color ? { color } : undefined} data-activity={activity ?? undefined} data-lock={lock ?? undefined}>
      {lock && (
        <Icon size="0.95em" aria-hidden="true" className="status-label__lock"
          style={plain ? undefined : { color: lockColor(activity, lock, report.score) }} />
      )}
      {activity ? ACTIVITY_LABELS[activity] : lock === 'locked' ? 'Locked' : 'Unlocked'}
      {activity && lock && <span className="visually-hidden">, {lock}</span>}
    </span>
  );
}

export default StatusLabel;
