// Follow mode (12/24): while it's on, walking into a plot opens that shop's
// page. It watches the live players list (lib/players.js) at its usual pace
// (every 30 seconds; the refresh button reads now, at most every 10), finds
// you by your linked Minecraft name, and opens the plot you're standing in
// when it's a different one from the last it opened (so closing a page
// doesn't bring it back while you stand there). Paths and the plaza leave
// the last page open.
//
// It ends when you're not in the list any more (you left the island, went
// offline, or Dynmap stopped answering), with its End button, or on reload:
// nothing is saved.
//
// A tiny store for useSyncExternalStore; starting and ending are handlers,
// so no effect is needed.

import { useSyncExternalStore } from 'react';
import { getPlayers, refreshPlayers, subscribePlayers } from './players';
import { plotAt } from './coordTransform';

const COOLDOWN_MS = 15_000; // the refresh button, between presses

let following = false;
let coolUntil = 0;
let state = { following: false, cooling: false };
let ctx = null; // { name (lower case), plots, navigate }
let opened = null; // the last plot id it opened
let unsubscribe = null;
const listeners = new Set();

const notify = () => {
  state = { following, cooling: Date.now() < coolUntil };
  listeners.forEach((l) => l());
};

// Yours in the latest list, or undefined.
export const findMe = (players, name) => {
  const mine = name?.toLowerCase();
  return mine ? players.find((p) => p.name.toLowerCase() === mine) : undefined;
};

// The plot you're standing in, by the latest list, or null (not on the
// island, or on a path).
export function plotHere(players, name, plots) {
  const me = findMe(players, name);
  return me ? plotAt(plots, me.x, me.z) : null;
}

// Opens a plot's page. From one shop to the next, the history entry is
// replaced (like the list's cards), so Back closes the page instead of
// retracing your walk.
function openPlotPage(navigate, plot) {
  const onPlot = window.location.pathname.startsWith('/plot/');
  navigate(`/plot/${plot.id}`, {
    replace: onPlot,
    state: { fromApp: onPlot ? !!window.history.state?.usr?.fromApp : true },
  });
}

// "Open Shop I'm In" (12/24): once, from the latest list; no following.
export function openShopHere({ name, plots, navigate }) {
  const plot = plotHere(getPlayers().players, name, plots);
  if (plot) openPlotPage(navigate, plot);
}

function check() {
  if (!ctx) return;
  const me = findMe(getPlayers().players, ctx.name);
  if (!me) {
    endFollow();
    return;
  }
  const plot = plotAt(ctx.plots, me.x, me.z);
  if (!plot || plot.id === opened) return;
  opened = plot.id;
  openPlotPage(ctx.navigate, plot);
}

// `name`: your linked Minecraft name; `plots`: every plot; `navigate`: the
// router's. Only while you're on the island (the button is greyed out
// otherwise).
export function startFollow({ name, plots, navigate }) {
  if (following || !findMe(getPlayers().players, name)) return;
  following = true;
  ctx = { name, plots, navigate };
  opened = null;
  unsubscribe = subscribePlayers(check);
  notify();
  check();
}

export function endFollow() {
  if (!following) return;
  following = false;
  ctx = null;
  unsubscribe?.();
  unsubscribe = null;
  notify();
}

// The refresh button: your position now, then not again for 15 seconds.
export async function refreshFollow() {
  if (Date.now() < coolUntil) return;
  coolUntil = Date.now() + COOLDOWN_MS;
  notify();
  setTimeout(notify, COOLDOWN_MS);
  await refreshPlayers();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const SERVER_STATE = { following: false, cooling: false };
// { following, cooling }: cooling while the refresh button waits.
export const useFollow = () => useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
