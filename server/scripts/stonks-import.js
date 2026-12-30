// server/scripts/stonks-import.js
//
// Loads a StonkCo price file into stonk_trades (12/29): the months of
// history they sent before the daily uploads. Safe to run again: trades
// already saved are skipped.
//
// The file is JSON, { item: [[unix seconds, price, volume], ...] }, with no
// player names. Writes to the database DB_PATH names (market.db if unset).
//
// Usage (from server/): node scripts/stonks-import.js <price file>

import fs from 'node:fs';
import { addTrades } from '../lib/stonks.js';

const [file] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node scripts/stonks-import.js <price file>');
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const rows = [];
for (const [item, trades] of Object.entries(data)) {
  for (const [ts, price, volume] of trades) rows.push([item, ts, price, volume]);
}
const added = addTrades(rows);
console.log(`${Object.keys(data).length} items, ${rows.length} trades: ${added} new, ${rows.length - added} already saved.`);
