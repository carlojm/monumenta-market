// The lander's StonkCo chart data (12/28): one item's last 30 full days of
// trades from StonkCo's price file, as daily candles, saved as a small JSON
// the page bundles. Run it again before launch to refresh the numbers:
//
//   node client/scripts/stonk-snapshot.mjs stonktest/stonkmex_price_chart.txt
//
// The file is { item: [[unix seconds, price, volume], ...] } in time order,
// with no player names. The output is [{ day, open, high, low, close }],
// day being the UTC date. Each day opens at the day before's close (the
// price moves with every trade, so there's no gap) and closes at its last
// trade (StonkCo's Python sometimes misses that after quiet days; see
// stonktest/stonk-notes.md). The newest day, still in progress, is left out.

import { readFileSync, writeFileSync } from 'node:fs';

const ITEM = 'P-gold';
const DAYS = 30;
const OUT = new URL('../src/assets/stonk-pgold.json', import.meta.url);
const DAY_S = 86400;

const [file] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node client/scripts/stonk-snapshot.mjs <price file>');
  process.exit(1);
}
const trades = JSON.parse(readFileSync(file, 'utf8'))[ITEM];
if (!trades?.length) {
  console.error(`No ${ITEM} trades in ${file}`);
  process.exit(1);
}

const lastDay = Math.floor(trades.at(-1)[0] / DAY_S); // in progress: skipped
const firstDay = lastDay - DAYS;
const round = (n) => Math.round(n * 100) / 100;

let close = null; // the running price
const candles = [];
for (let day = firstDay - 1, i = 0; day < lastDay; day++) {
  const prices = [];
  for (; i < trades.length && Math.floor(trades[i][0] / DAY_S) <= day; i++) {
    if (Math.floor(trades[i][0] / DAY_S) === day) prices.push(trades[i][1]);
    else close = trades[i][1]; // before the window: only the running price
  }
  const open = close ?? prices[0];
  if (prices.length) close = prices.at(-1);
  if (day < firstDay || open == null) continue; // the day before sets the first open
  candles.push({
    day: new Date(day * DAY_S * 1000).toISOString().slice(0, 10),
    open: round(open),
    high: round(Math.max(open, ...prices)),
    low: round(Math.min(open, ...prices)),
    close: round(close),
  });
}

writeFileSync(OUT, `${JSON.stringify(candles, null, 1)}\n`);
console.log(`${candles.length} ${ITEM} candles, ${candles[0].day} to ${candles.at(-1).day}`);
