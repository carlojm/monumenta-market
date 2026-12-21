// server/routes/motd.js
//
// A shop's MOTD (7.31), mounted at /api: one line its owner or maintainers
// (or a moderator) post without review. It shows on the card and the page
// for MOTD_DAYS. Only the latest is kept on the shop; each post, take-down
// and removal is also a 'motd' revision (History) and a Mod log entry. A
// post counts as an "Active" status report.
//   POST   /plots/:id/motd {text}            post (or post again)
//   DELETE /plots/:id/motd                   take it down (the shop's people: the text is kept for
//                                            "Post again") or remove it (a moderator: the text goes)
//   POST   /plots/:id/motd/restore {revision_id}   a moderator puts a removed MOTD back (Mod log Undo)

import express from 'express';
import db from '../db/init.js';
import { logModAction } from '../lib/modlog.js';
import { MOTD_MAX, MOTD_PER_DAY, cleanMotd, liveMotd } from '../lib/motd.js';
import { isStaff, recordDirect, runsShop } from '../lib/revisions.js';
import { getCurrentShop } from '../lib/shops.js';
import { requireModerator } from '../middleware/adminAuth.js';

const router = express.Router();

const NO_ACCESS = "You don't have access to this.";
const setMotd = db.prepare('UPDATE shops SET motd = ?, motd_posted_at = ? WHERE id = ?');
const postNow = db.prepare('UPDATE shops SET motd = ?, motd_posted_at = CURRENT_TIMESTAMP WHERE id = ?');
const markActive = db.prepare("INSERT INTO reports (plot_id, shop_id, activity) VALUES (?, ?, 'active')");
const postsToday = db.prepare(`SELECT count(*) FROM revisions WHERE shop_id = ? AND action = 'motd'
  AND summary LIKE 'Posted MOTD:%' AND created_at > datetime('now', '-1 day')`).pluck();
const getRevision = db.prepare("SELECT * FROM revisions WHERE id = ? AND action = 'motd'");

// A MOTD change, as a revision: { motd } before and after.
function record(req, shop, before, after, summary) {
  const values = (motd) => ({ motd });
  return recordDirect({
    plotId: shop.plot_id, shopId: shop.id, action: 'motd', base: values(before), proposed: values(after), summary,
    account: req.account, applied: { old_values: values(before), new_values: values(after) },
  });
}

function shopFor(req, res) {
  if (!req.account) return void res.status(401).json({ error: 'Log in first.' });
  const shop = getCurrentShop.get(req.params.id);
  if (!shop) return void res.status(404).json({ error: 'Plot not found' });
  return shop;
}

router.post('/plots/:id/motd', (req, res) => {
  const shop = shopFor(req, res);
  if (!shop) return;
  if (!runsShop(req.account, shop) && !isStaff(req.account)) return res.status(403).json({ error: NO_ACCESS });
  const text = cleanMotd(req.body?.text);
  if (!text) return res.status(400).json({ error: 'Something went wrong. Please try again.' });
  if (text.length > MOTD_MAX) return res.status(400).json({ error: `MOTDs can be at most ${MOTD_MAX} characters.` });
  if (postsToday.get(shop.id) >= MOTD_PER_DAY) {
    return res.status(429).json({ error: `This shop has posted ${MOTD_PER_DAY} MOTDs today. Try again tomorrow.` });
  }
  const summary = `Posted MOTD: "${text}"`;
  const result = db.transaction(() => {
    const before = liveMotd(shop)?.text ?? null;
    postNow.run(text, shop.id);
    markActive.run(shop.plot_id, shop.id);
    const id = record(req, shop, before, text, summary);
    logModAction(req, 'shop.motd', `plot:${shop.plot_id}`, summary, { revisionId: id });
    return { id };
  })();
  res.status(201).json({ ...result, motd: liveMotd(getCurrentShop.get(shop.plot_id)) });
});

router.delete('/plots/:id/motd', (req, res) => {
  const shop = shopFor(req, res);
  if (!shop) return;
  const own = runsShop(req.account, shop);
  if (!own && !isStaff(req.account)) return res.status(403).json({ error: NO_ACCESS });
  const live = liveMotd(shop);
  if (!live) return res.status(409).json({ error: 'Something went wrong. Please try again.' });
  db.transaction(() => {
    if (own) {
      setMotd.run(shop.motd, null, shop.id); // the text stays, for "Post again"
      const id = record(req, shop, live.text, null, 'Took down the MOTD');
      logModAction(req, 'shop.motd_takedown', `plot:${shop.plot_id}`, 'Took down the MOTD', { revisionId: id });
    } else {
      setMotd.run(null, null, shop.id);
      const id = record(req, shop, live.text, null, 'MOTD removed by a moderator');
      logModAction(req, 'shop.motd_remove', `plot:${shop.plot_id}`, `Removed ${shop.owner}'s MOTD: "${live.text}"`,
        { revisionId: id, data: { text: live.text, posted_at: shop.motd_posted_at, shop_id: shop.id } });
    }
  })();
  res.json({ motd: null });
});

// The Mod log's Undo for a removal: the same text, with its original time
// (so it still expires when it would have), and a line in History. Only
// while the shop has no MOTD.
router.post('/plots/:id/motd/restore', requireModerator, (req, res) => {
  const shop = getCurrentShop.get(req.params.id);
  const removal = getRevision.get(Number(req.body?.revision_id));
  const before = removal && JSON.parse(removal.old_values)?.motd;
  if (!shop || !removal || removal.shop_id !== shop.id || !before) return res.status(404).json({ error: 'Not found' });
  if (shop.motd) return res.status(409).json({ error: 'Something went wrong. Please try again.' });
  const entry = db.prepare("SELECT data FROM mod_log WHERE revision_id = ? AND action = 'shop.motd_remove'").get(removal.id);
  const postedAt = entry ? JSON.parse(entry.data).posted_at : null;
  db.transaction(() => {
    setMotd.run(before, postedAt, shop.id);
    record(req, shop, null, before, 'MOTD put back by a moderator');
  })();
  res.json({ motd: liveMotd(getCurrentShop.get(shop.plot_id)) });
});

export default router;
