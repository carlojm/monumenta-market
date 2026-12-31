// server/lib/heads.js
//
// Player heads as shop icons (7.35). The server asks Mojang, never a
// third-party face site and never the visitor's browser: visitors only ever
// load our own copy from R2. A head is the face on the owner's skin (with
// its hat layer), enlarged to the icon size by copying pixels, so it stays
// crisp. Owners without a skin of their own get Steve's face.
//
// A check (checkShopHead) also saves the owner's UUID on the shop, and with
// it notices two things later on: a new skin (the head is replaced) and a
// new Minecraft name (the owner field follows). Each is a page change by
// the site, in the shop's History, so Undo and Revert work as for any edit.
//
// Mojang publishes no rate limits (community notes say about 200 profile
// lookups a minute per IP), so checks run one shop at a time with a pause,
// and stop at the first "too many requests".
//
// Tests point the three addresses at a fake Mojang (MOJANG_*_URL); in
// TEST_MODE nothing ever reaches the real one.

import crypto from 'node:crypto';
import sharp from 'sharp';
import db from '../db/init.js';
import { TEST_MODE } from './env.js';
import { putFile, removeFiles, urlFor } from './imageStore.js';
import { logModAction } from './modlog.js';
import { HEAD_COPY } from './headCopy.js';
import { applyRevision, recordDirect, snapshotOf } from './revisions.js';

const address = (key, real) => process.env[key] ?? (TEST_MODE ? '' : real);
const NAMES_URL = address('MOJANG_NAMES_URL', 'https://api.minecraftservices.com/minecraft/profile/lookup/name');
const PROFILES_URL = address('MOJANG_PROFILES_URL', 'https://sessionserver.mojang.com/session/minecraft/profile');
const TEXTURES_URL = address('MOJANG_TEXTURES_URL', 'https://textures.minecraft.net');
const STEVE_SKIN = '/texture/1a4af718455d4aab528e7a61f86fa25e6a369d1768dcb13f7df319a713eb810b';

const TIMEOUT_MS = 8000;
const MAX_BYTES = 64 * 1024; // a skin is 1 to 10 KB; profiles are smaller
const ICON_SIZE = 128; // as uploaded icons (lib/images.js)
const PAUSE_MS = TEST_MODE ? 0 : 1500; // between shops: up to 3 requests each, so about 2 a second

// Off in TEST_MODE unless a test gives a fake Mojang: every save would
// otherwise try (and log a failure).
export const headsEnabled = /^https?:\/\//.test(PROFILES_URL);
export const nameLookupsEnabled = /^https?:\/\//.test(NAMES_URL); // uuidForName, the same way

const COPY = HEAD_COPY; // its wording (lib/headCopy.js)

// Mojang said "too many requests": stop, and try again later.
export class MojangBusy extends Error {}
class MojangError extends Error {}

const MC_NAME = /^[A-Za-z0-9_]{1,16}$/;
const plainUuid = (uuid) => {
  const id = String(uuid ?? '').replaceAll('-', '').toLowerCase();
  return /^[0-9a-f]{32}$/.test(id) ? id : null;
};

// One GET to Mojang: the body, or null when it says "no such player".
async function get(url) {
  if (!/^https?:\/\//.test(url)) throw new MojangError('No Mojang address set'); // TEST_MODE without a fake Mojang
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
  if (res.status === 429) throw new MojangBusy('Mojang asked us to slow down');
  if (res.status === 404 || res.status === 204) return null;
  if (!res.ok) throw new MojangError(`Mojang answered ${res.status}`);
  if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new MojangError('Answer too big');
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_BYTES) throw new MojangError('Answer too big');
  return body;
}

async function getJson(url) {
  const body = await get(url);
  if (!body) return null;
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new MojangError('Answer was not JSON');
  }
}

// The skin's address from a profile, or null when the player has none of
// their own. Only Mojang's texture server is accepted (over https).
function skinUrl(profile) {
  const packed = profile.properties?.find((p) => p.name === 'textures')?.value;
  if (!packed) return null;
  let raw;
  try {
    raw = JSON.parse(Buffer.from(packed, 'base64').toString('utf8')).textures?.SKIN?.url;
  } catch {
    throw new MojangError('Unreadable textures');
  }
  if (!raw) return null;
  const url = new URL(raw);
  if (url.hostname === 'textures.minecraft.net') url.protocol = 'https:';
  if (url.origin !== new URL(TEXTURES_URL).origin) throw new MojangError(`Skin from an unexpected place: ${url.origin}`);
  return url.href;
}

// The player as Mojang knows them now: { uuid, name, skin, isDefault }, or
// null if there's no such player. By UUID when we have one (it never
// changes hands), else by name.
export async function findPlayer({ name, uuid }) {
  let id = plainUuid(uuid);
  if (!id) {
    if (!MC_NAME.test(name ?? '')) return null;
    const found = await getJson(`${NAMES_URL}/${encodeURIComponent(name)}`);
    id = plainUuid(found?.id);
    if (!id) return null;
  }
  const profile = await getJson(`${PROFILES_URL}/${id}`);
  if (!profile || !MC_NAME.test(profile.name ?? '')) return null;
  const skin = skinUrl(profile);
  return { uuid: id, name: profile.name, skin: skin ?? new URL(STEVE_SKIN, TEXTURES_URL).href, isDefault: !skin };
}

// A player's UUID from their name (12/31, for lib/visitLog.js): one
// request, the first half of findPlayer. null if there's no such player;
// throws MojangBusy when asked to slow down.
export async function uuidForName(name) {
  if (!MC_NAME.test(name ?? '')) return null;
  const found = await getJson(`${NAMES_URL}/${encodeURIComponent(name)}`);
  return plainUuid(found?.id);
}

// The face (and hat layer) from a 64x64 skin (or an old 64x32 one), as the
// icon: a 128x128 lossless WebP.
export async function faceFromSkin(png) {
  let meta;
  try {
    meta = await sharp(png, { limitInputPixels: 64 * 64 }).metadata();
  } catch {
    throw new MojangError('Unreadable skin');
  }
  if (meta.format !== 'png' || meta.width !== 64 || ![32, 64].includes(meta.height)) throw new MojangError('Not a skin');
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => (y * 64 + x) * 4;
  // Old 64x32 skins often fill the hat layer with one solid color, which the
  // game ignores; so do we.
  const hat = [];
  for (let y = 8; y < 16; y++) for (let x = 40; x < 48; x++) hat.push(data.readUInt32BE(at(x, y)));
  const useHat = meta.height === 64 || new Set(hat).size > 1;
  const face = Buffer.alloc(8 * 8 * 4);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const f = at(8 + x, 8 + y);
      const h = at(40 + x, 8 + y);
      const a = useHat ? data[h + 3] / 255 : 0;
      for (let c = 0; c < 3; c++) face[(y * 8 + x) * 4 + c] = Math.round(data[h + c] * a + data[f + c] * (1 - a));
      face[(y * 8 + x) * 4 + 3] = 255;
    }
  }
  return sharp(face, { raw: { width: 8, height: 8, channels: 4 } })
    .resize(ICON_SIZE, ICON_SIZE, { kernel: 'nearest' }).webp({ lossless: true }).toBuffer();
}

// --- Checking one shop ---

const shopById = db.prepare(`SELECT s.*, p.is_guild FROM shops s JOIN plots p ON p.id = s.plot_id
  WHERE s.id = ? AND s.closed_at IS NULL`);
const accountUuid = db.prepare('SELECT uuid FROM accounts WHERE name = ? COLLATE NOCASE');
const currentIcon = db.prepare(`SELECT id, source, source_ref FROM images
  WHERE shop_id = ? AND kind = 'icon' AND status = 'approved' ORDER BY id DESC LIMIT 1`);
const insertHead = db.prepare(`
  INSERT INTO images (shop_id, kind, status, url, storage_key, width, height, sort_order, account_id, created_at, source, source_ref)
  VALUES (@shop_id, 'icon', 'draft', @url, @storage_key, ${ICON_SIZE}, ${ICON_SIZE}, 0, @account_id, CURRENT_TIMESTAMP, @source, @source_ref)
`);
const deleteImage = db.prepare('DELETE FROM images WHERE id = ?');
const markChecked = db.prepare('UPDATE shops SET owner_uuid = ?, head_checked_at = CURRENT_TIMESTAMP WHERE id = ?');
const markTried = db.prepare('UPDATE shops SET head_checked_at = CURRENT_TIMESTAMP WHERE id = ?');

const isHead = (icon) => icon && ['head', 'default-head'].includes(icon.source);

// Checks one current shop with Mojang and brings it up to date: saves the
// owner's UUID; gives it the owner's head as its icon if it has none (when
// `add`, and nobody removed its icon: no_head), or a new one if its head's
// skin changed (an uploaded icon is never touched);
// and follows a new Minecraft name (only when found by UUID, so it can't be
// a different player). Returns what happened: a list of 'added', 'updated',
// 'renamed', or ['unchanged'] / ['not-found'] / ['skipped'] (a guild's shop,
// or the shop changed while Mojang was asked).
// `actor`: the account the change is credited to, or null for the site.
export async function checkShopHead(shopId, actor, { add = true } = {}) {
  const shop = shopById.get(shopId);
  if (!shop || shop.is_guild || shop.guild_name || !shop.owner) return ['skipped'];
  const knownUuid = shop.owner_uuid ?? accountUuid.get(shop.owner)?.uuid ?? null;
  const player = await findPlayer({ name: shop.owner, uuid: knownUuid });
  if (!player) {
    markTried.run(shop.id);
    return ['not-found'];
  }

  const icon = currentIcon.get(shop.id);
  const newFace = (!icon && add && !shop.no_head) || (isHead(icon) && icon.source_ref !== player.skin);
  let image = null;
  if (newFace) {
    const png = await get(player.skin);
    if (!png) throw new MojangError('Skin missing');
    const webp = await faceFromSkin(png);
    const key = crypto.randomUUID();
    await putFile(`${key}.webp`, webp, 'image/webp');
    image = {
      key,
      id: insertHead.run({
        shop_id: shop.id, url: urlFor(`${key}.webp`), storage_key: key, account_id: actor?.id ?? null,
        source: player.isDefault ? 'default-head' : 'head', source_ref: player.skin,
      }).lastInsertRowid,
    };
  }
  // Only a lookup by UUID can tell a rename apart from a name that changed hands.
  const renamed = !!knownUuid && player.name.toLowerCase() !== shop.owner.toLowerCase();

  const outcome = db.transaction(() => {
    const now = shopById.get(shop.id);
    if (!now || now.owner !== shop.owner) return null; // changed meanwhile: leave it be
    markChecked.run(player.uuid, shop.id);
    if (!image && !renamed) return ['unchanged'];
    const before = snapshotOf(now);
    const values = { ...before, owner: renamed ? player.name : now.owner, icon_id: image ? image.id : before.icon_id };
    const applied = applyRevision({ action: 'edit', plotId: now.plot_id, shop: now, values, author: actor, credit: COPY.credit });
    markChecked.run(player.uuid, shop.id); // (applyRevision cleared it if the owner changed)
    const result = [...(image ? [icon ? 'updated' : 'added'] : []), ...(renamed ? ['renamed'] : [])];
    recordDirect({
      plotId: now.plot_id, shopId: now.id, action: 'edit', base: before, proposed: values, account: actor, applied,
      summary: result.map((r) => COPY[r]).join('; '),
    });
    return result;
  })();
  if (!outcome && image) {
    deleteImage.run(image.id);
    await removeFiles([`${image.key}.webp`]);
  }
  return outcome ?? ['skipped'];
}

// --- After a page change is saved (7.35b) ---

const shopOnPlot = db.prepare(`SELECT s.id, s.head_checked_at, s.owner_uuid,
  s.head_checked_at < datetime('now', '-1 day') AS due FROM shops s WHERE s.plot_id = ? AND s.closed_at IS NULL`);
const checking = new Set(); // shop ids being checked now, so quick saves don't double up
// After a failed check (Mojang busy or down), tries again after these waits
// (shorter in tests: HEAD_RETRY_MS, in milliseconds, comma-separated).
const RETRY_MS = process.env.HEAD_RETRY_MS?.split(',').map(Number) ?? [60_000, 5 * 60_000];

// Called after any saved change to a plot's page (a Force edit, an approved
// suggestion, the plot editor). A shop never checked for its owner (a new
// shop, a new owner) gets its head; otherwise it's refreshed at most once a
// day (new skin, new name), without adding a head it doesn't have. Runs in
// the background: the save never waits for Mojang.
// 12/21 (a new owner got no head): a failed check tries again (RETRY_MS),
// and while the owner was never found (no UUID yet), the daily check may
// still add a head, so a name Mojang missed once isn't skipped for good.
export function headAfterSave(plotId, attempt = 0) {
  if (!headsEnabled) return;
  const shop = shopOnPlot.get(plotId);
  if (!shop || checking.has(shop.id)) return;
  const fresh = !shop.head_checked_at;
  if (!fresh && !shop.due) return;
  checking.add(shop.id);
  checkShopHead(shop.id, null, { add: fresh || !shop.owner_uuid })
    .catch((err) => {
      console.error(`Head check after a save failed for shop ${shop.id}: ${err.message}`);
      if (attempt < RETRY_MS.length) setTimeout(() => headAfterSave(plotId, attempt + 1), RETRY_MS[attempt]).unref();
    })
    .finally(() => checking.delete(shop.id));
}

// --- The edit form's "use the owner's head" (7.35b) ---

// The owner's head as `account`'s draft icon for `shop`, like an upload
// (lib/images.js): it reaches the page only through an edit. null if Mojang
// doesn't know the owner. Throws MojangBusy, or MojangError if it failed.
export async function headDraft(shop, account) {
  const player = await findPlayer({ name: shop.owner, uuid: shop.owner_uuid ?? accountUuid.get(shop.owner)?.uuid });
  if (!player) return null;
  const png = await get(player.skin);
  if (!png) throw new MojangError('Skin missing');
  const webp = await faceFromSkin(png);
  const key = crypto.randomUUID();
  await putFile(`${key}.webp`, webp, 'image/webp');
  return insertHead.run({
    shop_id: shop.id, url: urlFor(`${key}.webp`), storage_key: key, account_id: account.id,
    source: player.isDefault ? 'default-head' : 'head', source_ref: player.skin,
  }).lastInsertRowid;
}

// --- Checking every player shop (admin Tools, 7.35) ---

const playerShops = db.prepare(`SELECT s.id FROM shops s JOIN plots p ON p.id = s.plot_id
  WHERE s.closed_at IS NULL AND p.is_guild = 0 AND s.guild_name IS NULL AND s.owner IS NOT NULL ORDER BY s.plot_id`);

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const COUNTS = ['added', 'updated', 'renamed', 'unchanged', 'not-found', 'failed'];

let job = null; // one at a time; kept in memory (one server)

// The current or last run, for the Tools tab.
export const headJob = () => job;

// Starts checking every player shop in the background, credited to `actor`.
// Returns the job, or null if one is already running.
export function startHeadJob(actor) {
  if (job?.running) return null;
  const ids = playerShops.all().map((r) => r.id);
  job = {
    running: true, total: ids.length, done: 0, stopped: null,
    counts: Object.fromEntries(COUNTS.map((k) => [k, 0])),
    started_at: new Date().toISOString(), finished_at: null,
  };
  const run = job;
  (async () => {
    for (const id of ids) {
      try {
        for (const result of await checkShopHead(id, actor)) if (result in run.counts) run.counts[result]++;
      } catch (err) {
        if (err instanceof MojangBusy) {
          run.stopped = 'busy';
          break;
        }
        run.counts.failed++;
        console.error(`Head check failed for shop ${id}: ${err.message}`);
      }
      run.done++;
      await pause(PAUSE_MS);
    }
    run.running = false;
    run.finished_at = new Date().toISOString();
    logModAction({ account: actor }, 'heads.check', 'plots',
      `Checked player heads for ${run.done} of ${run.total} shops`, { data: { counts: run.counts, stopped: run.stopped } });
  })();
  return job;
}

// --- The navbar's head: the logged-in player's face (12/21) ---

// Called on every page load (GET /api/auth/me): if the account's head is
// missing or over a day old, it's fetched in the background (the page never
// waits); the next page load shows it. After a failure, not again for 10
// minutes. One profile request (by UUID); the skin only when it changed.
// Files are named after the skin, so players sharing one (Steve) share a
// file, and none is ever deleted: a few KB each.
const accountHeadDue = db.prepare(`SELECT id, uuid, head_ref FROM accounts
  WHERE id = ? AND (head_checked_at IS NULL OR head_checked_at < datetime('now', '-1 day'))`);
const saveAccountHead = db.prepare(`UPDATE accounts SET head_url = COALESCE(@url, head_url), head_ref = @ref,
  head_checked_at = CURRENT_TIMESTAMP WHERE id = @id`);
const ACCOUNT_RETRY_MS = 10 * 60_000;
const accountTries = new Map(); // account id -> when a check last started (failures wait ACCOUNT_RETRY_MS)

export function accountHeadIfDue(accountId) {
  if (!headsEnabled) return;
  const account = accountHeadDue.get(accountId);
  const tried = accountTries.get(accountId);
  if (!account || (tried && Date.now() - tried < ACCOUNT_RETRY_MS)) return;
  accountTries.set(accountId, Date.now());
  accountHead(account)
    .then(() => accountTries.delete(accountId))
    .catch((err) => console.error(`Head for account ${accountId} failed: ${err.message}`));
}

async function accountHead(account) {
  const player = await findPlayer({ uuid: account.uuid });
  if (!player) return saveAccountHead.run({ id: account.id, url: null, ref: account.head_ref });
  if (player.skin === account.head_ref) return saveAccountHead.run({ id: account.id, url: null, ref: player.skin });
  const png = await get(player.skin);
  if (!png) throw new MojangError('Skin missing');
  const key = `head-${crypto.createHash('sha256').update(player.skin).digest('hex').slice(0, 32)}`;
  await putFile(`${key}.webp`, await faceFromSkin(png), 'image/webp');
  saveAccountHead.run({ id: account.id, url: urlFor(`${key}.webp`), ref: player.skin });
}
