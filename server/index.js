import { TEST_MODE } from './lib/env.js'; // first: settings (.env, or test mode)
import crypto from 'node:crypto';
import express from 'express';
import sharp from 'sharp';
import compression from 'compression';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import './db/applyRestore.js'; // must come before anything that opens the database
import db from './db/init.js';
import { R2_PUBLIC_URL } from './lib/r2.js';
import { requireModerator } from './middleware/adminAuth.js';
import { startVerifyServer } from './lib/verifyServer.js';
import { scheduleBackups } from './lib/backup.js';
import { mapImage, scheduleMapImage } from './lib/dynmapMap.js';
import { NAME, boostLivePlayers, refreshLivePlayers, faceOf, livePlayers, startLivePlayers } from './lib/livePlayers.js';
import { startPlotVisits } from './lib/plotVisits.js';
import { plotTraffic } from './lib/traffic.js';
import { loadAccount } from './lib/auth.js';
import { ACCURACY_COLUMNS, NOT_OUTDATED, VOTER_COLUMN, VOTES, forViewer } from './lib/comments.js';
import { imagesForShop, scheduleImageCleanup } from './lib/images.js';
import { TEST_UPLOADS } from './lib/imageStore.js';
import { logModAction } from './lib/modlog.js';
import * as limits from './lib/rateLimits.js';
import { addLogEntry } from './lib/shopLog.js';
import { SHOP_FIELDS, getCurrentShop, getPlot, getShop } from './lib/shops.js';
import { applyRevision, authorChanged, checkImages, cleanSnapshot, ownersOtherShop, pendingForPlot, recordDirect, recordMove, snapshotOf } from './lib/revisions.js';
import { headAfterSave } from './lib/heads.js';
import {
  KINDS, cleanTag, listTags, sameName, tagsByShop, tagsForShop,
} from './lib/tags.js';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import adminTagRoutes from './routes/adminTags.js';
import revisionRoutes from './routes/revisions.js';
import motdRoutes from './routes/motd.js';
import problemRoutes from './routes/problems.js';
import stonkRoutes from './routes/stonks.js';
import stonkUploadRoutes from './routes/stonkUpload.js';
import trafficRoutes from './routes/traffic.js';
import { listItems } from './lib/stonks.js';
import { isSupporterShop, supporterNames } from './lib/supporters.js';
import { pageMeta, withMeta } from './og/pages.js';
import { OPTION_KEYS, stonkImage } from './og/stonks.js';
import { shopCard, shopImage } from './og/shop.js';
import fs from 'node:fs';
import { liveMotd, motdForOwners } from './lib/motd.js';
import { reliability } from './lib/reliability.js';
import imageRoutes from './routes/images.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3001;

// On Fly every request comes through Fly's proxy, which adds the visitor's
// real IP to X-Forwarded-For. Trusting exactly one hop makes req.ip that IP
// (rate limits count by it). Trusting more would let a visitor fake their IP
// by sending the header themselves. Fly sets FLY_APP_NAME on its machines.
if (process.env.FLY_APP_NAME) app.set('trust proxy', 1);

// Security headers: instructions the browser follows for this site.
// - Content-Security-Policy: only run scripts, styles and fonts from this
//   site, and only show images from here or the shop image host. If someone
//   ever slips HTML into the page, the browser still won't run their script.
// - frame-ancestors 'none': no other site can show this one in a frame
//   (stops "clickjacking", where a hidden frame tricks you into clicking).
// - Strict-Transport-Security (on by default): browsers use HTTPS only.
// No CORS: the pages and the API share one origin, so other sites' scripts
// get nothing (Vite proxies /api in dev).
const imageHost = R2_PUBLIC_URL ? new URL(R2_PUBLIC_URL).origin : null;
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      'img-src': ["'self'", 'data:', ...(imageHost ? [imageHost] : [])],
      'style-src': ["'self'"],
      'font-src': ["'self'"],
      'frame-ancestors': ["'none'"],
      'upgrade-insecure-requests': null, // Fly already forces HTTPS, and this breaks local http tests
    },
  },
}));
// Responses go out gzipped when the browser accepts it (12/29): the site's
// scripts, styles and API answers shrink by 70 to 90%. Not for the login
// and admin routes, which carry account details: compressing a secret next
// to text someone else controls can leak it through the size (the "BREACH"
// attack), so those stay as they are.
const PRIVATE_ROUTES = /^\/api\/(auth|admin)(\/|$)/;
app.use(compression({
  filter: (req, res) => !PRIVATE_ROUTES.test(req.path) && compression.filter(req, res),
}));
// Fly's health check (fly.toml) asks this every 30 seconds. Answering means
// the app isn't frozen and can still read the database. Before the rate
// limit, so the checks don't count against anything.
app.get('/api/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ ok: true });
});
app.use('/api', limits.api); // safety net: 300 requests a minute per IP (before parsing bodies)
// StonkCo's uploads read their own, much bigger bodies, after checking the
// token: before the site-wide parser, which stops at 100 kB.
app.use('/api', stonkUploadRoutes);
app.use(express.json());
app.use(cookieParser());
app.use(loadAccount); // sets req.account when logged in
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes); // admin-only account management
app.use('/api/admin', adminTagRoutes); // tag management (moderators and admins)
app.use('/api', revisionRoutes); // page revisions: suggest, review, publish
app.use('/api', imageRoutes); // shop images: upload and review
app.use('/api', motdRoutes); // a shop's MOTD (7.31)
app.use('/api', problemRoutes); // Report a problem (12/23)
app.use('/api', stonkRoutes); // StonkCo's price charts (12/29)
app.use('/api', trafficRoutes); // the Traffic tab's visit numbers (12/31)
// The tests' stand-in for the image host (lib/imageStore.js).
if (TEST_MODE) app.use('/test-uploads', express.static(TEST_UPLOADS));

const ACTIVITY = ['vacant', 'wip', 'unclear', 'inactive', 'active'];
const LOCK = ['locked', 'unlocked'];
const REPORT_HISTORY = 50; // the card merges repeats in a row and shows 10 lines (12/21)

// --- Shared queries ---

// A linked comment shows the account's *current* name (so it follows renames)
// and is marked verified. Older comments keep their typed name.
const COMMENT_COLUMNS = `
  c.id, c.shop_id, c.body, c.is_system, c.status, c.created_at, c.account_id,
  COALESCE(a.name, c.author) AS author,
  a.id IS NOT NULL AS verified,
  COALESCE(a.supporter = 1 AND a.banned_at IS NULL, 0) AS author_supporter,
  ${ACCURACY_COLUMNS},
  ${VOTER_COLUMN}
`;
const getApprovedComments = db.prepare(`
  SELECT ${COMMENT_COLUMNS} FROM comments c LEFT JOIN accounts a ON a.id = c.account_id
  WHERE c.shop_id = ? AND c.status = 'approved' AND c.deleted_at IS NULL ORDER BY c.created_at DESC, c.id DESC
`);
const getComment = db.prepare(`
  SELECT ${COMMENT_COLUMNS} FROM comments c LEFT JOIN accounts a ON a.id = c.account_id WHERE c.id = ?
`);
const COMMENT_MAX = 2000;

// A shop's current status, from reports about that shop only (12/21: a new
// shop on the plot starts with none; an undo that brings a shop back brings
// its reports back too). Reports can leave out a part, so activity and lock
// each come from the most recent report that has them. created_at is the time
// of the newest report of any kind. Null for an empty plot.
const latestActivity = db.prepare(
  'SELECT activity FROM reports WHERE shop_id = ? AND activity IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT 1'
);
const latestLock = db.prepare(
  'SELECT lock FROM reports WHERE shop_id = ? AND lock IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT 1'
);
const latestReportAt = db.prepare('SELECT MAX(created_at) AS at FROM reports WHERE shop_id = ?');
const reportHistory = db.prepare(
  'SELECT activity, lock, created_at FROM reports WHERE shop_id = ? ORDER BY created_at DESC, id DESC LIMIT ?'
);

// Enough reports to find the last five that say something (unclear ones are skipped).
const SCORE_REPORTS = 25;
// `score`: how reliably it has been open lately, 0 to 1, or null (lib/reliability.js).
function latestStatus(shopId, weeklyLock = null) {
  const created_at = shopId ? latestReportAt.get(shopId).at : null;
  if (!created_at) return null;
  return {
    activity: latestActivity.get(shopId)?.activity ?? null,
    lock: latestLock.get(shopId)?.lock ?? null,
    created_at,
    score: reliability(reportHistory.all(shopId, SCORE_REPORTS), weeklyLock),
  };
}

// When the shop's page was last edited: its latest saved revision, or the
// latest of the card's old Update lines (the edits from before revisions,
// shown under History as earlier changes). Not updated_at, which for
// imported shops is when they were imported.
const lastEditOf = db.prepare(`
  SELECT max(at) FROM (
    SELECT COALESCE(reviewed_at, created_at) AS at FROM revisions WHERE shop_id = @id AND status = 'approved' AND action != 'motd'
    UNION ALL SELECT created_at FROM comments WHERE shop_id = @id AND is_system = 1 AND deleted_at IS NULL)
`).pluck();

// `account`: the viewer (req.account), for whether each comment's latest vote is theirs.
function shopWithDetails(shop, account) {
  if (!shop) return null;
  return {
    ...shop,
    tags: tagsForShop(shop.id),
    comments: getApprovedComments.all(shop.id).map((c) => forViewer(c, account)),
    ...imagesForShop(shop),
    last_edit_at: lastEditOf.get({ id: shop.id }) ?? null,
    // The MOTD while it shows (7.31), and for the shop's own people the
    // latest one either way ("Expired 2 days ago", "Post again").
    motd: liveMotd(shop)?.text ?? null,
    motd_info: motdForOwners(shop),
    motd_posted_at: undefined,
    supporter: isSupporterShop(shop, !!plotIsGuild.get(shop.plot_id)?.is_guild),
  };
}
const plotIsGuild = db.prepare('SELECT is_guild FROM plots WHERE id = ?');

// --- Public API ---

// The Dynmap map image for the map's Xaero | Dynmap switch (12/23): {image}
// (null until the first daily run).
app.get('/api/map-image', (req, res) => res.json({ image: mapImage() }));

// Players on the market island right now (12/23, lib/livePlayers.js):
// {players: [{name, x, z}], at}. ?live=1 (the Locate popup) polls Dynmap
// faster for the next 30 seconds.
app.get('/api/players', async (req, res) => {
  if (req.query.live === '1') boostLivePlayers();
  // Follow mode's refresh (12/24): a read now (shared within 2 seconds).
  if (req.query.refresh === '1') await refreshLivePlayers();
  res.json(livePlayers());
});

// A player's 16 x 16 face, through this server (visitors never contact
// Dynmap). When Dynmap has none (or doesn't answer), a plain grey face, so
// the map never shows a broken image; it's cached for less time.
const NO_FACE = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 128, g: 128, b: 120 } } })
  .png().toBuffer();
app.get('/api/players/face/:name', async (req, res) => {
  if (!NAME.test(req.params.name)) return res.status(404).end();
  let png = null;
  try {
    png = await faceOf(req.params.name);
  } catch {
    // Dynmap didn't answer: the grey face for now
  }
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': `public, max-age=${png ? 3600 : 300}` }).send(png ?? NO_FACE);
});

app.get('/api/plots', (req, res) => {
  const rows = db.prepare(`
    SELECT p.*,
      s.id AS shop_id, s.owner, s.maintainers, s.shop_name, s.guild_name, s.description, s.stock, s.palette,
      s.guild_color, s.primary_color, s.secondary_color, s.weekly_lock, s.updated_at, s.motd, s.motd_posted_at,
      (SELECT url FROM images i WHERE i.shop_id = s.id AND i.kind = 'icon' AND i.status = 'approved'
       ORDER BY i.id DESC LIMIT 1) AS icon,
      (SELECT i.source IN ('head', 'default-head') FROM images i WHERE i.shop_id = s.id AND i.kind = 'icon'
         AND i.status = 'approved' ORDER BY i.id DESC LIMIT 1) AS icon_is_head,
      (SELECT COUNT(*) FROM images i WHERE i.shop_id = s.id AND i.kind = 'gallery' AND i.status = 'approved') AS image_count,
      (SELECT GROUP_CONCAT(body, ' ') FROM comments c
       WHERE c.shop_id = s.id AND c.status = 'approved' AND c.is_system = 0 AND c.deleted_at IS NULL
         AND ${NOT_OUTDATED}) AS comment_text
    FROM plots p
    LEFT JOIN shops s ON s.plot_id = p.id AND s.closed_at IS NULL
    ORDER BY p.id
  `).all();
  const shopTags = tagsByShop(); // one query for every shop's tags
  const supporters = supporterNames(); // and one for every supporter
  const visits = plotTraffic(); // foot traffic (12/23; from the visit history since 12/31)

  res.json(rows.map((r) => ({
    id: r.id,
    zone: r.zone,
    x: r.x,
    z: r.z,
    is_guild: !!r.is_guild,
    visits: visits.get(r.id) ?? null, // {day, day_seconds, recent, recent_seconds, total, total_seconds}, without owners
    shop: r.shop_id ? {
      id: r.shop_id,
      ...Object.fromEntries(SHOP_FIELDS.map((f) => [f, r[f]])),
      updated_at: r.updated_at,
      last_edit_at: lastEditOf.get({ id: r.shop_id }) ?? null, // for the Last update and Last page edit sorts
      motd: liveMotd(r)?.text ?? null, // while it shows (7.31)
      motd_at: liveMotd(r)?.posted_at ?? null, // for the card's "1h"
      icon: r.icon,
      supporter: isSupporterShop(r, !!r.is_guild, supporters), // sparkles (lib/supporters.js)
      icon_is_head: !!r.icon_is_head, // the owner's Minecraft head, not an upload (the lander picks one, 12/28)
      image_count: r.image_count, // so the card keeps the screenshots' space while they load
      comment_text: r.comment_text,
      tags: shopTags.get(r.shop_id) ?? [],
    } : null,
    latest_report: latestStatus(r.shop_id, r.weekly_lock),
  })));
});

app.get('/api/plots/:id', (req, res) => {
  const plot = getPlot.get(req.params.id);
  if (!plot) return res.status(404).json({ error: 'Plot not found' });

  const pastShops = db.prepare(`
    SELECT id, owner, shop_name, guild_name, opened_at, closed_at FROM shops
    WHERE plot_id = ? AND closed_at IS NOT NULL ORDER BY closed_at DESC, id DESC
  `).all(plot.id);

  const shop = getCurrentShop.get(plot.id);
  res.json({
    ...plot,
    is_guild: !!plot.is_guild,
    shop: shopWithDetails(shop, req.account),
    pending_edits: pendingForPlot(plot.id, shop ?? null, req.account),
    latest_report: latestStatus(shop?.id, shop?.weekly_lock),
    reports: shop ? reportHistory.all(shop.id, REPORT_HISTORY) : [],
    past_shops: pastShops,
  });
});

// Every approved tag and group, in display order (for the tag picker).
app.get('/api/tags', (req, res) => {
  res.json(listTags());
});

// Suggest a tag that isn't in the list yet. It's pending (hidden) until staff
// approve it in Admin → Tags; approving can also add it to the shop it came from.
const MAX_PENDING_SUGGESTIONS = 5;
const pendingByAccount = db.prepare("SELECT COUNT(*) AS n FROM tags WHERE status = 'pending' AND suggested_by = ?");

app.post('/api/tags/suggest', limits.tagSuggestions, (req, res) => {
  if (!req.account) return res.status(401).json({ error: 'Link your Minecraft account to suggest tags.' });
  const kind = req.body.kind;
  if (!KINDS.includes(kind)) return res.status(400).json({ error: 'kind must be category or stock' });
  const { tag, error } = cleanTag(req.body, kind);
  if (error) return res.status(400).json({ error });
  if (sameName.get(kind, tag.name, 0)) {
    return res.status(400).json({ error: `"${tag.name}" is already a tag, or has already been suggested.` });
  }
  if (pendingByAccount.get(req.account.id).n >= MAX_PENDING_SUGGESTIONS) {
    return res.status(400).json({
      error: `You already have ${MAX_PENDING_SUGGESTIONS} suggestions waiting for review. Please wait for those first.`,
    });
  }
  const shop = req.body.plot_id ? getCurrentShop.get(String(req.body.plot_id)) : null;

  const id = db.transaction(() => {
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO tags (kind, name, aliases, group_id, color, status, suggested_by, suggested_for_shop_id)
      VALUES (@kind, @name, @aliases, @group_id, @color, 'pending', @by, @shop)
    `).run({ ...tag, kind, by: req.account.id, shop: shop?.id ?? null });
    logModAction(req, 'tag.suggest', `tag:${lastInsertRowid}`,
      `Suggested ${kind === 'category' ? 'category' : 'tag'} "${tag.name}"${shop ? ` for ${shop.owner}'s shop` : ''}`);
    return lastInsertRowid;
  })();
  res.status(201).json({ id, status: 'pending' });
});

// A single shop, current or past (for viewing a plot's history).
app.get('/api/shops/:id', (req, res) => {
  const shop = getShop.get(req.params.id);
  if (!shop) return res.status(404).json({ error: 'Shop not found' });
  res.json(shopWithDetails(shop, req.account));
});

// Linked accounts only. No approval queue: moderators delete bad comments afterwards.
app.post('/api/plots/:id/comments', limits.comments, (req, res) => {
  if (!req.account) return res.status(401).json({ error: 'Link your Minecraft account to comment.' });
  const shop = getCurrentShop.get(req.params.id);
  if (!shop) return res.status(409).json({ error: 'This plot has no shop to comment on' });
  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  if (!body) return res.status(400).json({ error: 'Comment body required' });
  if (body.length > COMMENT_MAX) {
    return res.status(400).json({ error: `Comments can be at most ${COMMENT_MAX} characters.` });
  }

  const result = db.prepare(`
    INSERT INTO comments (shop_id, account_id, author, body, status) VALUES (?, ?, ?, ?, 'approved')
  `).run(shop.id, req.account.id, req.account.name, body);
  logModAction(req, 'comment.create', `plot:${req.params.id}`,
    `Commented on ${shop.owner}'s shop: "${body.slice(0, 300)}"`);

  res.status(201).json(forViewer(getComment.get(result.lastInsertRowid), req.account));
});

// Accuracy vote from a linked account. The latest vote is the comment's status;
// voting the same as the current status changes nothing.
app.post('/api/comments/:id/vote', limits.votes, (req, res) => {
  if (!req.account) return res.status(401).json({ error: 'Link your Minecraft account to vote.' });
  const { vote } = req.body;
  if (!VOTES.includes(vote)) return res.status(400).json({ error: `vote must be one of ${VOTES.join(', ')}` });
  const comment = db.prepare('SELECT id, is_system FROM comments WHERE id = ? AND deleted_at IS NULL').get(req.params.id);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });
  if (comment.is_system) return res.status(400).json({ error: 'Log entries can\'t be voted on' });

  const current = getComment.get(comment.id);
  if (current.accuracy !== vote) {
    db.prepare('INSERT INTO comment_votes (comment_id, account_id, vote) VALUES (?, ?, ?)')
      .run(comment.id, req.account.id, vote);
  }
  const updated = forViewer(getComment.get(comment.id), req.account);
  res.json({ accuracy: updated.accuracy, accuracy_at: updated.accuracy_at, accuracy_mine: updated.accuracy_mine });
});

// Taking back your vote (tapping the pressed button again). Only the latest
// vote, and only when it's yours: the status goes back to the vote before it
// (or none). Anyone's later vote stands, so this can't undo someone else's.
app.delete('/api/comments/:id/vote', limits.votes, (req, res) => {
  if (!req.account) return res.status(401).json({ error: 'Link your Minecraft account to vote.' });
  const comment = db.prepare('SELECT id FROM comments WHERE id = ? AND deleted_at IS NULL AND is_system = 0').get(req.params.id);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });
  const latest = db.prepare(
    'SELECT id, account_id FROM comment_votes WHERE comment_id = ? ORDER BY created_at DESC, id DESC LIMIT 1'
  ).get(comment.id);
  if (!latest || latest.account_id !== req.account.id) {
    return res.status(409).json({ error: 'Someone else has voted on this since. Vote the other way instead.' });
  }
  db.prepare('DELETE FROM comment_votes WHERE id = ?').run(latest.id);
  const updated = forViewer(getComment.get(comment.id), req.account);
  res.json({ accuracy: updated.accuracy, accuracy_at: updated.accuracy_at, accuracy_mine: updated.accuracy_mine });
});

// Deleting is only allowed for the comment's own account.
app.delete('/api/comments/:id', (req, res) => {
  if (!req.account) return res.status(401).json({ error: 'Log in to delete your comments.' });
  // Look it up first so the mod log keeps a copy of what was removed.
  const comment = db.prepare(`
    SELECT c.body, s.plot_id, s.owner FROM comments c JOIN shops s ON s.id = c.shop_id
    WHERE c.id = ? AND c.account_id = ? AND c.is_system = 0 AND c.deleted_at IS NULL
  `).get(req.params.id, req.account.id);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });
  db.prepare('DELETE FROM comments WHERE id = ?').run(req.params.id);
  logModAction(req, 'comment.delete_own', `plot:${comment.plot_id}`,
    `Deleted their own comment on ${comment.owner}'s shop: "${comment.body.slice(0, 300)}"`);
  res.json({ deleted: true });
});

app.post('/api/plots/:id/report', limits.reports, (req, res) => {
  const plot = getPlot.get(req.params.id);
  if (!plot) return res.status(404).json({ error: 'Plot not found' });
  const activity = req.body.activity || null;
  const lock = req.body.lock || null;
  if (!lock && activity !== 'vacant') return res.status(400).json({ error: 'Report needs a lock state (locked or unlocked)' });
  if (activity && !ACTIVITY.includes(activity)) return res.status(400).json({ error: `activity must be one of ${ACTIVITY.join(', ')}` });
  if (lock && !LOCK.includes(lock)) return res.status(400).json({ error: `lock must be one of ${LOCK.join(', ')}` });

  const shop = getCurrentShop.get(plot.id);
  if (!shop) return res.status(409).json({ error: "This plot is vacant, so there's no shop to report on." });
  // A one-time undo code for the reporter's browser (only its hash is kept),
  // so they can take the report back for a few minutes without an account.
  const undo = crypto.randomBytes(16).toString('hex');
  const { lastInsertRowid: id } = db.prepare('INSERT INTO reports (plot_id, shop_id, activity, lock, undo_hash) VALUES (?, ?, ?, ?, ?)')
    .run(plot.id, shop.id, activity, lock, hashUndo(undo));

  res.status(201).json({ recorded: true, id, undo });
});

// Taking a status report back, with the undo code its POST answered, within
// REPORT_UNDO_MINUTES. Anyone else's report, or a wrong code, is "not found".
const REPORT_UNDO_MINUTES = 10;
const hashUndo = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');
app.delete('/api/reports/:id', (req, res) => {
  const { changes } = db.prepare(`
    DELETE FROM reports WHERE id = ? AND undo_hash = ?
      AND created_at > datetime('now', '-${REPORT_UNDO_MINUTES} minutes')
  `).run(req.params.id, hashUndo(req.body?.undo));
  if (!changes) return res.status(404).json({ error: 'That report can no longer be undone.' });
  res.json({ undone: true });
});

// --- Admin: edit a plot's shop ---
//
// Body: any SHOP_FIELDS and `tag_ids`, plus `rename: true` to fix an owner
// typo in place. Fields not sent stay as they are.
// - Plot is vacant: opens a new shop (owner required).
// - Owner changed (and not a rename): closes the current shop and opens a new
//   one with the submitted fields. The old shop keeps its history.
// - Otherwise: updates the current shop and logs each changed field.
// These are page revisions published at once (lib/revisions.js), so they show
// in the page history like everyone else's edits.

app.put('/api/plots/:id/shop', requireModerator, (req, res) => {
  const plot = getPlot.get(req.params.id);
  if (!plot) return res.status(404).json({ error: 'Plot not found' });
  const current = getCurrentShop.get(plot.id) ?? null;
  const now = snapshotOf(current);
  const sentOwner = typeof req.body.owner === 'string' ? req.body.owner.trim() : current?.owner;

  let action = 'edit';
  if (!current) {
    if (!sentOwner) return res.status(400).json({ error: 'Owner is required to open a shop' });
    action = 'open';
  } else if (!sentOwner) {
    return res.status(400).json({ error: 'Owner can\'t be blank. Use vacate to empty the plot.' });
  } else if (sentOwner !== current.owner && !req.body.rename) {
    action = 'open';
  }
  // A new shop starts from only what was submitted; an edit keeps unsent fields.
  const cleaned = cleanSnapshot(req.body, action === 'open' ? null : now);
  if (cleaned.error) return res.status(400).json({ error: cleaned.error });
  const values = cleaned.snapshot;
  // Images (7.14: the plot editor has the card form's images part): checked
  // like a Force edit from the card. A new shop starts without any.
  if (action === 'open') Object.assign(values, { image_ids: [], icon_id: null });
  const imageProblem = action === 'edit' && checkImages(now, values, current, req.account);
  if (imageProblem) return res.status(imageProblem.status).json({ error: imageProblem.error });
  if (action === 'edit' && !authorChanged(now, values)) return res.json({ updated: false });
  // One shop per owner (3.12): a new shop moves its owner here, but renaming
  // this one to someone who has a shop elsewhere would give them two.
  const elsewhere = action === 'edit' && values.owner !== now.owner && ownersOtherShop(values.owner, plot.id);
  if (elsewhere) return res.status(400).json({ error: `${values.owner} already has a shop at ${elsewhere.plot_id}.` });

  const applied = db.transaction(() => {
    const result = applyRevision({ action, plotId: plot.id, shop: current, values, author: req.account });
    const id = recordDirect({ plotId: plot.id, shopId: current?.id ?? null, action, base: now, proposed: values, account: req.account, applied: result });
    if (result.moved) recordMove({ moved: result.moved, partOf: id, toPlot: plot.id, account: req.account });
    if (action === 'open') {
      const moved = result.moved ? `, moving them from ${result.moved.shop.plot_id}` : '';
      logModAction(req, 'shop.open', `plot:${plot.id}`, current
        ? `Closed ${current.owner}'s shop and opened one for ${values.owner}${moved}`
        : `Opened a shop for ${values.owner}${moved}`, { revisionId: id });
    } else {
      logModAction(req, 'shop.edit', `plot:${plot.id}`, `Edited ${current.owner}'s shop: ${result.changed.join(', ')}`,
        { revisionId: id });
    }
    return result;
  })();

  headAfterSave(plot.id); // in the background (7.35b)
  if (action === 'open') return res.status(201).json({ ...(current ? { closed: current.id } : {}), opened: applied.opened });
  res.json({ updated: applied.changed });
});

app.post('/api/plots/:id/vacate', requireModerator, (req, res) => {
  const current = getCurrentShop.get(req.params.id);
  if (!current) return res.status(409).json({ error: 'Plot is already vacant' });
  db.transaction(() => {
    const now = snapshotOf(current);
    const applied = applyRevision({ action: 'vacate', plotId: req.params.id, shop: current, author: req.account });
    const id = recordDirect({ plotId: req.params.id, shopId: current.id, action: 'vacate', base: now, proposed: null, account: req.account, applied });
    logModAction(req, 'shop.vacate', `plot:${req.params.id}`, `Closed ${current.owner}'s shop; plot is now vacant`, { revisionId: id });
  })();
  res.json({ closed: current.id });
});

// --- Admin: comment moderation (after the fact; comments aren't queued) ---

const ADMIN_COMMENTS_PAGE = 50;
const searchAdminComments = db.prepare(`
  SELECT ${COMMENT_COLUMNS},
    s.plot_id, s.owner, s.shop_name, s.guild_name, s.closed_at AS shop_closed_at
  FROM comments c
  JOIN shops s ON s.id = c.shop_id
  LEFT JOIN accounts a ON a.id = c.account_id
  WHERE c.is_system = 0 AND c.deleted_at IS NULL AND (
    @q = '' OR c.body LIKE @like OR COALESCE(a.name, c.author) LIKE @like
    OR s.plot_id LIKE @like OR s.owner LIKE @like OR s.shop_name LIKE @like OR s.guild_name LIKE @like
  )
  ORDER BY c.created_at DESC, c.id DESC
  LIMIT @limit OFFSET @offset
`);

// Newest first. `q` matches comment text, author, plot id, or shop owner/name
// (LIKE ignores capitalization). One extra row is fetched to know if there's more.
app.get('/api/admin/comments', requireModerator, (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  const rows = searchAdminComments.all({ q, like: `%${q}%`, limit: ADMIN_COMMENTS_PAGE + 1, offset });
  res.json({ comments: rows.slice(0, ADMIN_COMMENTS_PAGE), hasMore: rows.length > ADMIN_COMMENTS_PAGE });
});

const commentForStaff = db.prepare(`
  SELECT c.id, COALESCE(a.name, c.author, 'Anonymous') AS author, c.body, c.deleted_at, s.plot_id
  FROM comments c JOIN shops s ON s.id = c.shop_id LEFT JOIN accounts a ON a.id = c.account_id
  WHERE c.id = ?
`);

// Hides the comment (2.10); the Mod log entry has its id, for Restore.
app.delete('/api/admin/comments/:id', requireModerator, (req, res) => {
  const comment = commentForStaff.get(req.params.id);
  if (!comment || comment.deleted_at) return res.status(404).json({ error: 'Comment not found' });
  db.prepare('UPDATE comments SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?')
    .run(req.account?.id ?? null, comment.id);
  logModAction(req, 'comment.delete', `plot:${comment.plot_id}`,
    `Deleted ${comment.author}'s comment: "${comment.body.slice(0, 300)}"`, { data: { comment_id: comment.id } });
  res.json({ deleted: true });
});

// Brings a hidden comment back, votes and all.
app.post('/api/admin/comments/:id/restore', requireModerator, (req, res) => {
  const comment = commentForStaff.get(req.params.id);
  if (!comment) return res.status(404).json({ error: 'That comment is gone for good.' });
  if (!comment.deleted_at) return res.status(409).json({ error: 'That comment is already back.' });
  db.prepare('UPDATE comments SET deleted_at = NULL, deleted_by = NULL WHERE id = ?').run(comment.id);
  logModAction(req, 'comment.restore', `plot:${comment.plot_id}`,
    `Restored ${comment.author}'s comment: "${comment.body.slice(0, 300)}"`, { data: { comment_id: comment.id } });
  res.json({ restored: true });
});

// An /api address that matched no route above. Without this, the React app's
// catch-all below would answer it with the HTML page.
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// --- Link preview images (1/1, og/): drawn on request, nothing stored.
// The last few are kept in memory for a burst (a link posted in a busy
// channel); a new day's trades make new ones. Chat apps and browsers may
// keep each for a day: its address changes with the data (og/pages.js). ---
const previews = new Map();
const PREVIEWS_KEPT = 40;
app.get('/og/stonks/:file', limits.previewImages, async (req, res) => {
  const name = req.params.file.replace(/\.png$/, '');
  const options = Object.fromEntries(OPTION_KEYS.filter((k) => typeof req.query[k] === 'string').map((k) => [k, req.query[k]]));
  const key = `${listItems().as_of}|${name}|${JSON.stringify(options)}`;
  let png = previews.get(key);
  if (!png) {
    png = await stonkImage(name, options);
    if (!png) return res.status(404).json({ error: 'No such item.' });
    previews.set(key, png);
    if (previews.size > PREVIEWS_KEPT) previews.delete(previews.keys().next().value);
  }
  res.set('Cache-Control', 'public, max-age=86400').type('png').send(png);
});

// A shop's postcard (og/shop.js), kept by its fingerprint: an edit makes a
// new one. 404 for a plot with no shop.
app.get('/og/plot/:file', limits.previewImages, async (req, res) => {
  const id = req.params.file.replace(/\.png$/, '');
  const card = shopCard(id);
  if (!card) return res.status(404).json({ error: 'No shop on that plot.' });
  const key = `plot|${id}|${card.version}`;
  let png = previews.get(key);
  if (!png) {
    png = await shopImage(id);
    previews.set(key, png);
    if (previews.size > PREVIEWS_KEPT) previews.delete(previews.keys().next().value);
  }
  res.set('Cache-Control', 'public, max-age=86400').type('png').send(png);
});

// --- Serve the React build: in production from dist/ (npm run build:ui),
// and for the browser tests from the build they made (CLIENT_DIST). A page
// with its own link preview (og/pages.js) gets its tags filled in. ---
const clientDist = process.env.NODE_ENV === 'production' ? path.join(__dirname, 'dist') : TEST_MODE && process.env.CLIENT_DIST;
if (clientDist) {
  app.use(express.static(clientDist));
  let indexHtml = null; // read on first use: the build may land after startup
  // Express 5 needs a named wildcard; a bare '*' throws at startup.
  app.get('/{*splat}', (req, res) => {
    const meta = pageMeta(req.path, req.query, `${req.protocol}://${req.get('host')}`);
    if (!meta) return res.sendFile(path.join(clientDist, 'index.html'));
    indexHtml ??= fs.readFileSync(path.join(clientDist, 'index.html'), 'utf8');
    res.type('html').send(withMeta(indexHtml, meta));
  });
}

// Errors from any route or middleware end up here (Express 5 also catches
// rejected promises in async routes). Express's built-in handler answers with
// an HTML page and logs a full stack trace even for a visitor's broken JSON.
// - Problems with the request itself (body-parser marks them `expose`: bad
//   JSON, too large) get their status and a short message, and no log line.
// - Anything else is our bug: log it in full for us, but tell the visitor
//   only that something went wrong, never the details.
const REQUEST_ERRORS = {
  'entity.parse.failed': "The request wasn't valid JSON.",
  'entity.too.large': 'The request was too large.',
};
// `next` is unused, but Express only treats a function as an error handler
// when it takes exactly 4 arguments.
app.use((err, req, res, next) => {
  const status = err.status ?? err.statusCode ?? 500;
  if (status < 500 && err.expose) {
    return res.status(status).json({ error: REQUEST_ERRORS[err.type] ?? 'Bad request.' });
  }
  console.error(`Error on ${req.method} ${req.path}:`, err);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  // Works out every finished day's traffic once, now, so the first visitor's
  // page doesn't wait for it (lib/traffic.js keeps those days).
  setTimeout(() => plotTraffic(), 0);
});

// The fake Minecraft server for account verification runs in this same
// process, so it shares the database. Set VERIFY_PORT (e.g. 25565) to enable.
if (process.env.VERIFY_PORT) startVerifyServer(Number(process.env.VERIFY_PORT));

// Nightly database backup to R2, on the live site only.
if (process.env.NODE_ENV === 'production') scheduleBackups(db);
if (process.env.NODE_ENV === 'production') scheduleMapImage();
startPlotVisits(); // counts on each poll, so it's set up first
startLivePlayers(); // off in tests unless DYNMAP_URL points at a fake

// Image uploads nobody reviewed in 30 days are deleted, daily.
scheduleImageCleanup();
