// server/routes/admin.js
//
// Admin-only account management, mounted at /api/admin.
//   GET /accounts?q=&offset=     newest first, 50 per page; q matches name or UUID
//   PUT /accounts/:id/role {role} 'player' | 'moderator' (admins come from .env)
//   PUT /accounts/:id/ban {reason?, delete_comments?}   ban (logs them out everywhere)
//   DELETE /accounts/:id/ban    unban
//   GET /modlog?kind=&q=&offset= staff actions, comments and page revisions, newest first (moderators too)
//                                kind: all | edits | comments | staff; q matches a plot, a name or any text
//                                a comment.delete entry whose comment is still hidden has `restorable`

import express from 'express';
import db from '../db/init.js';
import { endAllSessions, roleOf } from '../lib/auth.js';
import { requireAdmin, requireModerator } from '../middleware/adminAuth.js';
import { logModAction } from '../lib/modlog.js';
import { undoCheck } from '../lib/revisions.js';

// requireAdmin goes on each route, not router.use(): this router is mounted at
// /api/admin, which also has moderator routes (comments, images) in index.js.
const router = express.Router();

const PAGE = 50;
// Only these columns ever leave the server (never password_hash).
const ACCOUNT_COLUMNS = `
  a.id, a.uuid, a.name, a.role, a.created_at, a.banned_at, a.ban_reason,
  (SELECT COUNT(*) FROM comments c WHERE c.account_id = a.id AND c.is_system = 0 AND c.deleted_at IS NULL) AS comment_count
`;
const searchAccounts = db.prepare(`
  SELECT ${ACCOUNT_COLUMNS}
  FROM accounts a
  WHERE @q = '' OR a.name LIKE @like OR a.uuid LIKE @like
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT @limit OFFSET @offset
`);

// The role shown is the effective one, so admins from .env show as 'admin'.
const withRole = (a) => ({ ...a, role: roleOf(a) });

router.get('/accounts', requireAdmin, (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  const rows = searchAccounts.all({ q, like: `%${q}%`, limit: PAGE + 1, offset });
  res.json({ accounts: rows.slice(0, PAGE).map(withRole), hasMore: rows.length > PAGE });
});

const ASSIGNABLE_ROLES = ['player', 'moderator'];
const getAccount = db.prepare(`SELECT ${ACCOUNT_COLUMNS} FROM accounts a WHERE a.id = ?`);

router.put('/accounts/:id/role', requireAdmin, (req, res) => {
  const { role } = req.body;
  if (!ASSIGNABLE_ROLES.includes(role)) {
    return res.status(400).json({ error: `role must be one of ${ASSIGNABLE_ROLES.join(', ')}` });
  }
  const account = getAccount.get(req.params.id);
  if (!account) return res.status(404).json({ error: 'Account not found' });
  if (roleOf(account) === 'admin') {
    return res.status(400).json({ error: 'Admins are set in ADMIN_UUIDS in .env, not here.' });
  }

  db.prepare('UPDATE accounts SET role = ? WHERE id = ?').run(role, account.id);
  if (role !== account.role) {
    logModAction(req, 'account.role', `account:${account.id}`,
      role === 'moderator' ? `Made ${account.name} a moderator` : `Removed moderator from ${account.name}`);
  }
  res.json(withRole(getAccount.get(account.id)));
});

// Ban: they're logged out everywhere and can't log in or relink (the ban is on
// the account, which is tied to their Minecraft UUID). Optionally removes all
// their comments too (their votes go with them).
router.put('/accounts/:id/ban', requireAdmin, (req, res) => {
  const account = getAccount.get(req.params.id);
  if (!account) return res.status(404).json({ error: 'Account not found' });
  if (roleOf(account) === 'admin') return res.status(400).json({ error: "Admins can't be banned." });
  const reason = String(req.body.reason ?? '').trim().slice(0, 500) || null;

  const deleted = db.transaction(() => {
    db.prepare('UPDATE accounts SET banned_at = CURRENT_TIMESTAMP, ban_reason = ? WHERE id = ?').run(reason, account.id);
    endAllSessions(account.id);
    const removed = req.body.delete_comments
      ? db.prepare('DELETE FROM comments WHERE account_id = ? AND is_system = 0').run(account.id).changes
      : 0;
    logModAction(req, 'account.ban', `account:${account.id}`,
      `Banned ${account.name}${reason ? ` (${reason})` : ''}${removed ? ` and deleted ${removed} comment${removed === 1 ? '' : 's'}` : ''}`);
    return removed;
  })();

  res.json({ ...withRole(getAccount.get(account.id)), deleted_comments: deleted });
});

router.delete('/accounts/:id/ban', requireAdmin, (req, res) => {
  const account = getAccount.get(req.params.id);
  if (!account) return res.status(404).json({ error: 'Account not found' });
  if (!account.banned_at) return res.status(400).json({ error: "This account isn't banned." });
  db.prepare('UPDATE accounts SET banned_at = NULL, ban_reason = NULL WHERE id = ?').run(account.id);
  logModAction(req, 'account.unban', `account:${account.id}`, `Unbanned ${account.name}`);
  res.json(withRole(getAccount.get(account.id)));
});

// The mod log, newest first, 50 per page. Moderators see it too (3.13).
// Each filter is up to three action patterns; unused slots never match.
const LOG_KINDS = {
  edits: ['revision.%', 'shop.%', 'image.%'],
  comments: ['comment.%'],
  staff: ['account.%', 'tag.%'],
};
const modLogPage = db.prepare(`
  SELECT m.id, m.action, m.target, m.details, m.revision_id, m.data, m.created_at,
    COALESCE(a.name, m.actor_name) AS actor,
    (m.account_id IS NULL AND m.actor_name IS NOT NULL) AS actor_deleted
  FROM mod_log m LEFT JOIN accounts a ON a.id = m.account_id
  WHERE (@all = 1 OR m.action LIKE @p1 OR m.action LIKE @p2 OR m.action LIKE @p3)
    AND (@q = '' OR COALESCE(a.name, m.actor_name) LIKE @like OR m.target LIKE @like
      OR m.details LIKE @like OR m.data LIKE @like)
  ORDER BY m.created_at DESC, m.id DESC
  LIMIT @limit OFFSET @offset
`);
const isHidden = db.prepare('SELECT 1 FROM comments WHERE id = ? AND deleted_at IS NOT NULL').pluck();

// A page change in the log (7.20) can be reverted while it's still the
// last change to its page: `revert: { ready: true }`, or `{ problem }`
// saying why not (an older change waits until the newer ones are reverted).
// Entries that changed a page: approvals, Force edits, undos and reverts,
// and the plot editor's saves.
const REVERTIBLE = ['revision.approve', 'revision.publish', 'revision.undo', 'revision.revert', 'shop.edit', 'shop.open', 'shop.vacate'];
const getRevisionRow = db.prepare('SELECT * FROM revisions WHERE id = ?');
const revertedBy = db.prepare("SELECT id FROM revisions WHERE reverts = ? AND status = 'approved' ORDER BY id DESC LIMIT 1").pluck();
function revertState(entry) {
  if (!REVERTIBLE.includes(entry.action) || !entry.revision_id) return {};
  const revision = getRevisionRow.get(entry.revision_id);
  if (!revision || revision.status !== 'approved') return {};
  // Reverted (and that revert not reverted in turn, which brings it back).
  const later = revertedBy.get(revision.id);
  if (later && !revertedBy.get(later)) return { revert: { done: later } };
  const { problem } = undoCheck(revision);
  return { revert: problem ? { problem } : { ready: true } };
}

router.get('/modlog', requireModerator, (req, res) => {
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  const patterns = LOG_KINDS[req.query.kind] ?? [];
  const [p1, p2, p3] = [...patterns, '', '', ''];
  const q = String(req.query.q ?? '').trim().slice(0, 100);
  const rows = modLogPage.all({ all: patterns.length ? 0 : 1, p1, p2, p3, q, like: `%${q}%`, limit: PAGE + 1, offset });
  const entries = rows.slice(0, PAGE).map((e) => {
    const data = e.data == null ? null : JSON.parse(e.data);
    // A deleted comment that's still hidden can be restored from its entry.
    const restorable = e.action === 'comment.delete' && !!data?.comment_id && !!isHidden.get(data.comment_id);
    return { ...e, data, ...(restorable && { restorable }), ...revertState(e) };
  });
  res.json({ entries, hasMore: rows.length > PAGE });
});

export default router;
