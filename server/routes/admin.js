// server/routes/admin.js
//
// Admin-only account management, mounted at /api/admin.
//   GET /accounts?q=&offset=     newest first, 50 per page; q matches name or UUID
//   PUT /accounts/:id/role {role} 'player' | 'moderator' (admins come from .env)
//   PUT /accounts/:id/supporter {supporter} true | false (lib/supporters.js)
//   PUT /accounts/:id/ban {reason?, delete_comments?}   ban (logs them out everywhere)
//   DELETE /accounts/:id/ban    unban
//   GET /modlog?kind=&q=&offset= staff actions, comments and page revisions, newest first (moderators too)
//                                kind: all | edits | comments | staff; q matches a plot, a name or any text
//                                a comment.delete entry whose comment is still hidden has `restorable`
//   GET /heads                   the player-head check's progress: {job} (null if none ran since the server started)
//   POST /heads/check            check every player shop's head with Mojang, in the background (7.35); 409 if running
//   GET /map-image               the Dynmap image job's progress and the current image: {job, image}
//   POST /map-image/refresh      fetch the Dynmap tiles now, in the background (12/23); 409 if running
//   GET /comments/old            comments over a year old on open shops, not yet outdated: {comments} (1/1)
//   POST /comments/outdated {ids} an outdated vote from the admin on each of those; {marked}

import express from 'express';
import db from '../db/init.js';
import { endAllSessions, roleOf } from '../lib/auth.js';
import { requireAdmin, requireModerator } from '../middleware/adminAuth.js';
import { logModAction } from '../lib/modlog.js';
import { NOT_OUTDATED } from '../lib/comments.js';
import { undoCheck } from '../lib/revisions.js';
import { headJob, startHeadJob } from '../lib/heads.js';
import { mapImage, mapJob, startMapJob } from '../lib/dynmapMap.js';

// requireAdmin goes on each route, not router.use(): this router is mounted at
// /api/admin, which also has moderator routes (comments, images) in index.js.
const router = express.Router();

const PAGE = 50;
// Only these columns ever leave the server (never password_hash).
const ACCOUNT_COLUMNS = `
  a.id, a.uuid, a.name, a.role, a.supporter, a.created_at, a.banned_at, a.ban_reason,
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
const withRole = (a) => ({ ...a, role: roleOf(a), supporter: !!a.supporter });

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
      role === 'moderator' ? `Made ${account.name} a moderator` : `Removed moderator from ${account.name}`,
      { data: { from: account.role, to: role } });
  }
  res.json(withRole(getAccount.get(account.id)));
});

// Supporter (1/1): someone who donated and asked to be shown. Their shops
// sparkle and their name gets "(Lofy Supporter)" (lib/supporters.js).
router.put('/accounts/:id/supporter', requireAdmin, (req, res) => {
  const { supporter } = req.body;
  if (typeof supporter !== 'boolean') return res.status(400).json({ error: 'supporter must be true or false' });
  const account = getAccount.get(req.params.id);
  if (!account) return res.status(404).json({ error: 'Account not found' });

  db.prepare('UPDATE accounts SET supporter = ? WHERE id = ?').run(supporter ? 1 : 0, account.id);
  if (supporter !== !!account.supporter) {
    logModAction(req, 'account.supporter', `account:${account.id}`,
      supporter ? `Made ${account.name} a supporter` : `Removed supporter from ${account.name}`,
      { data: { to: supporter } });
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
      `Banned ${account.name}${reason ? ` (${reason})` : ''}${removed ? ` and deleted ${removed} comment${removed === 1 ? '' : 's'}` : ''}`,
      { data: { deleted_comments: removed || null } });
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
  staff: ['account.%', 'tag.%', 'heads.%', 'problem.%'],
};
const modLogPage = db.prepare(`
  SELECT m.id, m.action, m.target, m.details, m.revision_id, m.data, m.created_at,
    COALESCE(a.name, m.actor_name) AS actor,
    (m.account_id IS NULL AND m.actor_name IS NOT NULL) AS actor_deleted
  FROM mod_log m LEFT JOIN accounts a ON a.id = m.account_id
  WHERE (@all = 1 OR m.action LIKE @p1 OR m.action LIKE @p2 OR m.action LIKE @p3 OR m.action LIKE @p4)
    AND (@q = '' OR COALESCE(a.name, m.actor_name) LIKE @like OR m.target LIKE @like
      OR m.details LIKE @like OR m.data LIKE @like)
  ORDER BY m.created_at DESC, m.id DESC
  LIMIT @limit OFFSET @offset
`);
const isHidden = db.prepare('SELECT 1 FROM comments WHERE id = ? AND deleted_at IS NOT NULL').pluck();

// --- Undo from the Mod log (7.20) ---
//
// Each entry that can be put back gets `undo`, one of:
//   { ready: { label, method, url, body?, question } }  a button (it asks first)
//   { done: 'Reverted by #12' }                         already put back
//   { problem: '...' }                                   why it can't be, now or ever
// An edit is reverted field by field; a new shop or empty plot only while
// it's the last change (undoCheck in lib/revisions.js says what's in the way). Account changes are for admins only.

const REVERTIBLE = ['revision.approve', 'revision.publish', 'revision.undo', 'revision.revert', 'shop.edit', 'shop.open', 'shop.vacate'];
const getRevisionRow = db.prepare('SELECT * FROM revisions WHERE id = ?');
const revertedBy = db.prepare("SELECT id FROM revisions WHERE reverts = ? AND status = 'approved' ORDER BY id DESC LIMIT 1").pluck();
const copiedTo = db.prepare('SELECT id FROM revisions WHERE copied_from = ? ORDER BY id LIMIT 1').pluck();
const imageExists = db.prepare('SELECT 1 FROM images WHERE id = ?').pluck();
const getTagRow = db.prepare('SELECT * FROM tags WHERE id = ?');
const getGroupRow = db.prepare('SELECT * FROM tag_groups WHERE id = ?');
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const post = (url, label, question, extra = {}) => ({ ready: { label, method: 'POST', url, question, ...extra } });

function pageUndo(entry) {
  const revision = getRevisionRow.get(entry.revision_id);
  if (!revision || revision.status !== 'approved') return null;
  // Reverted (and that revert not reverted in turn, which brings it back).
  const later = revertedBy.get(revision.id);
  if (later && !revertedBy.get(later)) return { done: `Reverted by #${later}` };
  const { problem } = undoCheck(revision);
  if (problem) return { problem };
  return post(`/api/revisions/${revision.id}/revert`, 'Revert', 'Put back these changes? Later changes to unaffected fields will stay.');
}

function reopenUndo(entry) {
  const revision = getRevisionRow.get(entry.revision_id);
  if (!revision || revision.status !== 'rejected') return null;
  const copy = copiedTo.get(revision.id);
  if (copy) return { done: `Reopened as #${copy}` };
  const proposed = revision.proposed ? JSON.parse(revision.proposed) : null;
  const images = [...(proposed?.image_ids ?? []), ...(proposed?.icon_id ? [proposed.icon_id] : [])];
  const gone = images.filter((id) => !imageExists.get(id)).length;
  const note = gone ? ' Its images were deleted 48 hours after the rejection, so it comes back without them.' : '';
  return post(`/api/revisions/${revision.id}/reopen`, 'Reopen', `Send this suggestion back to Needs review?${note}`);
}

function tagUndo(entry, data) {
  const id = Number((entry.target ?? '').split(':')[1]);
  if (entry.action === 'tag.group_color') {
    const group = getGroupRow.get(id);
    if (!group || !data || !('from' in data)) return { problem: 'This entry is from before undo, so change the color in Tags instead.' };
    if ((group.color ?? null) !== (data.to ?? null)) return { problem: 'The color has changed since.' };
    return { ready: { label: 'Undo', method: 'PUT', url: `/api/admin/tag-groups/${id}`, body: { color: data.from ?? '' },
      question: `Set the color back to ${data.from ?? 'none'}?` } };
  }
  if (entry.action === 'tag.reject') return { problem: "A rejected tag suggestion is deleted, so it can't be brought back. Add the tag instead." };
  if (entry.action === 'heads.check') return { problem: "Head checks can't be undone here. Check a shop's History to see changes." };
  if (entry.action === 'tag.auto') return { problem: "Auto-tagging can't be undone in one step. Each shop's History shows the tags it added." };
  const tag = getTagRow.get(id);
  if (!tag) return null;
  if (['tag.add', 'tag.approve', 'tag.restore'].includes(entry.action)) {
    if (tag.status !== 'approved') return { done: 'Retired since' };
    return post(`/api/admin/tags/${id}/retire`, 'Retire tag', `Retire "${tag.name}"? It's hidden everywhere, but stays on its shops for if it comes back.`);
  }
  if (entry.action === 'tag.retire') {
    if (tag.status !== 'retired') return { done: 'Brought back since' };
    return post(`/api/admin/tags/${id}/restore`, 'Bring back', `Bring back "${tag.name}"?`);
  }
  if (entry.action === 'tag.edit') {
    if (!data?.before) return { problem: 'This entry is from before undo, so edit the tag in Tags instead.' };
    const now = { name: tag.name, aliases: JSON.parse(tag.aliases), group_id: tag.group_id ?? null, color: tag.color ?? null };
    if (!sameJson(now, data.after)) return { problem: 'The tag has changed since.' };
    return { ready: { label: 'Undo', method: 'PUT', url: `/api/admin/tags/${id}`,
      body: { ...data.before, color: data.before.color ?? '' }, question: `Put "${tag.name}" back as it was?` } };
  }
  return null;
}

function accountUndo(entry, data, viewer) {
  const id = Number((entry.target ?? '').split(':')[1]);
  const account = getAccount.get(id);
  if (!account) return null;
  if (roleOf(viewer) !== 'admin') return { problem: 'Only an admin can undo this.' };
  if (entry.action === 'account.ban') {
    if (!account.banned_at) return { done: 'Unbanned since' };
    const lost = data?.deleted_comments ? ` Their ${data.deleted_comments} deleted comment${data.deleted_comments === 1 ? '' : 's'} can't be brought back.` : '';
    return { ready: { label: 'Unban', method: 'DELETE', url: `/api/admin/accounts/${id}/ban`, question: `Unban ${account.name}?${lost}` } };
  }
  if (entry.action === 'account.unban') {
    if (account.banned_at) return { done: 'Banned again since' };
    return { ready: { label: 'Ban again', method: 'PUT', url: `/api/admin/accounts/${id}/ban`, body: {}, question: `Ban ${account.name} again?` } };
  }
  if (entry.action === 'account.supporter') {
    if (!!account.supporter !== data?.to) return { problem: 'It has changed since.' };
    return { ready: { label: 'Undo', method: 'PUT', url: `/api/admin/accounts/${id}/supporter`, body: { supporter: !data.to },
      question: data.to ? `Remove supporter from ${account.name}?` : `Make ${account.name} a supporter again?` } };
  }
  if (entry.action === 'account.role') {
    if (!data?.to) return { problem: 'This entry is from before undo, so change the role in Accounts instead.' };
    if (account.role !== data.to) return { problem: 'Their role has changed since.' };
    const back = data.from === 'moderator' ? 'a moderator' : 'a player';
    return { ready: { label: 'Undo', method: 'PUT', url: `/api/admin/accounts/${id}/role`, body: { role: data.from },
      question: `Make ${account.name} ${back} again?` } };
  }
  return null;
}

// A moderator's MOTD removal (7.31): Undo puts the same text back, while
// the shop has no MOTD of its own since.
const currentShopOn = db.prepare('SELECT * FROM shops WHERE plot_id = ? AND closed_at IS NULL');
function motdUndo(entry, data) {
  const plot = entry.target?.replace(/^plot:/, '');
  const shop = plot && currentShopOn.get(plot);
  if (!shop || shop.id !== data?.shop_id) return null;
  if (shop.motd === data.text && shop.motd_posted_at === data.posted_at) return { done: 'Put back since' };
  if (shop.motd) return null;
  return { ready: { label: 'Undo', method: 'POST', url: `/api/plots/${plot}/motd/restore`, body: { revision_id: entry.revision_id },
    question: 'Put this MOTD back?' } };
}

function undoFor(entry, data, viewer) {
  let undo = null;
  if (REVERTIBLE.includes(entry.action) && entry.revision_id) undo = pageUndo(entry);
  else if (entry.action === 'revision.reject' && entry.revision_id) undo = reopenUndo(entry);
  else if (entry.action.startsWith('tag.') && entry.action !== 'tag.suggest') undo = tagUndo(entry, data);
  else if (entry.action.startsWith('account.')) undo = accountUndo(entry, data, viewer);
  else if (entry.action === 'shop.motd_remove' && entry.revision_id) undo = motdUndo(entry, data);
  else if (entry.action === 'comment.delete_own') undo = { problem: "Deleted by its author, so it's gone." };
  return undo ? { undo } : {};
}

router.get('/modlog', requireModerator, (req, res) => {
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  const patterns = LOG_KINDS[req.query.kind] ?? [];
  const [p1, p2, p3, p4] = [...patterns, '', '', '', ''];
  const q = String(req.query.q ?? '').trim().slice(0, 100);
  const rows = modLogPage.all({ all: patterns.length ? 0 : 1, p1, p2, p3, p4, q, like: `%${q}%`, limit: PAGE + 1, offset });
  const entries = rows.slice(0, PAGE).map((e) => {
    const data = e.data == null ? null : JSON.parse(e.data);
    // A deleted comment that's still hidden can be restored from its entry.
    const restorable = e.action === 'comment.delete' && !!data?.comment_id && !!isHidden.get(data.comment_id);
    return { ...e, data, ...(restorable && { restorable }), ...undoFor(e, data, req.account) };
  });
  res.json({ entries, hasMore: rows.length > PAGE });
});

// --- Player heads (7.35, admin Tools) ---

router.get('/heads', requireAdmin, (req, res) => res.json({ job: headJob() }));

router.post('/heads/check', requireAdmin, (req, res) => {
  const job = startHeadJob(req.account);
  if (!job) return res.status(409).json({ error: 'A head check is already running.' });
  res.status(202).json({ job });
});

// --- The Dynmap map image (12/23, admin Tools) ---

router.get('/map-image', requireAdmin, (req, res) => res.json({ job: mapJob(), image: mapImage() }));

router.post('/map-image/refresh', requireAdmin, (req, res) => {
  const job = startMapJob();
  if (!job) return res.status(409).json({ error: 'The map image is already being made.' });
  res.status(202).json({ job });
});

// --- Old comments (1/1) ---
// Comments from before a year ago, marked outdated in one go: an outdated
// vote from the admin on each, the same as pressing the button by hand, so
// each can still be taken back on its page. Only player comments on open
// shops (closed shops' comments aren't shown) that aren't outdated already.
const OLD = `c.is_system = 0 AND c.deleted_at IS NULL AND s.closed_at IS NULL
  AND c.created_at < datetime('now', '-1 year') AND ${NOT_OUTDATED}`;
const oldComments = db.prepare(`
  SELECT c.id, c.body, c.created_at, COALESCE(a.name, c.author, 'Anonymous') AS author,
    s.plot_id, s.owner, s.shop_name, s.guild_name
  FROM comments c JOIN shops s ON s.id = c.shop_id LEFT JOIN accounts a ON a.id = c.account_id
  WHERE ${OLD} ORDER BY c.created_at, c.id
`);
const isOld = db.prepare(`SELECT 1 FROM comments c JOIN shops s ON s.id = c.shop_id WHERE c.id = ? AND ${OLD}`).pluck();
const voteOutdated = db.prepare("INSERT INTO comment_votes (comment_id, account_id, vote) VALUES (?, ?, 'outdated')");
const MAX_OUTDATED = 2000;

router.get('/comments/old', requireAdmin, (req, res) => res.json({ comments: oldComments.all() }));

router.post('/comments/outdated', requireAdmin, (req, res) => {
  const { ids } = req.body ?? {};
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_OUTDATED || !ids.every(Number.isInteger)) {
    return res.status(400).json({ error: `ids must be a list of 1 to ${MAX_OUTDATED} comment ids` });
  }
  const marked = db.transaction(() => {
    const todo = [...new Set(ids)].filter((id) => isOld.get(id)); // skips any changed since the list loaded
    for (const id of todo) voteOutdated.run(id, req.account?.id ?? null);
    if (todo.length) {
      logModAction(req, 'comment.outdated', null, `Marked ${todo.length} old comments as outdated`, { data: { ids: todo } });
    }
    return todo.length;
  })();
  res.json({ marked });
});

export default router;
