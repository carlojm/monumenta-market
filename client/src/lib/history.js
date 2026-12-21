import { changedFields } from './shopFields';

// A plot's history, one page at a time (GET /api/plots/:id/history). Read
// with React's use(), so it never rejects: a failure comes back as { error }.
export function loadHistory(plotId, offset = 0) {
  return fetch(`/api/plots/${plotId}/history?offset=${offset}`)
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(res.statusText))))
    .catch(() => ({ error: 'Could not load the history. Please try again.' }));
}

// An undo or a moderator's revert (7.20) is saved as the change it makes,
// with this summary (server).
export const UNDO = /^(Undo|Revert) of #\d+$/;

// "Tester edited Keywords" and the like, after the name (History and What's new).
export function what(c) {
  if (c.summary && UNDO.test(c.summary)) return c.summary.startsWith('Revert') ? 'reverted a change' : 'undid a change';
  if (c.action === 'open') return `opened a new shop for ${c.owner}${c.moved_from ? `, moved from ${c.moved_from}` : ''}`;
  if (c.action === 'vacate') return `closed ${c.shop ?? 'the shop'}`;
  const fields = changedFields(c);
  return fields ? `edited ${fields}` : 'saved an edit';
}
