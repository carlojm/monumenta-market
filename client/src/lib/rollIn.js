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
// apart, so they don't roll in; they slide (below).
//
// A list brought back by the layout switch (App.jsx marks the page while it
// morphs, 12/29) is just shown: the switch's own fade is the motion. With
// reduced motion, nothing happens at all.
import './rollIn.css';

const ROLL_SPREAD = 300; // ms, from the top item on screen to the bottom one
const PER_PIXEL = 0.4; // ms of delay per pixel further down
const SLIDE = 300; // ms, a card sliding to its new place
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'; // the same curve as the fade

export function rollIn(list) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const seen = new WeakSet();
  let waiting = [];
  let frame = 0;

  // Items that stay but change places (a new search or sort reorders them,
  // or new ones push them down) slide there from where they were, the FLIP
  // way: remember where each item was, see where it is after React's
  // change, start it back at the old place (a translate) and animate the
  // translate away. `places`: where each item was last laid out
  // (offsetLeft/Top, which leave out translates, so a slide doesn't count),
  // kept up to date by a ResizeObserver, which runs after the browser lays
  // the page out: a card growing (a match box) moves the ones after it. The
  // MutationObserver below runs before that, so `places` still has the old
  // layout when React's change arrives.
  // Only short moves slide: within the column, up to about a card's height.
  // A whole new order sends cards across the screen over each other, which
  // reads as chaos, so a card going further fades up in its new place, like
  // a new one.
  const places = new WeakMap();
  const moves = new WeakMap(); // item -> its slide, while it runs
  const remember = () => {
    for (const li of list.children) places.set(li, [li.offsetLeft, li.offsetTop]);
  };
  const resize = new ResizeObserver(remember);
  resize.observe(list);

  // Returns the items that moved too far to slide.
  const slide = () => {
    // The layout switch morphs the whole panel (App.jsx): no slides then.
    if ('switching' in document.documentElement.dataset) {
      remember();
      return [];
    }
    const kept = [...list.children].filter((li) => places.has(li));
    // Where each is drawn right now: one already sliding starts from there.
    const drawn = kept.map((li) => {
      const moving = moves.get(li);
      if (!moving) return [0, 0];
      const [x, y] = getComputedStyle(li).translate.split(' ').map(parseFloat);
      moving.cancel();
      moves.delete(li);
      return [x || 0, y || 0];
    });
    // All reads, then all writes, so the browser lays out once.
    const now = kept.map((li) => [li.offsetLeft, li.offsetTop]);
    const boxes = kept.map((li) => li.getBoundingClientRect());
    const far = [];
    kept.forEach((li, i) => {
      const [x, y] = places.get(li);
      const dx = x + drawn[i][0] - now[i][0];
      const dy = y + drawn[i][1] - now[i][1];
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      // Off screen at both ends: nothing to see.
      const box = boxes[i];
      const away = (top, bottom) => bottom <= 0 || top >= innerHeight;
      if (away(box.top, box.bottom) && away(box.top + dy, box.bottom + dy)) return;
      if (Math.abs(dx) >= 1 || Math.abs(dy) > box.height * 1.25) {
        far.push(li);
        return;
      }
      const move = li.animate({ translate: [`${dx}px ${dy}px`, '0 0'] }, { duration: SLIDE, easing: EASE });
      moves.set(li, move);
      move.onfinish = () => moves.delete(li);
    });
    remember();
    return far;
  };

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

  // `again`: items already here that roll in anew (moved too far to slide).
  const add = (items, again = []) => {
    // Moving an item restarts its animation: one moved mid-fade is just shown.
    items.forEach((li) => seen.has(li) && li.classList.remove('roll-in'));
    const fresh = items.filter((li) => li.nodeName === 'LI' && !seen.has(li));
    if (!fresh.length && !again.length) return;
    fresh.forEach((li) => {
      seen.add(li);
      resize.observe(li);
    });
    fresh.push(...again);
    fresh.forEach((li) => li.classList.add('roll-wait'));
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
  if ('switching' in document.documentElement.dataset) {
    first.forEach((li) => {
      seen.add(li);
      resize.observe(li);
    });
  } else add(first);

  const observer = new MutationObserver((changes) => {
    const far = slide();
    add(changes.flatMap((c) => [...c.addedNodes]), far);
  });
  observer.observe(list, { childList: true });
  return () => {
    observer.disconnect();
    resize.disconnect();
    cancelAnimationFrame(frame);
    list.removeEventListener('animationend', finish);
  };
}
