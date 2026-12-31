// server/lib/visitLog.js
//
// Visit history (12/31): each visit to a plot, and to the island as a whole,
// by player UUID, kept indefinitely (the people and visits tables, db/init.js).
// It feeds the market's visit stats, which only ever show totals, and each
// player's own history, shown only to them.
//
// Fed by the foot-traffic sampler (lib/plotVisits.js), every 30 seconds:
// each player on the island is at '_island', and maybe in a plot. A sample
// extends the player's latest visit there if it ended less than GAP ago, and
// otherwise starts a new one. Rows are updated as visits go on, so a restart
// loses nothing.
//
// Names are never stored. Dynmap gives names, not UUIDs, so each name is
// looked up: a linked account already has its UUID; otherwise Mojang is
// asked (lib/heads.js), one name at a time. Answers are kept in memory for a
// day, which also notices a name passing to another player. Samples taken
// while a name waits for its answer wait in memory too, then are written.
//
// Opting out (optOut): the player's visits are deleted and they aren't
// recorded again. Their people row stays, with opted_out_at, so the
// recorder knows to skip them.

import db from '../db/init.js';
import { TEST_MODE } from './env.js';
import { MojangBusy, nameLookupsEnabled, uuidForName } from './heads.js';

const SAMPLE_SECONDS = 30;
const GAP = 120; // seconds: back within this, it's the same visit
const NAME_TTL_MS = 24 * 60 * 60 * 1000;
const PAUSE_MS = TEST_MODE ? 0 : 1500; // between Mojang lookups
const RETRY_MS = Number(process.env.VISITS_RETRY_MS) || 5 * 60_000; // after Mojang says slow down, or fails
const MAX_WAITING_SAMPLES = 240; // per name: two hours
const MAX_WAITING_NAMES = 500;

const accountUuid = db.prepare('SELECT uuid FROM accounts WHERE name = ? COLLATE NOCASE');
const addPerson = db.prepare('INSERT INTO people (uuid) VALUES (?) ON CONFLICT (uuid) DO NOTHING');
const findPerson = db.prepare('SELECT id, opted_out_at FROM people WHERE uuid = ?');
const lastVisit = db.prepare('SELECT id, end FROM visits WHERE person_id = ? AND place = ? ORDER BY start DESC LIMIT 1');
const extendVisit = db.prepare('UPDATE visits SET end = @end, seconds = seconds + @seconds WHERE id = @id');
const addVisit = db.prepare(`INSERT INTO visits (person_id, place, start, end, seconds, own)
  VALUES (@person, @place, @start, @end, @seconds, @own)`);

// One spelling for UUIDs: 32 lower-case hex digits, no dashes (accounts
// store them with dashes; Mojang's lookup answers without).
const plain = (uuid) => String(uuid).replaceAll('-', '').toLowerCase();

const uuids = new Map(); // lower-case name -> { uuid (null: no such player), at } (memory only)
const waiting = new Map(); // lower-case name -> { name, samples: [{ place, t, own }] } (memory only)
let lookingUp = false;
let retryTimer = null;

// Writes one player's samples (oldest first).
function writeSamples(uuid, samples) {
  addPerson.run(uuid);
  const person = findPerson.get(uuid);
  if (person.opted_out_at) return;
  for (const s of samples) {
    const last = lastVisit.get(person.id, s.place);
    // At or before the visit's last sample (end - 30): already counted.
    if (last && s.t <= last.end - SAMPLE_SECONDS) continue;
    if (last && s.t - last.end <= GAP) {
      extendVisit.run({ id: last.id, end: s.t + SAMPLE_SECONDS, seconds: SAMPLE_SECONDS });
    } else {
      addVisit.run({ person: person.id, place: s.place, start: s.t, end: s.t + SAMPLE_SECONDS, seconds: SAMPLE_SECONDS, own: s.own ? 1 : 0 });
    }
  }
}
const writeAll = db.transaction((batch) => { for (const [uuid, samples] of batch) writeSamples(uuid, samples); });

// The UUID for a name, if known now: undefined when it has to be looked up.
function knownUuid(key, name) {
  const cached = uuids.get(key);
  if (cached && Date.now() - cached.at < NAME_TTL_MS) return cached.uuid;
  const found = accountUuid.get(name)?.uuid;
  const linked = found && plain(found);
  if (linked) {
    uuids.set(key, { uuid: linked, at: Date.now() });
    return linked;
  }
  return undefined;
}

// One sample. `seen`: [{ name, plot (id or null), own }]; `now`: a Date.
export function recordVisits(seen, now = new Date()) {
  const t = Math.floor(now.getTime() / 1000);
  const batch = [];
  for (const { name, plot, own } of seen) {
    const samples = [{ place: '_island', t, own: false }];
    if (plot) samples.push({ place: plot, t, own });
    const key = name.toLowerCase();
    const uuid = knownUuid(key, name);
    if (uuid) batch.push([uuid, samples]);
    else if (uuid === undefined && nameLookupsEnabled) wait(key, name, samples);
    // null: Mojang has no such player, so there's nobody to record
  }
  if (batch.length) writeAll(batch);
  lookUpWaiting();
}

function wait(key, name, samples) {
  const entry = waiting.get(key);
  if (!entry && waiting.size >= MAX_WAITING_NAMES) return;
  const list = entry?.samples ?? [];
  list.push(...samples);
  if (list.length > MAX_WAITING_SAMPLES) list.splice(0, list.length - MAX_WAITING_SAMPLES);
  waiting.set(key, { name, samples: list });
}

// Asks Mojang about each waiting name, one at a time. Stops when Mojang
// asks us to slow down, or fails, and tries again RETRY_MS later; the
// samples keep waiting.
async function lookUpWaiting() {
  if (lookingUp || retryTimer) return;
  lookingUp = true;
  try {
    for (const [key, { name }] of waiting) {
      let uuid;
      try {
        uuid = await uuidForName(name);
      } catch (err) {
        if (!(err instanceof MojangBusy)) console.warn(`visits: name lookup failed: ${err.message}`);
        retryTimer = setTimeout(() => { retryTimer = null; lookUpWaiting(); }, RETRY_MS);
        retryTimer.unref?.();
        return;
      }
      uuids.set(key, { uuid, at: Date.now() });
      const entry = waiting.get(key);
      waiting.delete(key);
      if (uuid && entry) writeAll([[uuid, entry.samples]]);
      if (PAUSE_MS) await new Promise((resolve) => { setTimeout(resolve, PAUSE_MS); });
    }
  } finally {
    lookingUp = false;
  }
  if (waiting.size) lookUpWaiting(); // names that arrived while we were asking
}

// Opting out and back in (the account page). Opting out deletes the
// player's visits; either way the choice is kept on their people row.
const setOptOut = db.prepare('UPDATE people SET opted_out_at = ? WHERE uuid = ?');
const deleteVisits = db.prepare('DELETE FROM visits WHERE person_id = (SELECT id FROM people WHERE uuid = ?)');
export const setVisitHistory = db.transaction((linkedUuid, on) => {
  const uuid = plain(linkedUuid);
  addPerson.run(uuid);
  setOptOut.run(on ? null : new Date().toISOString(), uuid);
  if (!on) deleteVisits.run(uuid);
});
export const visitHistoryOn = (linkedUuid) => !findPerson.get(plain(linkedUuid))?.opted_out_at;
