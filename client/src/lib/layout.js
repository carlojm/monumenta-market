// The market page's layout (12/29): just the list, both, or just the map.
// Remembered in this browser like the map's settings (MarketMap.jsx), so
// the next visit opens the way it was left.
export const LAYOUTS = ['list', 'both', 'map'];
const LAYOUT_KEY = 'market_layout';

export function readLayout() {
  try {
    const saved = localStorage.getItem(LAYOUT_KEY);
    return LAYOUTS.includes(saved) ? saved : 'both';
  } catch {
    return 'both';
  }
}

export function saveLayout(layout) {
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // storage blocked: the pick just won't be remembered
  }
}
