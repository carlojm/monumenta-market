// A card's report history (12/21): identical reports in a row are one line
// with their times; a different report between them keeps them apart;
// repeats at one time read "2mo ago ×3"; "ago" once at the end; a long run, its first four and oldest.

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile, writeDb } from './helpers.js';

const server = serverForFile();

test('repeats in a row are one line, with their times', async ({ browser }) => {
  const plot = (await server.as(null).get('/api/plots')).body.find((p) => p.shop && p.id.startsWith('lime-')).id;
  const db = writeDb(server);
  const shop = db.prepare('SELECT id FROM shops WHERE plot_id = ? AND closed_at IS NULL').pluck().get(plot);
  db.prepare('DELETE FROM reports WHERE shop_id = ?').run(shop);
  const add = db.prepare("INSERT INTO reports (plot_id, shop_id, activity, lock, created_at) VALUES (?, ?, ?, ?, datetime('now', ?))");
  const report = (activity, lock, when) => add.run(plot, shop, activity, lock, when);
  // Newest first: three unlocked, one locked, two unlocked, then 8 inactive.
  report('active', 'unlocked', '-1 day');
  report('active', 'unlocked', '-5 days');
  report('active', 'unlocked', '-12 days');
  report('active', 'locked', '-13 days');
  report('active', 'unlocked', '-70 days');
  report('active', 'unlocked', '-70 days');
  for (let i = 0; i < 8; i++) report('inactive', 'locked', `-${100 + i * 40} days`); // 3mo to about 1y
  db.close();

  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto(`/plot/${plot}`);
  const history = page.locator('.plot-detail__history');
  await expect(history.locator('summary')).toHaveText('History (14)');
  await history.locator('summary').click();
  const lines = history.locator('li');
  await expect(lines).toHaveCount(4);
  await expect(lines.nth(0)).toContainText('1d, 5d, 12d ago');
  await expect(lines.nth(1)).toContainText('13d ago');
  await expect(lines.nth(2)).toContainText('2mo ago ×2');
  await expect(lines.nth(3), 'a long run: its first four and its oldest').toHaveText(/ \d+mo, \d+mo, \d+mo, \d+mo … \d+(mo|y) ago$/);
  await page.locator('.plot-detail__status').screenshot({ path: 'test-results/report-history.png' });
  await expectNoProblems(page);
  await page.context().close();
});
