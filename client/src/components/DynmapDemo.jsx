import { useCallback, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { cancelFrame, frame, m, useReducedMotion } from 'motion/react';
import { plotCenter } from '../lib/coordTransform';
import { GAP, squareOf, viewOf } from '../lib/island';
import { cardNames, isReportedActive } from '../lib/plots';
import { plotsResource, useResource } from '../lib/resource';
import './SearchDemo.css'; // the example chips' look (search-demo__try)
import './DynmapDemo.css';

const SLICE = 0.5; // the slice's height, as a share of the island's width
const DWELL = 1.4; // seconds a player stands in each shop on their loop
// The three players' loops: how many shops each visits, which one it
// starts from (a share of the way round), and its speed in blocks a second.
const WALKERS = [
  { stops: 6, from: 0, speed: 11 }, // you
  { stops: 4, from: 0.3, speed: 8 },
  { stops: 3, from: 0.65, speed: 9 },
];

// A loop through `stops` shops picked evenly round the slice's middle,
// as legs: walk to the next shop, then stand in it a moment.
function loopOf(centers, mid, { stops, from }) {
  const round = [...centers].sort((a, b) => Math.atan2(a.z - mid.z, a.x - mid.x) - Math.atan2(b.z - mid.z, b.x - mid.x));
  const start = Math.floor(from * round.length);
  const points = Array.from({ length: stops }, (_, i) => round[(start + Math.floor((i * round.length) / stops)) % round.length]);
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    return { a, b, walk: Math.hypot(b.x - a.x, b.z - a.z) };
  });
}

// Where a player is `t` seconds into their loop.
function placeOn(legs, speed, t) {
  const total = legs.reduce((n, l) => n + DWELL + l.walk / speed, 0);
  let left = t % total;
  for (const l of legs) {
    if (left < DWELL) return l.a;
    left -= DWELL;
    const walk = l.walk / speed;
    if (left < walk) {
      const k = left / walk;
      return { x: l.a.x + (l.b.x - l.a.x) * k, z: l.a.z + (l.b.z - l.a.z) * k };
    }
    left -= walk;
  }
  return legs[0].a;
}

// The Dynmap demo on the lander (12/28): a landscape slice of the island
// (the map section's drawing), with three made-up players walking set
// loops between shops. "locate (plot)" rings that shop and runs a line from
// you to it that follows you as you walk, like the map on a shop's page;
// each press moves the ring on to the shop the button names next. "follow"
// shows the shop you're standing in, changing as you walk in and out, like
// Follow mode opening pages. The players move only while the demo is on
// screen, stop with the pause button, and stand still with reduced motion.
// Dots, not faces: no real player shown somewhere they aren't.
function DynmapDemo() {
  const plots = useResource(plotsResource).data;
  const reduced = useReducedMotion();
  const [located, setLocated] = useState(null); // which target the ring is on (null: none yet)
  const [follow, setFollow] = useState(false);
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(false);
  const [here, setHere] = useState(null); // the plot you're in, for follow

  // The island, the slice, the shops in it, the loops and the target.
  const squares = plots.map((p) => ({ ...squareOf(p), plot: p }));
  const [left, top, width, height] = viewOf(squares).split(' ').map(Number);
  const sliceTop = top + (height - width * SLICE) / 2;
  const slice = { left, top: sliceTop, width, height: width * SLICE };
  const inSlice = squares.filter((q) => q.z >= slice.top && q.z + q.size <= slice.top + slice.height);
  const mid = { x: slice.left + slice.width / 2, z: slice.top + slice.height / 2 };
  const centers = inSlice.map((q) => plotCenter(q.plot.x, q.plot.z, q.plot.is_guild));
  const ready = centers.length >= 6;
  const loops = ready ? WALKERS.map((w) => loopOf(centers, mid, w)) : [];
  // The shops to locate, in turn: the Active personal ones whose ring fits
  // in the slice, farthest from the middle first (so the line crosses it).
  const ring = 14; // blocks, like the real map's ring round a personal plot
  const fits = (c) => c.x - ring >= slice.left && c.x + ring <= slice.left + slice.width
    && c.z - ring >= slice.top && c.z + ring <= slice.top + slice.height;
  const targets = ready ? inSlice
    .filter((q) => !q.plot.is_guild && q.plot.shop && isReportedActive(q.plot))
    .map((q) => ({ plot: q.plot, c: plotCenter(q.plot.x, q.plot.z, false) }))
    .filter((t) => fits(t.c))
    .sort((a, b) => Math.hypot(b.c.x - mid.x, b.c.z - mid.z) - Math.hypot(a.c.x - mid.x, a.c.z - mid.z)) : [];
  const next = located === null ? 0 : (located + 1) % targets.length; // what the button offers

  // Locate: each press puts the ring on the shop the button names (the
  // first time it grows in there; after that it glides, DynmapDemo.css).
  const locateNext = () => setLocated(next);
  const target = located === null ? null : targets[located];

  // Where everyone starts: what's drawn first, and all there is with
  // reduced motion (nobody walks).
  const start = loops.map((legs, i) => placeOn(legs, WALKERS[i].speed, 0));
  // The line from someone at `you` to the ring's edge; null inside the ring.
  const lineTo = (you) => {
    if (!target) return null;
    const dx = target.c.x - you.x;
    const dz = target.c.z - you.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d <= ring) return null;
    const k = (d - ring) / d;
    return { x1: you.x, y1: you.z, x2: you.x + dx * k, y2: you.z + dz * k };
  };

  // The walking loop: a ref callback on the map starts it (motion's frame
  // scheduler, a plain once-a-frame timer) and its cleanup stops it. Each
  // frame it writes the dots' and the line's places straight onto the
  // page: React draws them once where they start and leaves them be (their
  // props don't change), so nothing waits on React or on motion's features
  // loading. It starts again when something it reads changes. Time walked
  // is kept on the node, so a pause or a scroll away picks up where it
  // left off.
  const moving = inView && !paused && !reduced;
  const loopKey = `${ready}-${moving}-${follow}-${located}-${slice.top}`;
  const walk = useCallback((node) => {
    if (!node || !ready) return undefined;
    node.walked ??= 0;
    // Each dot by its walker number (you're drawn last, on top, but you're 0).
    const dots = [...node.querySelectorAll('[data-walker]')].sort((a, b) => a.dataset.walker - b.dataset.walker);
    const place = () => {
      const at = loops.map((legs, i) => placeOn(legs, WALKERS[i].speed, node.walked));
      at.forEach((p, i) => {
        dots[i]?.setAttribute('cx', p.x);
        dots[i]?.setAttribute('cy', p.z);
      });
      const route = node.querySelector('.dynmap-demo__route');
      const l = lineTo(at[0]);
      if (route) {
        route.style.visibility = l ? '' : 'hidden';
        if (l) Object.entries(l).forEach(([k, v]) => route.setAttribute(k, v));
      }
      if (follow) {
        const { x, z } = at[0];
        const inside = squares.find((q) => x >= q.x && x < q.x + q.size && z >= q.z && z < q.z + q.size);
        setHere(inside?.plot ?? null);
      }
    };
    if (!moving) {
      frame.update(place);
      return () => cancelFrame(place);
    }
    const tick = ({ delta }) => {
      node.walked += delta / 1000;
      place();
    };
    frame.update(tick, true);
    return () => cancelFrame(tick);
  }, [loopKey]); // eslint-disable-line react-hooks/exhaustive-deps -- loopKey names everything it reads that changes

  if (!ready || !targets.length) return null;
  const firstLine = lineTo(start[0]);
  const sliceView = `${slice.left} ${slice.top} ${slice.width} ${slice.height}`;
  const hereName = here && cardNames(here.shop).title;

  return (
    <m.div className="dynmap-demo" onViewportEnter={() => setInView(true)} onViewportLeave={() => setInView(false)}>
      {/* One row: the examples, then pause at the far end. */}
      <div className="search-demo__try dynmap-demo__controls">
        <span className="search-demo__arrow" aria-hidden="true">&gt;</span>
        <ul aria-label="Dynmap examples">
          {/* Locate names the shop it will ring next; each press moves the
              ring there. Follow turns on and off. */}
          <li>
            <m.button type="button" whileTap={{ scale: 0.95 }} onClick={locateNext}>
              {target && <span className="search-demo__pick" aria-hidden="true" />}
              locate {targets[next].plot.id}
            </m.button>
          </li>
          <li>
            <m.button type="button" aria-pressed={follow} whileTap={{ scale: 0.95 }} onClick={() => setFollow(!follow)}>
              {follow && <span className="search-demo__pick" aria-hidden="true" />}
              follow
            </m.button>
          </li>
        </ul>
        {!reduced && (
          <button type="button" className="dynmap-demo__pause" onClick={() => setPaused(!paused)}
            aria-label={paused ? 'Play players' : 'Pause players'} title={paused ? 'Play players' : 'Pause players'}>
            {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
          </button>
        )}
      </div>
      <svg ref={walk} className="dynmap-demo__map" viewBox={sliceView} role="img"
        aria-label={target ? `Part of the market island map: a line from you to ${target.plot.id}` : 'Part of the market island map, with three players walking'}>
        {/* Only the squares wholly in the slice, so none is cut at its edge. */}
        {inSlice.map((q) => (
          <rect key={q.plot.id} x={q.x + GAP / 2} y={q.z + GAP / 2} width={q.size - GAP} height={q.size - GAP}
            className={[
              'dynmap-demo__square',
              isReportedActive(q.plot) && 'dynmap-demo__square--active',
              follow && here?.id === q.plot.id && 'dynmap-demo__square--here',
            ].filter(Boolean).join(' ')} />
        ))}
        {/* The ring: plain cx/cy, so it's always where it should be; the
            group around it grows it in once (motion). */}
        {target && (
          <m.g className="dynmap-demo__ring-grow" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: reduced ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }}>
            <circle cx={target.c.x} cy={target.c.z} r={ring} className="dynmap-demo__ring" />
          </m.g>
        )}
        {target && (
          <line className="dynmap-demo__route" {...(firstLine ?? { x1: 0, y1: 0, x2: 0, y2: 0 })}
            style={firstLine ? undefined : { visibility: 'hidden' }} />
        )}
        <circle data-walker="1" cx={start[1].x} cy={start[1].z} r={1.75} className="dynmap-demo__player" />
        <circle data-walker="2" cx={start[2].x} cy={start[2].z} r={1.75} className="dynmap-demo__player" />
        <circle data-walker="0" cx={start[0].x} cy={start[0].z} r={2.75} className="dynmap-demo__you" />
      </svg>
      {/* Read out when you walk into another shop, while following. */}
      <p className="dynmap-demo__status" aria-live="polite">
        {follow && (here ? <>{hereName} <span className="dynmap-demo__plot">{here.id}</span></>
          : <span className="dynmap-demo__muted">Not in a shop</span>)}
      </p>
    </m.div>
  );
}

export default DynmapDemo;
