// The Stonks page (12/29; 1/1 the notes folded away, the list a category
// at a time (All too on desktop), as tall as the chart beside it there, and a pick on a
// phone bringing the chart back into view). server/test/stonks.test.js
// has the numbers' own tests.

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile, writeDb } from './helpers.js';

const server = serverForFile();

// A few days of trades for two currencies and two materials.
test.beforeAll(() => {
  const db = writeDb(server);
  const now = Math.floor(Date.now() / 1000);
  const insert = db.prepare('INSERT INTO stonk_trades (item, ts, price, volume) VALUES (?, ?, ?, ?)');
  for (const [item, price] of [['P-dust', 20], ['P-gold', 30], ['Cmal', 15], ['Sigil', 12]]) {
    for (let i = 0; i < 12; i += 1) insert.run(item, now - (12 - i) * 6 * 3600, price + (i % 3), 10 + i);
  }
  db.close();
});

const items = (page) => page.getByRole('navigation', { name: 'Items' }).locator('.stonks__item');
const category = (page) => page.getByRole('group', { name: 'Category' });

test('the notes are folded away until opened', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/stonks');
  const note = page.locator('details', { hasText: 'Fair Stonk Price' });
  await expect(note.getByText('Fair Stonk Price uses the ratio')).toBeHidden();
  await note.getByText('Fair Stonk Price', { exact: true }).click();
  await expect(note.getByText('Fair Stonk Price uses the ratio')).toBeVisible();
  await expect(page.locator('details', { hasText: 'Notes on these graphs' }).getByText('Data may not be 100% accurate')).toBeHidden();
  await expectNoProblems(page);
});

test("desktop: All first and where it starts, every item under its category's name; a category a button away; search across them all; as tall as the chart", async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/stonks/P-gold');
  await expect(category(page).getByRole('button')).toHaveText(['All', 'Currencies', 'Materials']);
  await expect(category(page).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.stonks__group-name')).toHaveText(['Currencies', 'Materials']);
  await expect(items(page)).toHaveCount(4);
  await expect(items(page).filter({ hasText: 'Pulsating Gold' })).toHaveAttribute('aria-current', 'page');

  await category(page).getByRole('button', { name: 'Materials' }).click();
  await expect(category(page).getByRole('button', { name: 'Materials' })).toHaveAttribute('aria-pressed', 'true');
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).first()).not.toContainText('Pulsating');
  // Picking from a category stays in it.
  await items(page).first().click();
  await expect(category(page).getByRole('button', { name: 'Materials' })).toHaveAttribute('aria-pressed', 'true');

  // A search looks in every category; none pressed. Picking from it goes
  // back to All.
  await page.getByRole('searchbox', { name: 'Search items' }).fill('pulsating');
  await expect(page.locator('.stonks__group-name')).toHaveText(['Currencies']);
  await expect(category(page).getByRole('button', { pressed: true })).toHaveCount(0);
  await items(page).filter({ hasText: 'Pulsating Dust' }).click();
  await expect(page).toHaveURL(/\/stonks\/P-dust/);
  await page.getByRole('searchbox', { name: 'Search items' }).fill('');
  await expect(category(page).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');

  // The list's card ends where the chart's does.
  const chart = await page.locator('.stonks__chart').boundingBox();
  const list = await page.locator('.stonks__picker').boundingBox();
  expect(Math.abs((list.y + list.height) - (chart.y + chart.height))).toBeLessThan(1);
  expect(Math.abs(list.y - chart.y)).toBeLessThan(1);
  await expectNoProblems(page);
});

test('phones: picking an item under the chart brings the chart back into view', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/stonks/P-gold');
  // No All on phones: the shown item's category.
  await expect(category(page).getByRole('button')).toHaveText(['Currencies', 'Materials']);
  await expect(category(page).getByRole('button', { name: 'Currencies' })).toHaveAttribute('aria-pressed', 'true');
  await expect(items(page)).toHaveCount(2);
  await items(page).first().scrollIntoViewIfNeeded();
  expect(await page.locator('.stonks__chart').evaluate((el) => el.getBoundingClientRect().top), 'the chart scrolled off').toBeLessThan(0);
  await items(page).filter({ hasText: 'Pulsating Dust' }).click();
  await expect(page).toHaveURL(/\/stonks\/P-dust/);
  await expect.poll(() => page.locator('.stonks__chart').evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(0);
  await expect(page.locator('#stonks-item')).toHaveText('Pulsating Dust');
  await expectNoProblems(page);
});

test('candles by default, a gray line where nothing traded, and a colors button that steps through the schemes, in the link and remembered', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/stonks/P-gold');
  await expect(page.getByRole('button', { name: 'Candles' })).toHaveAttribute('aria-pressed', 'true');
  // Trades every 6 hours in 4h candles: some candles have none.
  await expect(page.locator('.stonk-plot__quiet').first()).toBeAttached();
  await expect(page.locator('.stonks__legend')).toContainText('No trades');

  const chart = page.locator('.stonks__chart');
  const up = () => chart.evaluate((el) => getComputedStyle(el).getPropertyValue('--stonk-up').trim());
  const gold = await up();
  await page.getByRole('button', { name: 'Colors: gold and copper' }).click();
  await expect(page.getByRole('button', { name: 'Colors: green and red' })).toBeVisible();
  await expect(page).toHaveURL(/colors=green/);
  expect(await up()).not.toBe(gold);
  // Remembered without the link's say too.
  await page.goto('/stonks/P-gold');
  await expect(page.getByRole('button', { name: 'Colors: green and red' })).toBeVisible();
  await page.getByRole('button', { name: 'Colors: green and red' }).click();
  await expect(page.getByRole('button', { name: 'Colors: gold and copper' })).toBeVisible();
  await expect(page).not.toHaveURL(/colors=/);
  // A link's colors win over the browser's.
  await page.goto('/stonks/P-gold?colors=green');
  await expect(page.getByRole('button', { name: 'Colors: green and red' })).toBeVisible();

  // The line has no up or down, so no "No trades" either.
  await page.getByRole('button', { name: 'Line' }).click();
  await expect(page).toHaveURL(/style=line/);
  await expect(page.locator('.stonks__legend')).not.toContainText('No trades');
  await expectNoProblems(page);
});
