// server/lib/livePlayers.js
//
// Players on the market island right now (12/23), from Monumenta's public
// Dynmap. One shared poll of its player list every 30 seconds; opening the
// Locate popup "boosts" it to every 3 seconds for the next 30 (each boost
// restarts the 30). Only players inside the island's area are kept.
//
// Never stored: the latest list lives in memory and is replaced on each
// poll. No database, no logs. Faces (16 x 16) come through this server, so
// visitors' browsers never contact Monumenta's map site; they're cached in
// memory for a day.
//
// Follow mode (12/24) can ask for a read now (refreshLivePlayers), at most
// for anyone (each browser rests 15 seconds between presses); reads
// within 2 seconds of each other share one, so a crowd can't flood Dynmap.
//
// Tests point DYNMAP_URL at a fake Dynmap and shorten the timings
// (PLAYERS_POLL_MS, PLAYERS_BOOST_MS, PLAYERS_REFRESH_MS); in TEST_MODE
// nothing reaches the real one.

import { TEST_MODE } from './env.js';

const DYNMAP_URL = process.env.DYNMAP_URL ?? (TEST_MODE ? '' : 'https://map.playmonumenta.com');
const enabled = /^https?:\/\//.test(DYNMAP_URL);
export const playersEnabled = enabled;

const POLL_MS = Number(process.env.PLAYERS_POLL_MS) || 30_000;
const BOOST_POLL_MS = Number(process.env.PLAYERS_BOOST_MS) || 3_000;
const BOOST_FOR_MS = 30_000;
const REFRESH_MIN_MS = Number(process.env.PLAYERS_REFRESH_MS) || 2_000;
const TIMEOUT_MS = 8_000;
const FACE_TTL_MS = 24 * 60 * 60 * 1000;
const FACE_MAX_BYTES = 16 * 1024;
const USER_AGENT = 'Monumenta Market Directory (fan site; shows who is on the market island)';

// The island: the map image's area (client/src/lib/coordTransform.js).
const AREA = { x: -768, z: 944, width: 224, height: 256 };
const onIsland = (p) => p.world === 'Project_Epic-plots'
  && p.x >= AREA.x && p.x < AREA.x + AREA.width && p.z >= AREA.z && p.z < AREA.z + AREA.height;

// Minecraft names: 3 to 16 letters, digits and underscores (Dynmap may
// also list older or odd ones, so 1 to 16 here).
export const NAME = /^[A-Za-z0-9_]{1,16}$/;

let snapshot = { players: [], at: null };
const pollListeners = []; // called with each new list (lib/plotVisits.js)

// Runs `fn(players)` after every successful poll.
export const onPlayersPolled = (fn) => { pollListeners.push(fn); };
let boostUntil = 0;
let timer = null;

// The latest list: [{ name, x, z }] and when it was fetched (null: never).
// If Dynmap hasn't answered for a while, nobody is shown rather than
// positions from minutes ago.
const STALE_MS = Math.max(2 * 60_000, 4 * POLL_MS);
export const livePlayers = () => (snapshot.at && Date.now() - Date.parse(snapshot.at) > STALE_MS
  ? { players: [], at: snapshot.at } : snapshot);

async function poll() {
  const res = await fetch(`${DYNMAP_URL}/standalone/dynmap_Project_Epic-plots.json`, {
    headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  const players = (Array.isArray(body.players) ? body.players : [])
    .filter((p) => typeof p?.name === 'string' && NAME.test(p.name) && Number.isFinite(p.x) && Number.isFinite(p.z) && onIsland(p))
    .map((p) => ({ name: p.name, x: p.x, z: p.z }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  snapshot = { players, at: new Date().toISOString() };
  for (const fn of pollListeners) {
    try {
      fn(players);
    } catch (err) {
      console.error('Live players: a listener failed', err.message);
    }
  }
}

let failures = 0;
let polling = false; // a read is under way (timer is then null)
let reading = null; // that read's promise, for a refresh to wait on
let lastRead = 0; // when the last read started (ms)
async function loop() {
  timer = null;
  polling = true;
  lastRead = Date.now();
  try {
    reading = poll();
    await reading;
    failures = 0;
  } catch (err) {
    // One line per run of failures, not one every 30 seconds.
    if (failures++ === 0) console.warn(`Live players: Dynmap didn't answer (${err.message})`);
  }
  polling = false;
  reading = null;
  timer = setTimeout(loop, Date.now() < boostUntil ? BOOST_POLL_MS : POLL_MS);
}

// Starts polling (once, at server start).
export function startLivePlayers() {
  if (!enabled || timer || polling) return;
  loop();
}

// Faster polling for the next 30 seconds. A slow wait already scheduled is
// brought forward; a read under way just schedules its next one sooner
// (never a second chain of reads).
export function boostLivePlayers() {
  if (!enabled) return;
  const wasBoosted = Date.now() < boostUntil;
  boostUntil = Date.now() + BOOST_FOR_MS;
  if (!wasBoosted && timer && !polling) {
    clearTimeout(timer);
    timer = setTimeout(loop, 0);
  }
}

// A read now (follow mode's refresh button, 12/24), unless one started in
// the last 2 seconds: then the list from it is fresh enough. A read under
// way is waited for. Resolves once the list is as fresh as it'll get.
export async function refreshLivePlayers() {
  if (!enabled) return;
  if (reading) {
    await reading.catch(() => {});
    return;
  }
  if (Date.now() - lastRead < REFRESH_MIN_MS || !timer) return;
  clearTimeout(timer);
  await loop();
}

// --- Faces ---

const faces = new Map(); // lower-case name -> { body, at }

// A player's 16 x 16 face as PNG bytes, or null when Dynmap has none.
export async function faceOf(name) {
  const key = name.toLowerCase();
  const known = faces.get(key);
  // A face for a day; "none" for 10 minutes, in case Dynmap makes one soon.
  if (known && Date.now() - known.at < (known.body ? FACE_TTL_MS : 10 * 60_000)) return known.body;
  if (!enabled) return null;
  const res = await fetch(`${DYNMAP_URL}/tiles/faces/16x16/${encodeURIComponent(name)}.png`, {
    headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error',
  });
  let body = null;
  if (res.ok && (res.headers.get('content-type') ?? '').startsWith('image/png')) {
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length <= FACE_MAX_BYTES) body = bytes;
  }
  if (faces.size > 2000) faces.clear(); // a bound, in case of many names
  faces.set(key, { body, at: Date.now() });
  return body;
}
