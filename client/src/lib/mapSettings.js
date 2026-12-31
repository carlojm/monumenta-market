// The map's settings (12/29): the plot overlay, shop icons and players on
// or off, and what colors the squares. A tiny store for
// useSyncExternalStore, like players.js, so the map and its settings panel
// (under the map, or beside it in the Map layout) share one copy: a change
// in one shows in the other at once. Remembered per browser, so someone who
// prefers the plain map keeps it.
import { useSyncExternalStore } from 'react';
import { RANGES } from './traffic';

const KEYS = {
  squares: 'map_overlay',
  players: 'map_players', // the players' heads (12/23), on by default
  icons: 'map_icons', // shop icons and guild tags in the squares (12/23)
};
const COLORS_KEY = 'map_colors'; // 'visits' for the heatmap (12/23); status otherwise
const SCALE_KEY = 'map_heat_scale'; // the heatmap's scale (12/31): 'sqrt' or 'linear', or log otherwise
const SCALES = ['log', 'sqrt', 'linear'];
// The heatmap's range (12/31), the same one as Traffic's chart and list:
// '24h', '7d', '30d' (the default, 1/1), '90d' or 'all'.
const RANGE_KEY = 'map_heat_range';

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked: the defaults
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage blocked: the setting just won't be remembered
  }
}

let settings = {
  squares: read(KEYS.squares) !== 'off',
  players: read(KEYS.players) !== 'off',
  icons: read(KEYS.icons) !== 'off',
  colorBy: read(COLORS_KEY) === 'visits' ? 'visits' : 'status',
  heatScale: SCALES.includes(read(SCALE_KEY)) ? read(SCALE_KEY) : 'log',
  range: RANGES.includes(read(RANGE_KEY)) ? read(RANGE_KEY) : '30d',
};
const listeners = new Set();

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useMapSettings = () => useSyncExternalStore(subscribe, () => settings);

// `name`: squares, players or icons (on or off), colorBy, heatScale or range.
export function setMapSetting(name, value) {
  settings = { ...settings, [name]: value };
  if (name === 'colorBy') write(COLORS_KEY, value);
  else if (name === 'heatScale') write(SCALE_KEY, value);
  else if (name === 'range') write(RANGE_KEY, value);
  else write(KEYS[name], value ? 'on' : 'off');
  listeners.forEach((listener) => listener());
}
