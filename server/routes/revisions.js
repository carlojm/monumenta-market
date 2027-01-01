// server/routes/revisions.js
//
// Page revisions (Phase 3), mounted at /api. The rules live in lib/revisions.js.
//   POST /plots/:id/revisions   {action, base?, proposed?, summary?, request_review?}
//        Owners and maintainers (edits to their own shop; only the owner
//        changes the maintainers) and staff publish at once, unless they ask
//        for review; everyone else's edit waits for review. An edit that adds
//        images (uploaded first as drafts, lib/images.js) always waits for a
//        moderator, unless a moderator made it. A player's new suggestion for
//        a plot replaces their earlier pending one.
//   POST /revisions/:id/withdraw            the author cancels a pending one
//   GET  /revisions/pending                 the review queue (staff: all; owners and maintainers: their
//                                           shop, with can_review false where only a mod or the owner may approve)
//   GET  /revisions/mine?offset=&withdrawn= your own edits, newest first, 20 at a time
//   GET  /plots/:id/history?offset=         a plot's saved changes, public, newest first, 20 at a time
//   GET  /feed?plots=&kinds=&at=&kind=&id=  What's new (7.33): saved changes and comments from the last 90
//                                           days, public, newest first, 50 at a time (after the last entry of
//                                           the page before: at, kind, id); only these plots and kinds if given
//   POST /revisions/:id/approve {values?, note?}  `values` resolves conflicts or fixes typos
//   POST /revisions/:id/reject  {note?}
//   POST /revisions/:id/undo                the author of a Force edit puts the page back
//   POST /revisions/:id/revert              a moderator puts back any applied change (Mod log, 7.20)
//   POST /revisions/:id/reopen              a moderator sends a rejected suggestion back to review (7.20)
// Every one of these is recorded in the Mod log (lib/revisionLog.js).

import express from 'express';
import db from '../db/init.js';
import { logRevision, shopName, snapshotDiff } from '../lib/revisionLog.js';
import { isHeadCheck } from '../lib/headCopy.js';
import { revisions as revisionLimit } from '../lib/rateLimits.js';
import {
  ACTIONS, MAX_PENDING_PER_ACCOUNT, applyRevision, applyUndo, authorChanged, canPublishEdit, canReview, checkImages,
  cleanBase, cleanNote, cleanSnapshot, checkReviewImages, changesImages, discardImages, holdImages, runsShop, isStaff, isStale, mergeEdit, ownersOtherShop,
  parse, preview, publicRevision, recordDirect, recordMove, recordSuggestion, requeueSuggestion, holdRejectedImages, sameSnapshot, sameTags,
  snapshotOf, getAccountName, undoCheck,
} from '../lib/revisions.js';
import { SHOP_FIELDS, getCurrentShop, getPlot, getShop } from '../lib/shops.js';
import { tagsForShop } from '../lib/tags.js';
import { headAfterSave } from '../lib/heads.js';

const router = express.Router();

const getRevision = db.prepare('SELECT * FROM revisions WHERE id = ?');
const myPendingHere = db.prepare("SELECT * FROM revisions WHERE author_id = ? AND plot_id = ? AND status = 'pending'");
const withdrawMine = db.prepare(
  "UPDATE revisions SET status = 'withdrawn' WHERE author_id = ? AND plot_id = ? AND status = 'pending'",
);
const countPending = db.prepare("SELECT count(*) AS n FROM revisions WHERE author_id = ? AND status = 'pending'");
const finishReview = db.prepare(`
  UPDATE revisions SET status = @status, reviewer_id = @reviewer_id, review_note = @review_note,
    old_values = @old_values, new_values = @new_values, reviewed_at = CURRENT_TIMESTAMP
  WHERE id = @id AND status = 'pending'
`);
const movedBy = db.prepare("SELECT * FROM revisions WHERE part_of = ? AND action = 'vacate'");
const pendingRevisions = db.prepare(`
  SELECT r.*, a.name AS author_name FROM revisions r LEFT JOIN accounts a ON a.id = r.author_id
  WHERE r.status = 'pending' ORDER BY r.created_at, r.id
`);

const json = (v) => (v == null ? null : JSON.stringify(v));
const parsed = (r) => ({ ...r, base: parse(r.base), proposed: parse(r.proposed) });
const credit = (account) => ` (approved by ${account.name})`;

// --- For the Mod log ---

// What a revision asks for: the shop it was made for (`base` is the page as
// its author saw it), and an edit's changes or a new shop's fields.
function asked({ action, base, proposed }) {
  const data = { action, shop: shopName(base) };
  if (action === 'edit') return { ...data, ...snapshotDiff(base, proposed) };
  if (action === 'open') return { ...data, owner: proposed.owner, ...snapshotDiff(null, proposed) };
  return data;
}

// What applying a revision did (`applied` is applyRevision's result).
function made(action, { old_values: before, new_values: after, moved }) {
  const data = { action, shop: shopName(before), moved_from: moved?.shop.plot_id };
  if (action === 'edit') return { ...data, ...snapshotDiff(before, after) };
  if (action === 'open') return { ...data, owner: after.owner, ...snapshotDiff(null, after) };
  return data;
}

// The edit form says how a clash was settled before sending: kept 'mine' or
// 'current' in each field. Only recorded, never trusted for anything else.
function cleanResolved(input) {
  if (!Array.isArray(input)) return null;
  return input.filter((x) => SHOP_FIELDS.includes(x?.field) && ['mine', 'current'].includes(x?.kept))
    .slice(0, SHOP_FIELDS.length).map(({ field, kept }) => ({ field, kept }));
}

// --- Submit ---

router.post('/plots/:id/revisions', revisionLimit, (req, res) => {
  const account = req.account;
  if (!account) return res.status(401).json({ error: 'Link your Minecraft account to edit pages.' });
  const plot = getPlot.get(req.params.id);
  if (!plot) return res.status(404).json({ error: 'Plot not found' });
  const { action } = req.body;
  if (!ACTIONS.includes(action)) return res.status(400).json({ error: `action must be one of ${ACTIONS.join(', ')}` });

  const shop = getCurrentShop.get(plot.id) ?? null;
  const now = snapshotOf(shop);
  let base = now; // for open and vacate, the shop being replaced
  let proposed = null;

  if (action === 'edit') {
    if (!shop) return res.status(409).json({ error: 'This plot has no shop to edit.' });
    const cleanedBase = cleanBase(req.body.base);
    if (cleanedBase.error) return res.status(400).json({ error: cleanedBase.error });
    base = cleanedBase.base;
    const cleaned = cleanSnapshot(req.body.proposed, base);
    if (cleaned.error) return res.status(400).json({ error: cleaned.error });
    proposed = cleaned.snapshot;
    if (!authorChanged(base, proposed)) return res.status(400).json({ error: "You haven't changed anything yet." });
    if (proposed.owner !== base.owner) {
      return res.status(400).json({ error: 'To change the owner, use "A new shop is here" instead.' });
    }
    const imageProblem = checkImages(base, proposed, shop, account);
    if (imageProblem) return res.status(imageProblem.status).json({ error: imageProblem.error });
  } else if (action === 'open') {
    const cleaned = cleanSnapshot(req.body.proposed, null);
    if (cleaned.error) return res.status(400).json({ error: cleaned.error });
    proposed = { ...cleaned.snapshot, image_ids: [], icon_id: null }; // a new shop starts without images
    if (!proposed.owner) return res.status(400).json({ error: 'A new shop needs an owner.' });
    if (shop && proposed.owner.toLowerCase() === shop.owner.toLowerCase()) {
      return res.status(400).json({ error: `${shop.owner} already owns this shop. To change its details, edit it instead.` });
    }
  } else if (!shop) {
    return res.status(409).json({ error: 'This plot is already empty.' });
  }

  const row = { plotId: plot.id, shopId: shop?.id ?? null, action, base, proposed, summary: cleanNote(req.body.summary), account };
  const resolved = cleanResolved(req.body.resolved);

  // Publish at once: the owner editing their shop, or staff.
  if (canPublishEdit(account, action, shop, base, action === 'edit' ? proposed : base) && !req.body.request_review) {
    let values = proposed;
    if (action === 'edit') {
      const merged = mergeEdit(base, proposed, now);
      // The shop changed while they were editing, in the same fields. Send
      // back the live shop so the form can show both and they can choose.
      if (merged.conflicts.length) {
        return res.status(409).json({
          error: 'This page changed while you were editing it.', conflicts: merged.conflicts, current: now,
        });
      }
      values = merged.values;
    }
    const result = db.transaction(() => {
      const applied = applyRevision({ action, plotId: plot.id, shop, values, author: account });
      const id = recordDirect({ ...row, applied });
      if (applied.moved) recordMove({ moved: applied.moved, partOf: id, toPlot: plot.id, account });
      logRevision(req, 'publish', { revisionId: id, plotId: plot.id, ...made(action, applied), summary: row.summary, resolved });
      return { id, changed: applied.changed };
    })();
    headAfterSave(plot.id); // in the background (7.35b)
    return res.status(201).json({ status: 'approved', ...result });
  }

  // Otherwise it waits for review. Their earlier pending edit to this plot is
  // replaced, so reviewers never see near-duplicates.
  const result = db.transaction(() => {
    const earlier = myPendingHere.all(account.id, plot.id);
    const replaced = withdrawMine.run(account.id, plot.id).changes;
    if (countPending.get(account.id).n >= MAX_PENDING_PER_ACCOUNT) {
      return { error: `You have ${MAX_PENDING_PER_ACCOUNT} edits waiting for review. Please wait for some of those first.` };
    }
    // The replaced suggestions' new images go, unless this one keeps them.
    const keep = [...(proposed?.image_ids ?? []), proposed?.icon_id];
    for (const r of earlier) discardImages(parse(r.proposed), keep);
    if (proposed) holdImages(proposed);
    const id = recordSuggestion(row);
    logRevision(req, 'suggest', { revisionId: id, plotId: plot.id, ...asked(row), summary: row.summary, replaced: replaced || null, resolved });
    return { id, replaced };
  })();
  if (result.error) return res.status(429).json({ error: result.error });
  res.status(201).json({ status: 'pending', ...result });
});

// --- Withdraw your own ---

router.post('/revisions/:id/withdraw', (req, res) => {
  if (!req.account) return res.status(401).json({ error: 'Log in first.' });
  const revision = getRevision.get(req.params.id);
  if (!revision || revision.author_id !== req.account.id) return res.status(404).json({ error: 'Edit not found' });
  if (revision.status !== 'pending') return res.status(409).json({ error: 'This edit has already been reviewed.' });
  db.transaction(() => {
    db.prepare("UPDATE revisions SET status = 'withdrawn' WHERE id = ?").run(revision.id);
    discardImages(parse(revision.proposed));
  })();
  logRevision(req, 'withdraw', {
    revisionId: revision.id, plotId: revision.plot_id, ...asked(parsed(revision)), summary: revision.summary,
  });
  res.json({ status: 'withdrawn' });
});

// --- The review queue ---

router.get('/revisions/pending', (req, res) => {
  if (!req.account) return res.status(401).json({ error: 'Log in first.' });
  const staff = isStaff(req.account);
  const list = [];
  for (const r of pendingRevisions.all()) {
    const shop = getCurrentShop.get(r.plot_id) ?? null;
    const reviewable = canReview(req.account, r, shop);
    // Owners and maintainers see every suggestion about their own shop,
    // including ones only a mod (or the owner) can approve, so they know.
    if (!staff && !runsShop(req.account, shop)) continue;
    list.push(publicRevision(r, {
      owner: shop?.owner ?? null,
      // The plot's current shop, so the queue can name it (null when vacant).
      shop: shop ? { owner: shop.owner, shop_name: shop.shop_name, guild_name: shop.guild_name, tags: tagsForShop(shop.id) } : null,
      mine: r.author_id === req.account.id,
      can_review: reviewable,
      ...preview(r, shop),
    }));
  }
  res.json(list);
});

// --- Your edits ---

const MINE_PAGE = 10; // the account page's Edits (12/21: was 20; ten at a time reads easier)
const myRevisions = db.prepare(`
  SELECT r.*, rv.name AS reviewer_name FROM revisions r LEFT JOIN accounts rv ON rv.id = r.reviewer_id
  WHERE r.author_id = @author AND (r.status = 'withdrawn') = @withdrawn AND r.part_of IS NULL AND r.action != 'motd'
  ORDER BY r.created_at DESC, r.id DESC LIMIT @limit OFFSET @offset
`);
const countWithdrawn = db.prepare("SELECT count(*) FROM revisions WHERE author_id = ? AND status = 'withdrawn'").pluck();

// The account page's "Your edits": everything you've suggested or published,
// newest first. Withdrawn ones (including suggestions you replaced) come
// separately with ?withdrawn=1; the main list says how many there are. Each
// says what it changed (what was saved, once approved; what
// you asked for, otherwise), how it was reviewed and the reviewer's note, and
// `adjusted`: fields you changed that were saved differently (a reviewer fixed
// them or kept a newer version).
router.get('/revisions/mine', (req, res) => {
  if (!req.account) return res.status(401).json({ error: 'Log in first.' });
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  const withdrawn = req.query.withdrawn === '1' ? 1 : 0;
  const rows = myRevisions.all({ author: req.account.id, withdrawn, limit: MINE_PAGE + 1, offset });
  const edits = rows.slice(0, MINE_PAGE).map((r) => {
    const p = parsed(r);
    const applied = r.status === 'approved';
    const after = applied ? parse(r.new_values) : null;
    const adjusted = applied && !r.direct && r.action !== 'vacate'
      ? SHOP_FIELDS.filter((f) => (r.action === 'open' || p.base[f] !== p.proposed[f]) && p.proposed[f] !== after[f])
        .map((f) => ({ field: f, suggested: p.proposed[f], saved: after[f] }))
      : [];
    return {
      id: r.id, plot_id: r.plot_id, status: r.status, direct: !!r.direct, summary: r.summary,
      // A Force edit records its author as the reviewer; no one else reviewed it.
      review_note: r.review_note, reviewer: r.direct ? null : r.reviewer_name ?? null, created_at: r.created_at, reviewed_at: r.reviewed_at,
      ...(applied ? made(r.action, { old_values: parse(r.old_values), new_values: after }) : asked(p)),
      moved_from: movedBy.get(r.id)?.plot_id ?? null,
      adjusted,
    };
  });
  res.json({ edits, hasMore: rows.length > MINE_PAGE, withdrawn: countWithdrawn.get(req.account.id) });
});

// --- A plot's history (3.9) ---

const HISTORY_PAGE = 20;
const EARLIER_MAX = 200;
const plotHistory = db.prepare(`
  SELECT r.*, a.name AS author_name, rv.name AS reviewer_name FROM revisions r
  LEFT JOIN accounts a ON a.id = r.author_id LEFT JOIN accounts rv ON rv.id = r.reviewer_id
  WHERE r.plot_id = ? AND r.status = 'approved'
  ORDER BY r.reviewed_at DESC, r.id DESC LIMIT ? OFFSET ?
`);
const firstRevisionAt = db.prepare("SELECT min(reviewed_at) FROM revisions WHERE plot_id = ? AND status = 'approved'").pluck();
// The card's Update lines from before this plot's first saved revision
// (revisions started 11/20), so older changes still show. Newest first.
const earlierLines = db.prepare(`
  SELECT c.id, c.body, c.author, c.created_at, s.owner, s.shop_name, s.guild_name FROM comments c
  JOIN shops s ON s.id = c.shop_id
  WHERE s.plot_id = @plot AND c.is_system = 1 AND c.deleted_at IS NULL AND (@before IS NULL OR c.created_at < @before)
  ORDER BY c.created_at DESC, c.id DESC LIMIT @limit
`);

// A saved change, as History and What's new show it. `automatic`: the site's
// own head check made it (no author, but not a deleted account: "Lofy").
function savedChange(r) {
  return {
    id: r.id, action: r.action, direct: !!r.direct, author: r.author_name ?? null,
    automatic: !r.author_id && isHeadCheck(r.summary),
    reviewer: r.direct ? null : r.reviewer_name ?? null, summary: r.summary, note: r.review_note,
    saved_at: r.reviewed_at ?? r.created_at, part_of: r.part_of,
    ...made(r.action, { old_values: parse(r.old_values), new_values: parse(r.new_values) }),
    moved_from: movedBy.get(r.id)?.plot_id ?? null,
  };
}

// Public, like a wiki's History tab: only saved changes (approved
// suggestions, Force edits, undos, moves). Suggestions that were rejected or
// withdrawn stay with their author (Your edits) and staff (the Mod log).
// Each: who made it, who approved it (not for a Force edit), when it was
// saved, the summary and the reviewer's note, and what changed (`made`, the
// same as the Mod log). The last page adds `earlier`: older Update lines.
// An edit to the current shop also has `version`: the page as it was right
// after it, for "Restore this version" (sent as a normal edit).
router.get('/plots/:id/history', (req, res) => {
  const plot = getPlot.get(req.params.id);
  if (!plot) return res.status(404).json({ error: 'Plot not found' });
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  const rows = plotHistory.all(plot.id, HISTORY_PAGE + 1, offset);
  const current = getCurrentShop.get(plot.id);
  const changes = rows.slice(0, HISTORY_PAGE).map((r) => ({
    ...savedChange(r),
    ...(r.action === 'edit' && current && r.shop_id === current.id && { version: parse(r.new_values) }),
  }));
  const hasMore = rows.length > HISTORY_PAGE;
  const earlier = hasMore ? undefined : earlierLines.all({ plot: plot.id, before: firstRevisionAt.get(plot.id), limit: EARLIER_MAX })
    .map(({ id, body, author, created_at: at, ...shop }) => ({ id, body, author, created_at: at, shop: shopName(shop) }));
  res.json({ changes, hasMore, ...(earlier && { earlier }) });
});

// --- What's new (7.33) ---

const FEED_PAGE = 50;
const FEED_DAYS = 90;
// One timeline of saved changes and people's comments (not the automatic
// Update lines), newest first. Many imported comments share a time, so a
// page starts after the last one's (at, kind, id), not just its time.
const feedPage = db.prepare(`
  SELECT * FROM (
    SELECT 'change' AS kind, r.id, r.plot_id, COALESCE(r.reviewed_at, r.created_at) AS at,
      CASE WHEN r.action = 'motd' THEN 'motds' WHEN r.action IN ('open', 'vacate') THEN 'shops' ELSE 'edits' END AS shows
    FROM revisions r WHERE r.status = 'approved'
    UNION ALL
    SELECT 'comment', c.id, s.plot_id, c.created_at, 'comments' FROM comments c JOIN shops s ON s.id = c.shop_id
    WHERE c.is_system = 0 AND c.status = 'approved' AND c.deleted_at IS NULL
  )
  WHERE at > datetime('now', '-${FEED_DAYS} days') AND (@at IS NULL OR (at, kind, id) < (@at, @kind, @id))
    AND (@plots IS NULL OR plot_id IN (SELECT value FROM json_each(@plots)))
    AND (@kinds IS NULL OR shows IN (SELECT value FROM json_each(@kinds)))
  ORDER BY at DESC, kind DESC, id DESC LIMIT @limit
`);
const feedRevision = db.prepare(`
  SELECT r.*, a.name AS author_name, rv.name AS reviewer_name FROM revisions r
  LEFT JOIN accounts a ON a.id = r.author_id LEFT JOIN accounts rv ON rv.id = r.reviewer_id WHERE r.id = ?
`);
const feedComment = db.prepare(`
  SELECT c.id, c.body, c.created_at, COALESCE(a.name, c.author) AS author, a.id IS NOT NULL AS verified
  FROM comments c LEFT JOIN accounts a ON a.id = c.account_id WHERE c.id = ?
`);

const FEED_KINDS = ['edits', 'comments', 'motds', 'shops'];
// "a,b,c" as a JSON list for json_each, or null when not given. Only plot-ID
// shaped values (the search and filters can send every plot: 200 at most).
function listParam(value, keep) {
  if (typeof value !== 'string') return null;
  return JSON.stringify(value.split(',').filter(keep).slice(0, 400));
}

// One person's same edit at many plots within an hour (the head check,
// auto-tagging) is one item in What's new (the client's buildFeed draws it),
// so a page counts it as one entry and never splits it: a run of at least
// BULK_MIN plots counts once.
const BULK_MS = 60 * 60 * 1000;
const BULK_MIN = 5;
const READ_ROWS = 200; // read this many at a time
const MOST_ROWS = 2000; // a page never reads more than this
const timeOf = (at) => Date.parse(`${at.replace(' ', 'T')}Z`);

// Same person, same note, same fields changed; not an undo.
function bulkKey(c) {
  if (c.action !== 'edit' || !c.author || /^(Undo|Revert) of #\d+$/.test(c.summary ?? '')) return null;
  const tags = c.tags && (c.tags.added.length || c.tags.removed.length);
  return JSON.stringify([c.author, c.summary ?? '', (c.changes ?? []).map((f) => f.field), !!tags, !!c.icon, !!c.images]);
}

function feedEntry(r) {
  return {
    kind: r.kind, plot_id: r.plot_id, at: r.at,
    ...(r.kind === 'change'
      ? { change: savedChange(feedRevision.get(r.id)) }
      : { comment: (({ verified, ...c }) => ({ ...c, verified: !!verified }))(feedComment.get(r.id)) }),
  };
}

// Each entry: { kind, plot_id, at, change | comment }. `next` is where the
// next page starts (null on the last one). `plots` and `kinds` (comma lists)
// narrow it to what the search, filters and Show menu pick, so each page
// is 50 of those (a bulk run counting as one).
router.get('/feed', (req, res) => {
  const { at = null, kind = null } = req.query;
  const id = Number.parseInt(req.query.id, 10);
  let from = typeof at === 'string' && ['change', 'comment'].includes(kind) && Number.isInteger(id) ? { at, kind, id } : { at: null, kind: null, id: null };
  const plots = listParam(req.query.plots, (p) => /^[a-z0-9-]{1,40}$/.test(p));
  const kinds = listParam(req.query.kinds, (k) => FEED_KINDS.includes(k));

  const entries = [];
  const runs = new Map(); // bulk key -> its latest run
  const allRuns = [];
  let single = 0; // entries that can't be part of a run
  const count = () => single + allRuns.reduce((n, run) => n + (run.plots.size >= BULK_MIN ? 1 : run.size), 0);
  let next = null;
  read: for (;;) {
    const rows = feedPage.all({ ...from, plots, kinds, limit: READ_ROWS });
    for (const r of rows) {
      const t = timeOf(r.at);
      if (count() >= FEED_PAGE || entries.length >= MOST_ROWS) {
        // Full: stop once no run could still go on (an hour past its newest).
        const going = allRuns.some((run) => run.size > 1 && run.newest - t <= BULK_MS);
        if (!going || entries.length >= MOST_ROWS) {
          const last = entries.at(-1);
          next = { at: last.at, kind: last.kind, id: last.kind === 'change' ? last.change.id : last.comment.id };
          break read;
        }
      }
      const entry = feedEntry(r);
      entries.push(entry);
      const key = entry.change && bulkKey(entry.change);
      if (!key) { single += 1; continue; }
      const run = runs.get(key);
      if (run && run.newest - t <= BULK_MS) {
        run.size += 1;
        run.plots.add(r.plot_id);
      } else {
        const fresh = { newest: t, size: 1, plots: new Set([r.plot_id]) };
        runs.set(key, fresh);
        allRuns.push(fresh);
      }
    }
    if (rows.length < READ_ROWS) break;
    const last = rows.at(-1);
    from = { at: last.at, kind: last.kind, id: last.id };
  }
  res.json({ entries, next });
});

// --- Approve and reject ---

// Loads a pending revision the account may review, or answers with an error.
function reviewable(req, res) {
  if (!req.account) return void res.status(401).json({ error: 'Log in first.' });
  const revision = getRevision.get(req.params.id);
  if (!revision) return void res.status(404).json({ error: 'Edit not found' });
  if (revision.status !== 'pending') return void res.status(409).json({ error: 'This edit has already been reviewed.' });
  const shop = getCurrentShop.get(revision.plot_id) ?? null;
  if (!canReview(req.account, revision, shop)) return void res.status(403).json({ error: "You can't review this edit." });
  return { revision, shop };
}

router.post('/revisions/:id/approve', (req, res) => {
  const found = reviewable(req, res);
  if (!found) return;
  const { revision, shop } = found;
  if (isStale(revision, shop)) {
    return res.status(409).json({ error: 'This edit was for a shop that has since changed hands, so it can only be rejected.', stale: true });
  }
  const overrides = req.body.values ?? {};
  let values = null;
  // For the log: how each clash was settled, and text the reviewer fixed.
  let resolved = null;
  let suggested = null; // what approving as-is would have saved
  if (revision.action === 'edit') {
    const merged = mergeEdit(parse(revision.base), parse(revision.proposed), snapshotOf(shop));
    const open = merged.conflicts.filter((c) => !(c.field in overrides));
    if (open.length) {
      return res.status(409).json({ error: 'Some fields changed since this edit was made. Choose a value for each.', conflicts: open });
    }
    const cleaned = cleanSnapshot(overrides, merged.values);
    if (cleaned.error) return res.status(400).json({ error: cleaned.error });
    if (cleaned.snapshot.owner !== shop.owner) {
      return res.status(400).json({ error: 'The owner can only change through "A new shop is here".' });
    }
    values = cleaned.snapshot;
    suggested = merged.values;
    if (changesImages(values, suggested)) {
      const imageError = checkReviewImages(values, snapshotOf(shop), suggested);
      if (imageError) return res.status(400).json({ error: imageError });
    }
    resolved = merged.conflicts.map((c) => ({
      field: c.field, kept: values[c.field] === c.mine ? 'mine' : values[c.field] === c.theirs ? 'current' : 'edited',
    }));
  } else if (revision.action === 'open') {
    const cleaned = cleanSnapshot(overrides, parse(revision.proposed));
    if (cleaned.error) return res.status(400).json({ error: cleaned.error });
    if (!cleaned.snapshot.owner) return res.status(400).json({ error: 'A new shop needs an owner.' });
    values = cleaned.snapshot;
    suggested = parse(revision.proposed);
  }
  const clashed = new Set(resolved?.map((x) => x.field));
  const edited = suggested && SHOP_FIELDS.filter((f) => !clashed.has(f) && values[f] !== suggested[f])
    .map((f) => ({ field: f, suggested: suggested[f], saved: values[f] }));
  // The reviewer changed the suggested tags or images too (7.14: Edit and
  // approve has the tag picker and the images).
  const tagsFixed = !!suggested && !sameTags(values.tag_ids, suggested.tag_ids);
  const imagesFixed = revision.action === 'edit' && changesImages(values, suggested);

  const author = getAccountName.get(revision.author_id) ?? null;
  const result = db.transaction(() => {
    const applied = applyRevision({
      action: revision.action, plotId: revision.plot_id, shop, values, author, credit: credit(req.account),
    });
    finishReview.run({
      id: revision.id, status: 'approved', reviewer_id: req.account.id, review_note: cleanNote(req.body.note),
      old_values: json(applied.old_values), new_values: json(applied.new_values),
    });
    if (applied.moved) recordMove({ moved: applied.moved, partOf: revision.id, toPlot: revision.plot_id, account: req.account });
    // Suggested images the reviewer left out go, like a rejected suggestion's.
    // (An empty plot has no values: nothing is kept.)
    discardImages(parse(revision.proposed), [...values?.image_ids ?? [], ...(values?.icon_id ? [values.icon_id] : [])]);
    logRevision(req, 'approve', {
      revisionId: revision.id, plotId: revision.plot_id, ...made(revision.action, applied),
      author: author?.name, summary: revision.summary, note: cleanNote(req.body.note), resolved, edited,
      ...(tagsFixed && { tags_fixed: true }), ...(imagesFixed && { images_fixed: true }),
    });
    return { changed: applied.changed };
  })();
  headAfterSave(revision.plot_id); // in the background (7.35b)
  res.json({ status: 'approved', ...result });
});

router.post('/revisions/:id/reject', (req, res) => {
  const found = reviewable(req, res);
  if (!found) return;
  const { revision } = found;
  const note = cleanNote(req.body.note);
  db.transaction(() => {
    finishReview.run({
      id: revision.id, status: 'rejected', reviewer_id: req.account.id, review_note: note,
      old_values: null, new_values: null,
    });
    // Kept for a while (REJECTED_HOURS), so the rejection can be reopened.
    holdRejectedImages(parse(revision.proposed));
  })();
  logRevision(req, 'reject', {
    revisionId: revision.id, plotId: revision.plot_id, ...asked(parsed(revision)),
    author: getAccountName.get(revision.author_id)?.name, summary: revision.summary, note,
  });
  res.json({ status: 'rejected' });
});

// --- Undo your own Force edit ---

// A Force edit's author can put back what it changed, while nobody has
// changed those fields since (undoCheck): an undo never throws away someone
// else's later work. After that, it's an ordinary edit.
router.post('/revisions/:id/undo', revisionLimit, (req, res) => {
  const account = req.account;
  if (!account) return res.status(401).json({ error: 'Log in first.' });
  const revision = getRevision.get(req.params.id);
  if (!revision || revision.author_id !== account.id || !revision.direct || revision.status !== 'approved') {
    return res.status(404).json({ error: 'Edit not found' });
  }
  const { problem, shop, row, moved, values } = undoCheck(revision);
  if (problem) return res.status(409).json({ error: problem });
  // The same rule as making the change now: an owner can undo an edit to
  // their own shop; closing or replacing a shop needs a moderator.
  const [from, to] = values ? [snapshotOf(shop), values] : [row.new_values, row.old_values];
  if (!canPublishEdit(account, revision.action === 'edit' ? 'edit' : 'open', shop, from, to)) {
    return res.status(403).json({ error: "You can't undo this edit." });
  }
  const result = db.transaction(() => putBack(req, { revision, row, shop, moved, values, kind: 'undo' }))();
  res.status(201).json({ status: 'undone', ...result });
});

// A moderator reverts any applied change from the Mod log (7.20): a Force
// edit, an approved suggestion, a new shop, an empty plot. An edit goes back
// field by field; a new shop or empty plot only while it's the last change
// (undoCheck). A reverted suggestion goes back to Needs review.
router.post('/revisions/:id/revert', (req, res) => {
  if (!isStaff(req.account)) return res.status(403).json({ error: 'Only moderators can revert changes.' });
  const revision = getRevision.get(req.params.id);
  if (!revision) return res.status(404).json({ error: 'Change not found' });
  const { problem, shop, row, moved, values } = undoCheck(revision);
  if (problem) return res.status(409).json({ error: problem });
  const result = db.transaction(() => {
    // The page first (it takes the suggestion's images off), then the
    // suggestion back to review (its images wait again).
    const done = putBack(req, { revision, row, shop, moved, values, kind: 'revert', requeues: !revision.direct });
    const requeued = revision.direct ? null : requeueSuggestion(revision).id;
    return { ...done, requeued };
  })();
  res.status(201).json({ status: 'reverted', ...result });
});

// A moderator reopens a rejected suggestion from the Mod log (7.20): a copy
// goes back to Needs review, with its images if they're still kept (a
// rejection keeps them REJECTED_HOURS). Once per rejection.
const copyOf = db.prepare('SELECT id FROM revisions WHERE copied_from = ? LIMIT 1').pluck();
router.post('/revisions/:id/reopen', (req, res) => {
  if (!isStaff(req.account)) return res.status(403).json({ error: 'Only moderators can reopen suggestions.' });
  const revision = getRevision.get(req.params.id);
  if (!revision || revision.status !== 'rejected') return res.status(404).json({ error: 'Rejected suggestion not found' });
  if (copyOf.get(revision.id)) return res.status(409).json({ error: 'This suggestion has already been reopened.' });
  const result = db.transaction(() => {
    const { id, lostImages } = requeueSuggestion(revision);
    logRevision(req, 'reopen', {
      revisionId: id, plotId: revision.plot_id, ...asked(parsed(revision)), reopened: revision.id,
      author: getAccountName.get(revision.author_id)?.name, lost_images: lostImages || null,
    });
    return { id, lost_images: lostImages };
  })();
  res.status(201).json({ status: 'reopened', ...result });
});

// Undo and Revert: put the page (and a move's other plot) back as it was
// before `revision`, saved as a revision of its own, and logged. Call inside
// a transaction.
function putBack(req, { revision, row, shop, moved, values, kind, requeues = false }) {
  const account = req.account;
  const applied = applyUndo({ revision: row, shop, account, moved, values });
  const id = recordDirect({
    plotId: revision.plot_id, shopId: shop?.id ?? null, action: applied.action, base: applied.old_values,
    proposed: applied.new_values, summary: `${kind === 'undo' ? 'Undo' : 'Revert'} of #${revision.id}`, account, applied,
    reverts: revision.id,
  });
  if (moved) {
    recordMove({
      moved: { shop: getShop.get(moved.shop_id), old_values: parse(moved.old_values) },
      partOf: id, toPlot: revision.plot_id, account, reopen: true,
    });
  }
  logRevision(req, kind, {
    revisionId: id, plotId: revision.plot_id, ...made(applied.action, applied), undid: revision.id, moved_back: moved?.plot_id,
    ...(requeues && { requeued: true }),
  });
  return { id, changed: applied.changed };
}

export default router;
