import { m } from 'motion/react';
import candles from '../assets/stonk-pgold.json';
import './StonkChart.css';

// The chart's drawing space (the SVG scales to the card's width).
const W = 360;
const H = 160;
const PAD = { top: 8, right: 28, bottom: 8, left: 4 }; // right: the price labels
const STEP = (W - PAD.left - PAD.right) / candles.length;
const BODY = STEP * 0.6;

const low = Math.min(...candles.map((c) => c.low));
const high = Math.max(...candles.map((c) => c.high));
const y = (price) => PAD.top + ((high - price) / (high - low)) * (H - PAD.top - PAD.bottom);
const x = (i) => PAD.left + STEP * (i + 0.5); // a candle's middle

// Three faint price lines, at whole numbers spread over the range.
const GRID = [0.15, 0.5, 0.85].map((t) => Math.round(low + (high - low) * t));

const first = candles[0].open;
const last = candles.at(-1).close;
const change = ((last - first) / first) * 100;
const changeText = `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`;
const fmt = (n) => n.toFixed(2);

// Each candle grows from its middle, left to right.
const CANDLE = {
  hidden: { opacity: 0, scaleY: 0 },
  shown: (i) => ({ opacity: 1, scaleY: 1, transition: { duration: 0.35, delay: i * 0.03, ease: [0.22, 1, 0.36, 1] } }),
};

// The lander's StonkCo preview (12/28): Pulsating Gold's last 30 days of
// trades at StonkCo, as daily candles, from a snapshot made by
// client/scripts/stonk-snapshot.mjs. A day the price fell is drawn hollow,
// so up and down don't rest on color alone.
function StonkChart() {
  const label = `Pulsating Gold, daily prices over 30 days: from ${fmt(first)} to ${fmt(last)}, `
    + `between ${fmt(low)} and ${fmt(high)}`;
  return (
    <div className="stonk-chart">
      <div className="stonk-chart__head">
        <img src="/art/pulsating-gold.webp" alt="" width={32} height={32} />
        <p className="stonk-chart__name">
          Pulsating Gold <span className="stonk-chart__muted">30 days</span>
        </p>
        <p className="stonk-chart__price">
          {fmt(last)} <span className="stonk-chart__muted">{changeText}</span>
        </p>
      </div>
      <m.svg className="stonk-chart__svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}
        initial="hidden" whileInView="shown" viewport={{ once: true, amount: 0.5 }}>
        {GRID.map((p) => (
          <g key={p} className="stonk-chart__grid">
            <line x1={PAD.left} x2={W - PAD.right} y1={y(p)} y2={y(p)} />
            <text x={W - PAD.right + 6} y={y(p)} dy="0.35em">{p}</text>
          </g>
        ))}
        {candles.map((c, i) => {
          const down = c.close < c.open;
          const top = y(Math.max(c.open, c.close));
          return (
            <m.g key={c.day} className={down ? 'stonk-chart__down' : 'stonk-chart__up'} variants={CANDLE} custom={i}>
              <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} />
              {/* At least 1 tall, so a flat day still shows a tick. */}
              <rect x={x(i) - BODY / 2} y={top} width={BODY} height={Math.max(y(Math.min(c.open, c.close)) - top, 1)} />
            </m.g>
          );
        })}
      </m.svg>
    </div>
  );
}

export default StonkChart;
