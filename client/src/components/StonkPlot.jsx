import { useCallback, useRef, useState } from 'react';
import * as Plot from '@observablehq/plot';
import { formatCount, formatPrice } from '../lib/stonks';
import { Unit } from './StonkAmount';
import './StonkPlot.css';

const PRICE_HEIGHT = 260;
const VOLUME_HEIGHT = 96; // with the dates under it
// Left 0: the chart lines up with the card's text. Right: the price labels.
const MARGIN = { marginLeft: 0, marginRight: 48, marginTop: 8 };

const date = (t) => new Date(t * 1000);
// A candle's time in the tooltip: hours for candles shorter than a day.
const timeText = (t, seconds) => date(t).toLocaleString('en-US', seconds < 86400
  ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
  : { month: 'short', day: 'numeric', year: 'numeric' });

// Plot puts a small <style> in each chart, and the site's security rules
// (style-src 'self') block inline styles, so it comes out before the chart
// goes on the page; StonkPlot.css has the same few rules.
const withoutStyle = (svg) => {
  svg.querySelectorAll('style').forEach((style) => style.remove());
  return svg;
};

// The hover card: a candle's time, then its numbers in three columns
// (label, number lined up on the right, currency sprite), so figures
// can be compared at a glance. Bought and Sold get the colors their bars use.
function StonkTip({ hover, seconds, candles, unit, volumeUnit }) {
  const { d, x, flip } = hover;
  const row = (name, value, currency, swatch) => (
    <div className="stonk-tip__row" key={name}>
      <dt>{swatch && <span className={`stonk-tip__swatch stonk-tip__swatch--${swatch}`} />}{name}</dt>
      <dd>{value}</dd>
      <dd>{currency && <Unit currency={currency} />}</dd>
    </div>
  );
  const prices = candles
    ? [['Open', d.o], ['High', d.h], ['Low', d.l], ['Close', d.c]]
    : [['Price', d.c]];
  return (
    <div className={flip ? 'stonk-tip stonk-tip--flip' : 'stonk-tip'} style={{ '--x': `${x}px` }}>
      <p className="stonk-tip__time">{timeText(d.t, seconds)}</p>
      <dl className="stonk-tip__group">{prices.map(([name, n]) => row(name, formatPrice(n), unit))}</dl>
      <dl className="stonk-tip__group">
        {row('Bought', formatCount(d.buy), volumeUnit, 'bought')}
        {row('Sold', formatCount(d.sell), volumeUnit, 'sold')}
        {row('Trades', formatCount(d.n))}
      </dl>
    </div>
  );
}

// One item's chart (12/29), drawn with Observable Plot: the price (a line,
// or candles), and under it each candle's volume, bought above the line and
// sold below, on the same time axis. Hovering shows a candle's numbers.
// Colors come from the site's CSS (StonkPlot.css): marks are drawn in
// `currentColor` and each gets a class.
//   points: the server's candles { t, o, h, l, c, v, buy, sell, n }
//   seconds: the candle size
//   label, volumeLabel: what screen readers hear for each chart
//   unit, volumeUnit: the currencies (cxp, ccs, ar) for the hover card
function StonkPlot({ points, seconds, candles, label, volumeLabel, unit, volumeUnit }) {
  // The candle under the pointer, and which chart it's over: moving from
  // one chart to the other, the old one's "nothing here" can arrive after
  // the new one's candle, and shouldn't hide it.
  const [hover, setHover] = useState(null);
  const hoverFrom = useRef(null);

  // Drawn into the box when it appears, and again when its width changes
  // (a ref callback with a ResizeObserver, no effect needed).
  const draw = useCallback((box) => {
    if (!box) return undefined;
    const mid = (d) => date(d.t + seconds / 2);
    const x = { domain: [date(points[0].t), date(points.at(-1).t + seconds)], label: null };
    const render = () => {
      const width = box.clientWidth;
      // A pixel's gap between candles, unless they're too thin to spare it.
      const inset = (width - MARGIN.marginLeft - MARGIN.marginRight) / points.length > 4 ? 1 : 0;
      const up = points.filter((d) => d.c >= d.o);
      const down = points.filter((d) => d.c < d.o);
      // The dashed line under the pointer, in both charts.
      const cursor = () => Plot.ruleX(points, Plot.pointerX({ x: mid, stroke: 'currentColor', className: 'stonk-plot__cursor' }));
      const body = (data, className) => Plot.rectY(data, {
        x1: (d) => date(d.t), x2: (d) => date(d.t + seconds), y1: 'o', y2: 'c',
        insetLeft: inset, insetRight: inset, fill: 'currentColor', stroke: 'currentColor', className,
      });
      const wick = (data, className) => Plot.ruleX(data, { x: mid, y1: 'l', y2: 'h', stroke: 'currentColor', className });

      const priceChart = Plot.plot({
        width, height: PRICE_HEIGHT, ...MARGIN, marginBottom: 12, className: 'stonk-plot',
        ariaLabel: label,
        x: { ...x, axis: null },
        y: { axis: 'right', grid: true, nice: true, label: null, tickFormat: formatPrice, ticks: 5, tickSize: 0, tickPadding: 8 },
        marks: [
          ...(candles
            ? [wick(up, 'stonk-plot__up'), body(up, 'stonk-plot__up'), wick(down, 'stonk-plot__down'), body(down, 'stonk-plot__down')]
            : [Plot.lineY(points, { x: mid, y: 'c', stroke: 'currentColor', strokeWidth: 1.75, className: 'stonk-plot__line' })]),
          cursor(),
        ],
      });

      const volume = Plot.plot({
        width, height: VOLUME_HEIGHT, ...MARGIN, marginTop: 10, className: 'stonk-plot',
        ariaLabel: volumeLabel,
        x: { ...x, ticks: Math.max(2, Math.floor(width / 110)), tickSize: 0, tickPadding: 8 },
        // No volume labels: the bars are for comparing, and hovering the
        // price chart gives each candle's numbers.
        y: { axis: null },
        marks: [
          Plot.rectY(points, { x1: (d) => date(d.t), x2: (d) => date(d.t + seconds), y: 'buy', insetLeft: inset, insetRight: inset, fill: 'currentColor', className: 'stonk-plot__bought' }),
          Plot.rectY(points, { x1: (d) => date(d.t), x2: (d) => date(d.t + seconds), y: (d) => -d.sell, insetLeft: inset, insetRight: inset, fill: 'currentColor', className: 'stonk-plot__sold' }),
          Plot.ruleY([0], { stroke: 'currentColor', className: 'stonk-plot__zero' }),
          cursor(),
        ],
      });
      // Plot tells a chart which candle the pointer is nearest with an
      // "input" event (chart.value); the card goes beside that candle,
      // flipped to its left past the middle.
      const follow = (chart) => chart.addEventListener('input', () => {
        const d = chart.value;
        if (d) {
          hoverFrom.current = chart;
          const at = chart.scale('x').apply(mid(d));
          setHover({ d, x: at, flip: at > width / 2 });
        } else if (hoverFrom.current === chart) {
          setHover(null);
        }
      });
      follow(priceChart);
      follow(volume);
      box.replaceChildren(withoutStyle(priceChart), withoutStyle(volume));
    };
    let lastWidth = 0;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === lastWidth) return;
      lastWidth = box.clientWidth;
      render();
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [points, seconds, candles, label, volumeLabel]);

  return (
    <div className="stonk-plot-wrap">
      <div className="stonk-plot-box" ref={draw} />
      {hover && <StonkTip hover={hover} seconds={seconds} candles={candles} unit={unit} volumeUnit={volumeUnit} />}
    </div>
  );
}

export default StonkPlot;
