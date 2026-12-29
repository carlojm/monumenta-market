// The roll-in for a list's items (12/29, the market's cards and What's new),
// for a ref callback on the list. Only items new to the list roll in: when
// the list appears, its items; later (typing a search, Show all, more of
// the feed), only the items that weren't there before. Cards that stay
// stay put, so typing doesn't flash the same cards again.
//
// How: a MutationObserver sees items React adds. Its callback runs after
// React has put them in the page but before the browser draws, so they're
// hidden (roll-wait) before anyone sees them. Two frames later (right after
// a change the browser is often still busy, and an animation started then
// would be over before the first frame is drawn; the second
// requestAnimationFrame means frames are flowing), each one on screen fades
// up with a delay set by how far down the screen it is: a row of cards
// comes in together, and the wave down the screen takes ROLL_SPREAD.
// Items below the screen are just shown; there's nothing to see.
//
// React moves an item it keeps (a new sort, say) by taking it out and
// putting it back, which the observer also reports: `seen` tells those
// apart, so they don't roll in.
//
// A list brought back by the layout switch (App.jsx marks the page while it
// morphs, 12/29) is just shown: the switch's own fade is the motion. With
// reduced motion, nothing happens at all.
import './rollIn.css';

const ROLL_SPREAD = 300; // ms, from the top item on screen to the bottom one
const PER_PIXEL = 0.4; // ms of delay per pixel further down

export function rollIn(list) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const seen = new WeakSet();
  let waiting = [];
  let frame = 0;

  const start = () => {
    const items = waiting.filter((li) => li.isConnected);
    waiting = [];
    // Read every position first, then write, so the browser lays out once.
    const tops = items.map((li) => li.getBoundingClientRect());
    const onScreen = tops.map((r) => r.bottom > 0 && r.top < innerHeight);
    const first = Math.min(...tops.filter((_, i) => onScreen[i]).map((r) => r.top));
    items.forEach((li, i) => {
      li.classList.remove('roll-wait');
      if (!onScreen[i]) return;
      const delay = Math.min(ROLL_SPREAD, (tops[i].top - first) * PER_PIXEL);
      li.style.setProperty('--roll-delay', `${Math.round(delay)}ms`);
      li.classList.add('roll-in');
    });
  };

  const add = (items) => {
    // Moving an item restarts its animation: one moved mid-fade is just shown.
    items.forEach((li) => seen.has(li) && li.classList.remove('roll-in'));
    const fresh = items.filter((li) => li.nodeName === 'LI' && !seen.has(li));
    if (!fresh.length) return;
    fresh.forEach((li) => {
      seen.add(li);
      li.classList.add('roll-wait');
    });
    waiting.push(...fresh);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(start);
    });
  };

  // Done animating: back to a plain item, so nothing replays it later.
  const finish = (event) => {
    if (event.animationName !== 'roll-in-item') return;
    event.target.classList.remove('roll-in');
    event.target.style.removeProperty('--roll-delay');
  };
  list.addEventListener('animationend', finish);

  const first = [...list.children];
  if ('switching' in document.documentElement.dataset) first.forEach((li) => seen.add(li));
  else add(first);

  const observer = new MutationObserver((changes) => add(changes.flatMap((c) => [...c.addedNodes])));
  observer.observe(list, { childList: true });
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    list.removeEventListener('animationend', finish);
  };
}
