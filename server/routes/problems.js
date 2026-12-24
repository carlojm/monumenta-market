// server/routes/problems.js
//
// Report a problem (12/23), mounted at /api. Anyone can send one, signed in or
// not, and it's never tied to an account. It doubles as the copyright
// takedown channel, so it can carry an email for a reply: only admins see
// it, and it's cleared when the problem is resolved (un-resolving doesn't
// bring it back). The message stays out of the Mod log.
//   POST /problems {message, plot_id?, email?}      send one (rate limited by IP)
//   GET  /admin/problems                            staff: {open, resolved}, newest first
//   POST /admin/problems/:id/resolve                staff
//   POST /admin/problems/:id/unresolve              staff

import express from 'express';
import db from '../db/init.js';
import { roleOf } from '../lib/auth.js';
import { logModAction } from '../lib/modlog.js';
import { problems as limit } from '../lib/rateLimits.js';
import { requireModerator } from '../middleware/adminAuth.js';

const router = express.Router();

export const MESSAGE_MAX = 2000;
const EMAIL_MAX = 254;

const insert = db.prepare('INSERT INTO problems (message, plot_id, email) VALUES (?, ?, ?)');
const plotExists = db.prepare('SELECT 1 FROM plots WHERE id = ?').pluck();
// The plot's current shop, so staff see which shop it was about.
const list = db.prepare(`
  SELECT p.id, p.message, p.plot_id, p.email, p.created_at, p.resolved_at,
    s.shop_name, s.guild_name, s.owner
  FROM problems p
  LEFT JOIN shops s ON s.plot_id = p.plot_id AND s.closed_at IS NULL
  ORDER BY p.created_at DESC, p.id DESC
`);
const resolve = db.prepare('UPDATE problems SET resolved_at = CURRENT_TIMESTAMP, email = NULL WHERE id = ? AND resolved_at IS NULL');
const unresolve = db.prepare('UPDATE problems SET resolved_at = NULL WHERE id = ? AND resolved_at IS NOT NULL');

router.post('/problems', limit, (req, res) => {
  const message = String(req.body?.message ?? '').trim();
  const plotId = req.body?.plot_id ? String(req.body.plot_id) : null;
  const email = String(req.body?.email ?? '').trim() || null;
  if (!message) return res.status(400).json({ error: 'Say what the problem is.' });
  if (message.length > MESSAGE_MAX) return res.status(400).json({ error: `Keep it under ${MESSAGE_MAX} characters.` });
  if (plotId && !plotExists.get(plotId)) return res.status(400).json({ error: 'That shop isn\'t on the map.' });
  if (email && (email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return res.status(400).json({ error: 'That email doesn\'t look right.' });
  }
  insert.run(message, plotId, email);
  res.status(201).json({ sent: true });
});

// Admins see the email; moderators only whether there is one.
router.get('/admin/problems', requireModerator, (req, res) => {
  const admin = roleOf(req.account) === 'admin';
  const rows = list.all().map(({ email, ...p }) => ({ ...p, has_email: !!email, ...(admin ? { email } : {}) }));
  res.json({ open: rows.filter((p) => !p.resolved_at), resolved: rows.filter((p) => p.resolved_at) });
});

router.post('/admin/problems/:id/resolve', requireModerator, (req, res) => {
  if (!resolve.run(req.params.id).changes) return res.status(404).json({ error: 'No open problem with that id.' });
  logModAction(req, 'problem.resolve', `problem:${req.params.id}`, 'Resolved a problem report');
  res.json({ resolved: true });
});

router.post('/admin/problems/:id/unresolve', requireModerator, (req, res) => {
  if (!unresolve.run(req.params.id).changes) return res.status(404).json({ error: 'No resolved problem with that id.' });
  logModAction(req, 'problem.unresolve', `problem:${req.params.id}`, 'Marked a problem report not resolved');
  res.json({ resolved: false });
});

export default router;
