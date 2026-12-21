const COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes

function cooldownKey(plotId) {
  return `report_cooldown_${plotId}`;
}

function readCooldown(plotId) {
  try {
    return Number(localStorage.getItem(cooldownKey(plotId))) || 0;
  } catch {
    return 0;
  }
}

export function canReport(plotId) {
  return Date.now() - readCooldown(plotId) > COOLDOWN_MS;
}

export function recordReport(plotId) {
  try {
    localStorage.setItem(cooldownKey(plotId), String(Date.now()));
  } catch {
    // storage blocked; the cooldown just won't persist
  }
}

// An undone report doesn't count: the player can report again right away.
export function clearReport(plotId) {
  try {
    localStorage.removeItem(cooldownKey(plotId));
  } catch {
    // storage blocked; nothing was saved
  }
}

export function cooldownRemainingMinutes(plotId) {
  const remaining = COOLDOWN_MS - (Date.now() - readCooldown(plotId));
  return Math.max(0, Math.ceil(remaining / 60000));
}

export function parseUtc(dateString) {
  // SQLite's CURRENT_TIMESTAMP is "YYYY-MM-DD HH:MM:SS" with no timezone,
  // but it's UTC. Normalize to ISO so Date parses it as UTC, not local time.
  if (dateString.includes('T') || dateString.endsWith('Z')) {
    return new Date(dateString);
  }
  return new Date(dateString.replace(' ', 'T') + 'Z');
}

export function timeAgo(dateString) {
  const diffMs = Date.now() - parseUtc(dateString).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 60) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 24) return `${months}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

export function formatDate(dateString) {
  return parseUtc(dateString).toLocaleDateString();
}

// A card's report history (12/21): identical reports in a row (the same
// activity and lock) as one line with all their times, newest first:
// [{ activity, lock, times: [created_at, ...] }]. A different report between
// two identical ones keeps them apart.
export function reportRuns(reports) {
  const runs = [];
  for (const r of reports) {
    const last = runs.at(-1);
    if (last && last.activity === (r.activity ?? null) && last.lock === (r.lock ?? null)) last.times.push(r.created_at);
    else runs.push({ activity: r.activity ?? null, lock: r.lock ?? null, times: [r.created_at] });
  }
  return runs;
}

// A run's times, "ago" once at the end: "1d, 5d, 12d ago"; the same time
// over and over as "2mo ago ×3"; a long run as its first four and its
// oldest: "1d, 2d, 3d, 4d … 30d ago".
export function runTimes(times) {
  const counted = [];
  for (const text of times.map(timeAgo)) {
    const last = counted.at(-1);
    if (last?.text === text) last.n++;
    else counted.push({ text, n: 1 });
  }
  const shown = counted.length > 5 ? [...counted.slice(0, 4), null, counted.at(-1)] : counted;
  const word = (c, i) => {
    const text = i === shown.length - 1 ? c.text : c.text.replace(/ ago$/, '');
    return c.n > 1 ? `${text} ×${c.n}` : text;
  };
  return shown.map((c, i) => (c ? word(c, i) : null))
    .reduce((out, w, i) => (w === null ? out : out + (i === 0 ? '' : shown[i - 1] === null ? ' … ' : ', ') + w), '');
}
