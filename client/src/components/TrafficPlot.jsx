import { useCallback, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import * as Plot from '@observablehq/plot';
import { shortDuration } from '../lib/visits';
import './StonkPlot.css';
import './TrafficPlot.css';

// Traffic's chart (12/31): one place's bars over a range, drawn like the
// Stonks page's (StonkPlot.jsx: the same look, cursor, hover card and
// sweep, and its CSS), so the two charts work the same way.
// Its height, with the dates under the bars: shorter on a narrow chart.
const height = (width) => (width < 440 ? 150 : 190);
const AXIS = 40; // the dates' share of that: two lines ("12 AM" over "Dec 31")
// Left 0: the chart lines up with the card's text. Right: the labels.
const MARGIN = { marginLeft: 0, marginRight: 56, marginTop: 8, marginBottom: AXIS };
const HOUR = 3600;
const DAY = 86400;

const date = (t) => new Date(t * 1000);
// A bar's time in the hover card: its hour, or its day.
const barTime = (t, interval) => date(t).toLocaleString('en-US', interval === 'hour'
  ? { month: 'short', day: 'numeric', hour: 'numeric' }
  : { month: 'short', day: 'numeric', year: 'numeric' });

const count = (n) => n.toLocaleString('en');
const withoutStyle = (svg) => {
  // Plot's own <style> is blocked by the site's security rules (see StonkPlot).
  svg.querySelectorAll('style').forEach((style) => style.remove());
  return svg;
};

// What screen readers hear for a bar: the card's own words, in one line.
const spoken = (d, interval) => `${barTime(d.t, interval)}. Time ${shortDuration(d.seconds)}, Visitors ${count(d.visits)}`
  + `${d.old ? '. Older daily count' : ''}`;

// The hover card: the bar's time, then its two numbers (label, number on
// the right), the one the chart shows first.
function TrafficTip({ hover, interval, metric }) {
  const { d, x, flip } = hover;
  const rows = [['Time', shortDuration(d.seconds), 'time'], ['Visitors', count(d.visits), 'visits']];
  if (metric === 'visits') rows.reverse();
  return (
    <m.div className={flip ? 'stonk-tip stonk-tip--flip' : 'stonk-tip'} style={{ '--x': `${x}px` }}
      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}>
      <p className="stonk-tip__time">{barTime(d.t, interval)}</p>
      <dl className="stonk-tip__group traffic-tip__group">
        {rows.map(([name, value]) => (
          <div className="stonk-tip__row" key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {d.old && <p className="traffic-tip__old">Older daily count</p>}
    </m.div>
  );
}

// What each chart box last drew: something new sweeps in, the same again
// doesn't (see StonkPlot's drawnIn).
const drawnIn = new WeakMap();

// `bars`: the server's [{ t, seconds, visits, old? }], each starting at
// `t` and ending where the next starts. `interval`: 'hour' or 'day'.
// `metric`: what the bars show, 'time' or 'visits'. `label`: what screen
// readers hear for the chart. Days from the older daily counts (before the
// visit history began) are drawn faded.
function TrafficPlot({ bars, interval, metric, label }) {
  const [active, setActive] = useState(null);
  const [scale, setScale] = useState(null);
  const at = active?.bars === bars ? active : null;
  const step = interval === 'hour' ? HOUR : DAY;
  const end = (i) => bars[i + 1]?.t ?? bars[i].t + step;
  const mid = (i) => date((bars[i].t + end(i)) / 2);

  // The bar under a pixel across, by binary search on their starts.
  const barAt = (px) => {
    const t = scale.x.invert(px).getTime() / 1000;
    let lo = 0;
    let hi = bars.length - 1;
    while (lo < hi) {
      const mi = (lo + hi + 1) >> 1;
      if (bars[mi].t <= t) lo = mi; else hi = mi - 1;
    }
    return lo;
  };
  const pointerAt = (e) => barAt(e.clientX - e.currentTarget.getBoundingClientRect().left);

  // Pointer, click and keys work as on the Stonks chart (StonkPlot).
  const onPointerMove = (e) => {
    if (!scale) return;
    const i = pointerAt(e);
    if (i === at?.i) return;
    if (!at?.sticky) setActive({ i, bars });
    else if (e.pointerType === 'touch') setActive({ ...at, i });
  };
  const onPointerLeave = () => {
    if (!at?.sticky) setActive(null);
  };
  const pointerType = useRef('mouse');
  const onPointerDown = (e) => {
    pointerType.current = e.pointerType;
  };
  const onClick = (e) => {
    if (!scale) return;
    if (at?.sticky && pointerType.current !== 'mouse') setActive(null);
    else setActive({ i: pointerAt(e), sticky: !at?.sticky, bars });
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape' && at) {
      setActive(null);
      return;
    }
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault();
    const i = at ? Math.min(bars.length - 1, Math.max(0, at.i + move)) : bars.length - 1;
    setActive({ i, sticky: true, bars });
  };

  // Drawn into the box when it appears, and again when its width changes
  // (a ref callback with a ResizeObserver, no effect needed).
  const draw = useCallback((box) => {
    if (!box) return undefined;
    const field = metric === 'time' ? 'seconds' : 'visits';
    const ends = bars.map((b, i) => bars[i + 1]?.t ?? b.t + step);
    const data = bars.map((b, i) => ({ ...b, end: ends[i] }));
    const render = () => {
      const width = box.clientWidth;
      // A pixel's gap between bars, unless they're too thin to spare it.
      const inset = (width - MARGIN.marginLeft - MARGIN.marginRight) / bars.length > 4 ? 1 : 0;
      const bar = (rows, className) => Plot.rectY(rows, {
        x1: (d) => date(d.t), x2: (d) => date(d.end), y: field, insetLeft: inset, insetRight: inset, fill: 'currentColor', className,
      });
      const chart = Plot.plot({
        width, height: height(width), ...MARGIN, className: 'stonk-plot',
        x: { domain: [date(bars[0].t), date(ends.at(-1))], label: null, ticks: Math.max(3, Math.floor(width / 90)), tickSize: 0, tickPadding: 8 },
        y: {
          axis: 'right', grid: true, nice: true, label: null, ticks: 5, tickSize: 0, tickPadding: 8,
          tickFormat: metric === 'time' ? shortDuration : count,
          // Whole visitors only, and some height on an empty chart.
          ...(metric === 'visits' && { domain: [0, Math.max(4, ...bars.map((b) => b.visits))] }),
        },
        marks: [
          bar(data.filter((d) => !d.old), 'traffic-plot__bar'),
          bar(data.filter((d) => d.old), 'traffic-plot__bar traffic-plot__bar--old'),
          Plot.ruleY([0], { stroke: 'currentColor', className: 'stonk-plot__zero' }),
        ],
      });
      // New bars sweep in from the left, as on the Stonks chart.
      const frame = document.createElement('div');
      frame.className = 'stonk-plot-frame';
      frame.append(withoutStyle(chart));
      const shown = box.querySelector(':scope > .stonk-plot-frame');
      const showing = `${metric}|${interval}|${bars.length}|${bars[0].t}|${bars.at(-1).t}`;
      const fresh = drawnIn.get(box) !== showing;
      drawnIn.set(box, showing);
      if (fresh && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const cover = document.createElement('div');
        cover.className = 'stonk-plot-cover';
        const inner = document.createElement('div');
        inner.className = 'stonk-plot-cover__inner';
        if (shown) inner.append(shown);
        cover.append(inner);
        cover.addEventListener('animationend', () => cover.remove(), { once: true });
        box.prepend(frame);
        box.append(cover);
      } else if (shown) {
        shown.replaceWith(frame);
      } else {
        box.prepend(frame);
      }
      setScale({ x: chart.scale('x'), width, height: height(width) });
    };
    let lastWidth = 0;
    const observer = new ResizeObserver(() => {
      // Not laid out yet (0 wide): wait for its real width.
      if (box.clientWidth === lastWidth || !box.clientWidth) return;
      lastWidth = box.clientWidth;
      render();
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [bars, interval, metric, step]);

  const d = at && scale ? bars[at.i] : null;
  const px = d ? scale.x.apply(mid(at.i)) : 0;
  const cursorClass = at?.sticky ? 'stonk-plot__cursor stonk-plot__cursor--locked' : 'stonk-plot__cursor';
  // A slider over the bars, for keyboards and screen readers, like the
  // Stonks chart's: the summary, then each bar's numbers as the arrow keys
  // reach it. With no cursor yet it sits on the newest bar.
  const now = d ? at.i : bars.length - 1;
  return (
    <div className="stonk-plot-wrap traffic-plot" style={scale ? { '--plot-h': `${scale.height}px` } : undefined} role="slider" tabIndex={0} aria-label={label}
      aria-valuemin={0} aria-valuemax={bars.length - 1} aria-valuenow={now} aria-valuetext={spoken(bars[now], interval)}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave} onClick={onClick} onKeyDown={onKeyDown}>
      <div className="stonk-plot-box" ref={draw} />
      {d && <div className={cursorClass} style={{ '--x': `${px}px` }} />}
      <AnimatePresence>
        {d && <TrafficTip key="tip" hover={{ d, x: px, flip: px > scale.width / 2 }} interval={interval} metric={metric} />}
      </AnimatePresence>
    </div>
  );
}

export default TrafficPlot;
