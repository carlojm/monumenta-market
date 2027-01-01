// A supporter's sparkles (1/1, lib/supporters.js on the server): small pixel
// stars in the sky fade's colors (index.css: bronze, copper, plum) that
// appear, float up in a random direction and fade.
//
// Two parts:
// - <Sparkles>: a few that never stop, around what it wraps (the shop's
//   icon, or its name when there's no icon).
// - <SparkleBurst>: a wrapper (the whole list card, the card's icon row)
//   where a handful more burst out each time the pointer comes on.
//
// How they move (the usual way to keep particles steady): each sparkle
// gets its whole path when it appears (place, drift, speed), and it's never
// changed mid-flight; when its float ends it's removed and a new one starts
// after a short rest. Each is one Web Animation of transform and opacity
// only, which the browser runs off the main thread and times by the clock,
// so a slow frame can't make one jump. At most MAX at once in a burst; none
// start while the sparkles are scrolled off screen. With reduced motion,
// three sit still and nothing bursts.
//
// The moving ones are added by ref callbacks (React renders their layers
// empty and never touches what's inside), so there are no effects.
import { useCallback, useRef } from 'react';
import './Sparkles.css';

const COLORS = ['oklch(0.82 0.11 75)', 'oklch(0.82 0.11 45)', 'oklch(0.82 0.11 355)']; // bronze, copper, plum
const PIXEL = 2;
const MAX = 24; // burst sparkles alive at once

// A star on a square grid of 2px pixels: the light center, colored rays
// ending in a dotted tip, and a checkered (dithered) glow between them.
function star(reach) {
  const c = reach + 1;
  const n = c * 2 + 1;
  let rects = '';
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    const dx = Math.abs(i - c), dy = Math.abs(j - c);
    let role = null;
    if (dx === 0 || dy === 0) {
      const d = dx + dy;
      role = d === 0 ? 'W' : d === 1 ? 'w' : d <= reach - 1 ? 'x' : d === reach + 1 ? 't' : null;
    } else if (dx === 1 && dy === 1) role = 'x';
    else if (Math.hypot(dx, dy) <= reach * 0.62 && (i + j) % 2 === 0) role = 'h';
    if (role) rects += `<rect class="sparkles__${role}" x="${i * PIXEL}" y="${j * PIXEL}" width="${PIXEL}" height="${PIXEL}"/>`;
  }
  const size = n * PIXEL;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">${rects}</svg>`;
}
const STARS = { big: star(6), small: star(4), tiny: star(3) };

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (lo, hi) => lo + Math.random() * (hi - lo);
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// One sparkle in `layer`: born with its whole path, removed when done.
function sparkle(layer, { shapes, spread, delay, onDone }) {
  const el = document.createElement('span');
  el.className = 'sparkles__spark';
  el.innerHTML = STARS[pick(shapes)]; // our own markup, no outside text
  el.style.left = `${between(0, 100)}%`;
  el.style.bottom = `${between(10, 80)}%`;
  el.style.color = pick(COLORS);
  layer.append(el);
  const dx = (Math.random() - 0.5) * 32 * spread;
  const rise = between(20, 20 + 22 * spread);
  const float = el.animate([
    { opacity: 0, transform: 'translate(0, 0) scale(0.3)' },
    { opacity: 1, transform: `translate(${dx * 0.15}px, ${-rise * 0.15}px) scale(1)`, offset: 0.15 },
    { opacity: 1, offset: 0.7 },
    { opacity: 0, transform: `translate(${dx}px, ${-rise}px) scale(0.45)` },
  ], { duration: between(1600, 2600), delay, easing: 'ease-out', fill: 'backwards' });
  float.onfinish = () => {
    el.remove();
    onDone?.();
  };
  float.oncancel = () => el.remove();
}

// A few that never stop: each one that finishes is followed, after a rest,
// by a new one somewhere else. No new ones while off screen.
function startAmbient(layer, small) {
  if (reducedMotion()) return undefined;
  let stopped = false;
  let onScreen = true;
  const waiting = [];
  const shapes = small ? ['tiny', 'small'] : ['small', 'small', 'big'];
  const lane = (delay) => {
    if (stopped) return;
    if (!onScreen) {
      waiting.push(lane);
      return;
    }
    sparkle(layer, { shapes, spread: 1, delay, onDone: () => lane(between(300, 1800)) });
  };
  for (let i = 0; i < (small ? 3 : 5); i += 1) lane(between(0, 2500));

  const watch = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen) waiting.splice(0).forEach((next) => next(between(0, 600)));
  });
  watch.observe(layer.parentElement);
  return () => {
    stopped = true;
    watch.disconnect();
    layer.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  };
}

export default function Sparkles({ small = false, start = false, as: Tag = 'span', className = '', children }) {
  // The same function between renders, so a re-render doesn't restart them.
  const ambient = useCallback((layer) => (layer ? startAmbient(layer, small) : undefined), [small]);
  return (
    <Tag className={`sparkle-host ${className}`}>
      {children}
      <span className={`sparkles${start ? ' sparkles--start' : ''}`} aria-hidden="true">
        <span className="sparkles__layer" ref={ambient} />
        {/* Reduced motion: these three, still (Sparkles.css). */}
        {['small', 'big', 'small'].map((shape, i) => (
          <span key={i} className={`sparkles__spark sparkles__spark--still sparkles__spark--still-${i}`}
            dangerouslySetInnerHTML={{ __html: STARS[shape] }} />
        ))}
      </span>
    </Tag>
  );
}

// A wrapper where more burst out, anywhere over it, each time the pointer
// comes on.
export function SparkleBurst({ small = false, as: Tag = 'div', className = '', children }) {
  const layer = useRef(null);
  function burst() {
    const el = layer.current;
    if (!el || reducedMotion() || el.childElementCount >= MAX) return;
    for (let i = 0; i < (small ? 3 : 4); i += 1) {
      sparkle(el, { shapes: small ? ['tiny', 'small'] : ['small', 'big'], spread: 1.3, delay: between(0, 400) });
    }
  }
  return (
    <Tag className={`sparkle-burst ${className}`} onPointerEnter={burst}>
      {children}
      <span className="sparkles sparkles--burst" aria-hidden="true" ref={layer} />
    </Tag>
  );
}
