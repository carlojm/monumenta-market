import { useCallback, useId, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import * as Plot from '@observablehq/plot';
import { amountText, formatCount, formatPrice, hyperParts } from '../lib/stonks';
import { Unit } from './StonkAmount';
import { hourTicks, keepLabelsIn, lowerAmPm } from '../lib/chartTime';
import './StonkPlot.css';

const PRICE_HEIGHT = 260;
const VOLUME_HEIGHT = 96; // with the dates under it
const VOLUME_AXIS = 28; // the dates' share of that
// Left 0: the chart lines up with the card's text. Right: the price labels.
const MARGIN = { marginLeft: 0, marginRight: 56, marginTop: 8 };

const date = (t) => new Date(t * 1000);
// A candle's time in the tooltip: hours for candles shorter than a day.
const timeText = (t, seconds) => lowerAmPm(date(t).toLocaleString('en-US', seconds < 86400
  ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
  : { month: 'short', day: 'numeric', year: 'numeric' }));

// Plot puts a small <style> in each chart, and the site's security rules
// (style-src 'self') block inline styles, so it comes out before the chart
// goes on the page; StonkPlot.css has the same few rules.
const withoutStyle = (svg) => {
  svg.querySelectorAll('style').forEach((style) => style.remove());
  return svg;
};

// What screen readers hear for a candle: the card's own words, in one line.
const spoken = (d, seconds, candles, unit, volumeUnit, hyper) => {
  const u = (n, currency, format) => amountText(n, currency, format, hyper);
  const prices = candles
    ? `Open ${u(d.o, unit, formatPrice)}, High ${u(d.h, unit, formatPrice)}, Low ${u(d.l, unit, formatPrice)}, Close ${u(d.c, unit, formatPrice)}`
    : `Price ${u(d.c, unit, formatPrice)}`;
  return `${timeText(d.t, seconds)}. ${prices}. Bought ${u(d.buy, volumeUnit, formatCount)}, Sold ${u(d.sell, volumeUnit, formatCount)}, Trades ${formatCount(d.n)}`;
};

// The hover card: a candle's time, then its numbers in three columns
// (label, number lined up on the right, currency sprite), so figures
// can be compared at a glance. Bought and Sold get the colors their bars use.
// In hyper (the card's toggle, 12/30), the number column holds the hyper
// part and its sprite, and the unit column the compressed rest's sprite:
// "483 [hxp] 34 [cxp]", the numbers still sharing a right edge.
function StonkTip({ hover, seconds, candles, unit, volumeUnit, hyper }) {
  const { d, x, flip } = hover;
  const row = (name, n, currency, format, swatch) => {
    const parts = hyper && hyperParts(n, currency);
    let value = format(n);
    let shownUnit = currency;
    if (parts) {
      const whole = parts.whole.toLocaleString('en-US');
      value = parts.rest ? <>{whole}<Unit currency={parts.unit} /> {format(parts.rest)}</> : whole;
      if (!parts.rest) shownUnit = parts.unit;
    }
    return (
      <div className="stonk-tip__row" key={name}>
        <dt>{swatch && <span className={`stonk-tip__swatch stonk-tip__swatch--${swatch}`} />}{name}</dt>
        <dd>{value}</dd>
        <dd>{shownUnit && <Unit currency={shownUnit} />}</dd>
      </div>
    );
  };
  const prices = candles
    ? [['Open', d.o], ['High', d.h], ['Low', d.l], ['Close', d.c]]
    : [['Price', d.c]];
  return (
    <m.div className={flip ? 'stonk-tip stonk-tip--flip' : 'stonk-tip'} style={{ '--x': `${x}px` }}
      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}>
      <p className="stonk-tip__time">{timeText(d.t, seconds)}</p>
      <dl className="stonk-tip__group">{prices.map(([name, n]) => row(name, n, unit, formatPrice))}</dl>
      <dl className="stonk-tip__group">
        {row('Bought', d.buy, volumeUnit, formatCount, 'bought')}
        {row('Sold', d.sell, volumeUnit, formatCount, 'sold')}
        {row('Trades', d.n, null, formatCount)}
      </dl>
    </m.div>
  );
}

// What each chart box last drew (candle size, style, and the candles'
// count and first and last times): something new sweeps in, the same again
// doesn't (a redraw for a new width, React running the ref callback twice
// in development, or the same candles arriving as a new array). Kept by
// box, outside the callback, so a re-run still knows.
const drawnIn = new WeakMap();

// One item's chart (12/29), drawn with Observable Plot: the price (a line,
// or candles), and under it each candle's volume, bought above the line and
// sold below, on the same time axis. Hovering shows a candle's numbers, a
// click locks the cursor there, and the arrow keys step it a candle at a time.
// Colors come from the site's CSS (StonkPlot.css): marks are drawn in
// `currentColor` and each gets a class.
//   points: the server's candles { t, o, h, l, c, v, buy, sell, n }
//   seconds: the candle size
//   label, volumeLabel: what screen readers hear for each chart
//   unit, volumeUnit: the currencies (cxp, ccs, ar) for the hover card
//   hyper: the hover card's numbers in hyper (the card's toggle)
function StonkPlot({ points, seconds, candles, label, volumeLabel, unit, volumeUnit, hyper = false }) {
  // The candle the cursor is on: i, and whether a click or a key locked
  // it there (sticky).
  // It belongs to one set of points, so a new range starts with none.
  const [active, setActive] = useState(null);
  // The x scale (time to pixels) from the latest drawing, and its width.
  const [scale, setScale] = useState(null);
  const at = active?.points === points ? active : null;
  const volumeId = useId();

  const mid = (d) => date(d.t + seconds / 2);
  // The candle nearest a pixel across, by binary search on their middles.
  const nearest = (px) => {
    const t = scale.x.invert(px).getTime() / 1000 - seconds / 2;
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (points[m].t < t) lo = m + 1; else hi = m;
    }
    return lo > 0 && t - points[lo - 1].t < points[lo].t - t ? lo - 1 : lo;
  };
  const pointerAt = (e) => nearest(e.clientX - e.currentTarget.getBoundingClientRect().left);

  // Mouse or finger: the cursor follows until a click locks it; another
  // click lets it follow again. Keys: left and right step a candle (from
  // the newest if there's no cursor yet), Escape clears it.
  // A finger dragging sideways moves it even when locked (and keeps it locked).
  // Only a new candle re-renders: moving within one changes nothing.
  const onPointerMove = (e) => {
    if (!scale) return;
    const i = pointerAt(e);
    if (i === at?.i) return;
    if (!at?.sticky) setActive({ i, points });
    else if (e.pointerType === 'touch') setActive({ ...at, i });
  };
  const onPointerLeave = () => {
    if (!at?.sticky) setActive(null);
  };
  // A finger's tap that unlocks clears the cursor too: with no mouse left
  // hovering, nothing would move it again. (The click event doesn't say
  // what made it everywhere, so pointerdown, just before, notes that.)
  const pointerType = useRef('mouse');
  const onPointerDown = (e) => {
    pointerType.current = e.pointerType;
  };
  const onClick = (e) => {
    if (!scale) return;
    if (at?.sticky && pointerType.current !== 'mouse') setActive(null);
    else setActive({ i: pointerAt(e), sticky: !at?.sticky, points });
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape' && at) {
      setActive(null);
      return;
    }
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = at ? Math.min(points.length - 1, Math.max(0, at.i + step)) : points.length - 1;
    setActive({ i, sticky: true, points });
  };

  // Drawn into the box when it appears, and again when its width changes
  // (a ref callback with a ResizeObserver, no effect needed).
  const draw = useCallback((box) => {
    if (!box) return undefined;
    const middle = (d) => date(d.t + seconds / 2);
    const domain = [date(points[0].t), date(points.at(-1).t + seconds)];
    const tickFormat = hourTicks(...domain); // "7pm" on short ranges (lib/chartTime.js)
    const x = { domain, label: null, ...(tickFormat && { tickFormat }) };
    const render = () => {
      const width = box.clientWidth;
      // A pixel's gap between candles, unless they're too thin to spare it.
      const inset = (width - MARGIN.marginLeft - MARGIN.marginRight) / points.length > 4 ? 1 : 0;
      // Candles with no trades (the server's flat ones, at the last price)
      // aren't up or down: one gray line carries the price across the gap
      // instead (1/1, StonkCo's ask), so a quiet spell reads as quiet.
      const traded = points.filter((d) => d.n > 0);
      const up = traded.filter((d) => d.c >= d.o);
      const down = traded.filter((d) => d.c < d.o);
      const quiet = Plot.ruleY(points.filter((d) => d.n === 0), {
        x1: (d) => date(d.t), x2: (d) => date(d.t + seconds), y: 'c', stroke: 'currentColor', strokeWidth: 1.5, className: 'stonk-plot__quiet',
      });
      const body = (data, className) => Plot.rectY(data, {
        x1: (d) => date(d.t), x2: (d) => date(d.t + seconds), y1: 'o', y2: 'c',
        insetLeft: inset, insetRight: inset, fill: 'currentColor', stroke: 'currentColor', className,
      });
      const wick = (data, className) => Plot.ruleX(data, { x: middle, y1: 'l', y2: 'h', stroke: 'currentColor', className });

      const priceChart = Plot.plot({
        width, height: PRICE_HEIGHT, ...MARGIN, marginBottom: 12, className: 'stonk-plot',
        x: { ...x, axis: null },
        y: { axis: 'right', grid: true, nice: true, label: null, tickFormat: formatPrice, ticks: 5, tickSize: 0, tickPadding: 8 },
        marks: candles
          ? [quiet, wick(up, 'stonk-plot__up'), body(up, 'stonk-plot__up'), wick(down, 'stonk-plot__down'), body(down, 'stonk-plot__down')]
          : [Plot.lineY(points, { x: middle, y: 'c', stroke: 'currentColor', strokeWidth: 1.75, className: 'stonk-plot__line' })],
      });

      const volume = Plot.plot({
        width, height: VOLUME_HEIGHT, ...MARGIN, marginTop: 10, marginBottom: VOLUME_AXIS, className: 'stonk-plot',
        x: { ...x, ticks: Math.max(3, Math.floor(width / 90)), tickSize: 0, tickPadding: 8 },
        // No volume labels: the bars are for comparing, and the cursor's
        // card gives each candle's numbers.
        y: { axis: null },
        marks: [
          Plot.rectY(points, { x1: (d) => date(d.t), x2: (d) => date(d.t + seconds), y: 'buy', insetLeft: inset, insetRight: inset, fill: 'currentColor', className: 'stonk-plot__bought' }),
          Plot.rectY(points, { x1: (d) => date(d.t), x2: (d) => date(d.t + seconds), y: (d) => -d.sell, insetLeft: inset, insetRight: inset, fill: 'currentColor', className: 'stonk-plot__sold' }),
          Plot.ruleY([0], { stroke: 'currentColor', className: 'stonk-plot__zero' }),
        ],
      });
      // Both charts go in one frame. New data sweeps in from the left: the
      // old frame lies over the new one and is slid off to the right inside
      // a box moving the other way, so it stays put while its visible part
      // shrinks (two opposite transforms: the GPU moves them, nothing is
      // repainted each frame). It goes once the sweep ends. The first
      // drawing sweeps in over a blank; a redraw for a new width just swaps.
      const frame = document.createElement('div');
      frame.className = 'stonk-plot-frame';
      frame.append(withoutStyle(priceChart), withoutStyle(volume));
      const style = getComputedStyle(box);
      keepLabelsIn(volume, width, `${style.fontSize} ${style.fontFamily}`); // its dates inside the card
      const shown = box.querySelector(':scope > .stonk-plot-frame');
      const showing = `${seconds}|${candles}|${points.length}|${points[0].t}|${points.at(-1).t}`;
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
        shown.replaceWith(frame); // a sweep under way carries on
      } else {
        box.prepend(frame);
      }
      setScale({ x: priceChart.scale('x'), width });
    };
    let lastWidth = 0;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === lastWidth) return;
      lastWidth = box.clientWidth;
      render();
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [points, seconds, candles]);

  const d = at && scale ? points[at.i] : null;
  const px = d ? scale.x.apply(mid(d)) : 0;
  const cursorClass = at?.sticky ? 'stonk-plot__cursor stonk-plot__cursor--locked' : 'stonk-plot__cursor';
  // A slider over the candles, for keyboards and screen readers: they
  // hear the price summary, then the volume one, and each candle's
  // numbers as the arrow keys reach it (aria-valuetext). With no cursor
  // yet it sits on the newest candle, where the first key press lands.
  const now = d ? at.i : points.length - 1;
  return (
    <div className="stonk-plot-wrap" role="slider" tabIndex={0} aria-label={label} aria-describedby={volumeId}
      aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={now}
      aria-valuetext={spoken(points[now], seconds, candles, unit, volumeUnit, hyper)}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave} onClick={onClick} onKeyDown={onKeyDown}>
      <div className="stonk-plot-box" ref={draw} />
      {d && <div className={cursorClass} style={{ '--x': `${px}px` }} />}
      {/* One card that fades in and out; moving along, it just follows (keyed
          the same throughout, so it isn't replaced at each candle). */}
      <AnimatePresence>
        {d && <StonkTip key="tip" hover={{ d, x: px, flip: px > scale.width / 2 }} seconds={seconds} candles={candles} unit={unit} volumeUnit={volumeUnit} hyper={hyper} />}
      </AnimatePresence>
      <p id={volumeId} className="visually-hidden">{volumeLabel}</p>
    </div>
  );
}

export default StonkPlot;
