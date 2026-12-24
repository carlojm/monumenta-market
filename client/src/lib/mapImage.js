// Which picture of the island the maps show (12/23): the Xaero export
// bundled with the site, or the daily Dynmap image (server/lib/dynmapMap.js),
// picked with the map's Xaero | Dynmap switch. The pick is remembered in this
// browser and shared by every map on the page (the big map, the mini-map and
// its popup). Both pictures cover the same blocks, so squares, icons and the
// mini-map's crop sit the same on either.

import { useSyncExternalStore } from 'react';
import xaeroImage from '../assets/market_map.png';
import { createResource, useResource } from './resource';

const KEY = 'map_source';

// When the bundled Xaero export was made (its commit, 9/15), for the map
// options' "Xaero image, updated 3mo ago". Change it with the image.
export const XAERO_DATE = '2026-09-15T22:21:31Z';
const listeners = new Set();

function read() {
  try {
    return localStorage.getItem(KEY) === 'dynmap' ? 'dynmap' : 'xaero';
  } catch {
    return 'xaero';
  }
}

let source = read();

export function setMapSource(next) {
  source = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // storage blocked: the pick just won't be remembered
  }
  listeners.forEach((l) => l());
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// { image: {url, created_at, checked_at} | null }: null until the first daily run.
const dynmapResource = createResource(() => fetch('/api/map-image')
  .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Could not load the map image.')))));

// The picture to draw, which one it is, and the Dynmap image's details
// (null when there isn't one yet: then it's always Xaero).
export function useMapImage() {
  const picked = useSyncExternalStore(subscribe, () => source);
  const dynmap = useResource(dynmapResource).data?.image ?? null;
  const showing = picked === 'dynmap' && dynmap ? 'dynmap' : 'xaero';
  return { src: showing === 'dynmap' ? dynmap.url : xaeroImage, showing, dynmap };
}
