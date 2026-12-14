import { Lock, LockOpen } from 'lucide-react';
import { ACTIVITY_LABELS, MAP_CATEGORIES } from '../lib/plots';
import './StatusLabel.css';

const LOCKED_COLOR = MAP_CATEGORIES.find((c) => c.key === 'locked').color;

// A status as an icon and a word (7.8): a padlock, shut (in the map's
// "locked" yellow) or open, then the activity ("Active"). Screen readers get
// the words: "Active, locked". Either part may be missing.
function StatusLabel({ report }) {
  if (!report) return null;
  const { activity, lock } = report;
  const Icon = lock === 'locked' ? Lock : LockOpen;
  return (
    <span className="status-label">
      {lock && (
        <Icon size="0.95em" aria-hidden="true" className="status-label__lock"
          style={lock === 'locked' ? { color: LOCKED_COLOR } : undefined} />
      )}
      {activity ? ACTIVITY_LABELS[activity] : lock === 'locked' ? 'Locked' : 'Unlocked'}
      {activity && lock && <span className="visually-hidden">, {lock}</span>}
    </span>
  );
}

export default StatusLabel;
