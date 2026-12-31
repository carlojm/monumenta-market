// Traffic (12/31): the Map layout's other side, Map | Traffic, at its own
// address. The list of every plot's time and visits over a range, sorted by
// its headings, each name opening /traffic/<plot> (server/lib/traffic.js
// has the numbers' own tests).

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile, writeDb } from './helpers.js';

const server = serverForFile();

// corridors-1: 3 people for 2 minutes each; corridors-2: 1 person for an hour.
test.beforeAll(() => {
  const db = writeDb(server);
  const now = Math.floor(Date.now() / 1000);
  const visit = db.prepare('INSERT INTO visits (visitor, place, start, end, seconds, own) VALUES (?, ?, ?, ?, ?, 0)');
  for (const v of [1, 2, 3]) visit.run(v, 'corridors-1', now - 7200, now - 7080, 120);
  visit.run(4, 'corridors-2', now - 9000, now - 5400, 3600);
  db.close();
});

const rows = (page) => page.locator('.traffic__table tbody tr');

test('Map | Traffic shows only in Map; the list sorts by its headings; a name opens the plot', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await page.getByRole('button', { name: 'Both', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Traffic' }), 'not beside Shops | What\'s new').toHaveCount(0);
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('link', { name: 'Traffic' }).click();
  await expect(page).toHaveURL(/\/traffic$/);
  await expect(page.getByRole('link', { name: 'Traffic' })).toHaveAttribute('aria-current', 'page');

  // Visitors (different people) for 24h, busiest first.
  await expect(page.getByRole('columnheader', { name: 'Visitors' })).toHaveAttribute('aria-sort', 'descending');
  await expect(rows(page).first().getByRole('link')).toHaveAttribute('data-plot-id', 'corridors-1');
  await expect(rows(page).first().locator('td')).toHaveText(['6m', '3']);
  // By time, the hour-long visit leads.
  await page.locator('.traffic__table').getByRole('button', { name: 'Time' }).click();
  await expect(page.getByRole('columnheader', { name: 'Time' })).toHaveAttribute('aria-sort', 'descending');
  await expect(rows(page).first().getByRole('link')).toHaveAttribute('data-plot-id', 'corridors-2');
  await expect(rows(page).first().locator('td')).toHaveText(['1h', '1']);
  // Longer ranges add up days: Visits.
  await page.getByRole('button', { name: '90d' }).click();
  await expect(page.getByRole('button', { name: '90d' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('columnheader', { name: 'Visits' })).toBeVisible();

  // (The test data's older daily counts lead over 90 days.)
  const plot2 = page.locator('.traffic__table [data-plot-id="corridors-2"]');
  await plot2.click();
  await expect(page).toHaveURL(/\/traffic\/corridors-2$/);
  await expect(plot2).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: '90d' }), 'the range stays').toHaveAttribute('aria-pressed', 'true');

  // The chart: the whole market until a plot is picked, then that plot,
  // with a way back and a way to its shop.
  await expect(page.locator('#traffic-chart-title')).toHaveText(await plot2.textContent());
  // (Daily ranges use the history from its first whole day, and the test's
  // visits are all from today: the hourly 24h chart has them.)
  await page.getByRole('button', { name: '24h' }).click();
  await expect(page.getByRole('slider')).toBeVisible();
  await expect(page.locator('.traffic-chart dd').first()).toHaveText('1h');
  await expect(page.getByRole('link', { name: 'Open shop' })).toHaveAttribute('href', '/plot/corridors-2');
  await page.getByRole('link', { name: 'All shops' }).click();
  await expect(page).toHaveURL(/\/traffic$/);
  await expect(page.locator('#traffic-chart-title')).toHaveText('All shops');
  await expect(page.getByRole('link', { name: 'Open shop' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Chart shows' }).getByRole('button', { name: 'Time' }))
    .toHaveAttribute('aria-pressed', 'true');

  // The first 40 rows, then the rest on request, focus on the first new one.
  await expect(rows(page)).toHaveCount(40);
  const all = await page.locator('.traffic__all').textContent();
  await page.locator('.traffic__all').click();
  await expect(rows(page)).toHaveCount(Number(all.match(/\d+/)[0]));
  await expect(rows(page).nth(40).getByRole('link')).toBeFocused();

  // The search narrows the list and the map's matches.
  await page.getByRole('searchbox', { name: 'Search shops' }).fill('corridors-2');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator('.market-map__plot--matched').first()).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search shops' }).fill('no such shop anywhere');
  await expect(page.getByText('No shops match this search.')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search shops' }).fill('');

  // The map is a heatmap here, its key and options under it, with no Mode.
  await expect(page.getByRole('list', { name: 'Map key' })).toContainText('More');
  await expect(page.getByRole('group', { name: 'Mode' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Map options' }).click();
  await expect(page.getByRole('group', { name: 'Color squares by' })).toHaveCount(0);

  // Another layout leaves Traffic for the market.
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page).toHaveURL(/\/market$/);
  await expectNoProblems(page);
});

test("Traffic's address opens the Map layout", async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.goto('/traffic');
  await expect(page.getByRole('button', { name: 'Map', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page).first()).toBeVisible();
  await expect(page).toHaveTitle('Traffic | lofy');
  await expectNoProblems(page);
});
