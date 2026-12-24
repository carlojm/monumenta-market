// Players on the market island right now (12/23, server/lib/livePlayers.js).
// Read every 30 seconds while a map is on screen and the tab is visible;
// boostPlayers() (the Locate popup opening) reads every 3 seconds for the
// next 30, and asks the server to poll Dynmap faster too. refreshPlayers()
// (follow mode's button, 12/24) asks for a read now. Nothing here is saved:
// the list only lives in memory.
//
// A tiny store for useSyncExternalStore: polling starts with the first
// listener (a map appearing) and stops with the last, so no effect is needed.

import { useSyncExternalStore } from 'react';

const SLOW_MS = 30_000;
const FAST_MS = 3_000;
const BOOST_MS = 30_000;
const EMPTY = { players: [], at: null };

let snapshot = EMPTY;
let boostUntil = 0;
let timer = null;
const listeners = new Set();

const boosted = () => Date.now() < boostUntil;

async function load() {
  clearTimeout(timer);
  timer = null;
  if (!listeners.size) return;
  try {
    const res = await fetch(`/api/players${boosted() ? '?live=1' : ''}`);
    if (res.ok) {
      snapshot = await res.json();
      listeners.forEach((l) => l());
    }
  } catch {
    // offline for a moment: the next round tries again
  }
  if (listeners.size && !timer && document.visibilityState === 'visible') {
    timer = setTimeout(load, boosted() ? FAST_MS : SLOW_MS);
  }
}

// A hidden tab stops reading; coming back reads at once.
function onVisibility() {
  if (document.visibilityState === 'visible') load();
  else {
    clearTimeout(timer);
    timer = null;
  }
}

export function subscribePlayers(listener) {
  listeners.add(listener);
  if (listeners.size === 1) {
    document.addEventListener('visibilitychange', onVisibility);
    load();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimeout(timer);
      timer = null;
    }
  };
}

// Faster for the next 30 seconds (each call restarts the 30).
export function boostPlayers() {
  boostUntil = Date.now() + BOOST_MS;
  load();
}

// A read now (reads within 2 seconds of each other share one, server side).
export async function refreshPlayers() {
  try {
    const res = await fetch('/api/players?refresh=1');
    if (res.ok) {
      snapshot = await res.json();
      listeners.forEach((l) => l());
    }
  } catch {
    // offline for a moment: the regular reads carry on
  }
}

export const getPlayers = () => snapshot;

export const usePlayers = () => useSyncExternalStore(subscribePlayers, getPlayers, () => EMPTY);

export const faceUrl = (name) => `/api/players/face/${encodeURIComponent(name)}`;
