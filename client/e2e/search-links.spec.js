// Search links (1/1, lib/searchLink.js): /market?q=...&tag=...&match=...&layout=...
// opens the market with that search, so a shared link (or one another site
// makes) shows the same results.

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile, writeDb } from './helpers.js';

const server = serverForFile();

// A tag with an apostrophe and an ampersand, on corridors-1's shop.
const TAG = "Mom's Pots & Pans";
test.beforeAll(() => {
  const db = writeDb(server);
  const tag = db.prepare("INSERT INTO tags (kind, name) VALUES ('category', ?)").run(TAG).lastInsertRowid;
  const shop = db.prepare("SELECT id FROM shops WHERE plot_id = 'corridors-1' AND closed_at IS NULL").pluck().get();
  db.prepare('INSERT INTO shop_tags (shop_id, tag_id) VALUES (?, ?)').run(shop, tag);
  db.close();
});

const cards = (page) => page.locator('.app-main__rows .plot-cards > li');
const chips = (page) => page.locator('.filters__chip');

test('?q= fills the search box and shows its results; ?layout= picks the layout for this visit only', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market?q=skelajon&layout=list');
  await expect(page.getByRole('textbox', { name: 'Search shops' })).toHaveValue('skelajon');
  await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.market-map')).toHaveCount(0);
  await expect(cards(page).first().locator('.plot-card__open')).toContainText('skelajon');
  // Not saved: the market without a link opens on the saved layout (Both).
  await page.goto('/market');
  await expect(page.getByRole('button', { name: 'Both', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expectNoProblems(page);
});

test('?tag= by name (any case, encoded) becomes a Tags filter; unknown tags are left out; ?match= sets its mode', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  const tag = encodeURIComponent(TAG.toLowerCase());
  await page.goto(`/market?tag=${tag}&tag=No+such+tag&layout=list`);
  await expect(chips(page)).toHaveCount(1);
  await expect(chips(page).first()).toContainText(TAG);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first().locator('.plot-card__open')).toHaveAttribute('data-plot-id', 'corridors-1');

  // "none": every shop but that one.
  await page.goto(`/market?tag=${tag}&match=none&layout=list`);
  await expect(chips(page).first()).toContainText(TAG);
  await expect(page.locator('.plot-cards [data-plot-id="corridors-1"]')).toHaveCount(0);
  await expect(cards(page).first()).toBeVisible();
  await expectNoProblems(page);
});

test('a link with only unknown tags adds no filter', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market?tag=Nothing+like+this&layout=list');
  await expect(cards(page).first()).toBeVisible();
  await expect(chips(page)).toHaveCount(0);
  await expectNoProblems(page);
});

test('the address follows the search (without adding history), and keeps it across views and a reload', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const box = page.getByRole('textbox', { name: 'Search shops' });
  const history = () => page.evaluate(() => window.history.length);
  const before = await history();
  await box.fill('skelajon');
  await expect(page).toHaveURL(/\/market\?q=skelajon$/);
  expect(await history(), 'replaced, not added').toBe(before);

  // Shops | What's new share it.
  await page.getByRole('link', { name: "What's new" }).click();
  await expect(page).toHaveURL(/\/new\?q=skelajon$/);
  await page.getByRole('link', { name: 'Shops', exact: true }).click();
  await expect(page).toHaveURL(/\/market\?q=skelajon$/);

  // A card has its own plain address; closing it brings the search's back.
  await page.locator('.plot-card__open[data-plot-id="corridors-1"]').click();
  await expect(page).toHaveURL(/\/plot\/corridors-1$/);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/market\?q=skelajon$/);

  // Map (Traffic) leaves it out; back on the list it returns.
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/traffic$/);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page).toHaveURL(/\/market\?q=skelajon$/);
  await expect(box).toHaveValue('skelajon');

  // A reload shows the same search.
  await page.reload();
  await expect(box).toHaveValue('skelajon');

  // Emptied: the plain address.
  await box.fill('');
  await expect(page).toHaveURL(/\/market$/);
  await expectNoProblems(page);
});

test("tags join the address by name, with the filter's mode; a link's tags stay while the tag list loads", async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto(`/market?tag=${encodeURIComponent(TAG.toLowerCase())}&match=all`);
  await expect(chips(page)).toHaveCount(1);
  // Written back with the tag's own name.
  await expect.poll(() => new URL(page.url()).searchParams.getAll('tag')).toEqual([TAG]);
  expect(new URL(page.url()).searchParams.get('match')).toBe('all');
  await page.getByRole('textbox', { name: 'Search shops' }).fill('skelajon');
  await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ q: 'skelajon', tag: TAG, match: 'all' });
  // Removing the filter takes the tag out.
  await chips(page).first().getByRole('button', { name: /Remove/ }).click();
  await expect(page).toHaveURL(/\/market\?q=skelajon$/);
  await expectNoProblems(page);
});
