// Traffic (12/31): the Map layout's other side, Map | Traffic, at its own
// address. The list of every plot's time and visits over a range, sorted by
// its headings, each name opening /traffic/<plot> (server/lib/traffic.js
// has the numbers' own tests).

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile, showAll, writeDb } from './helpers.js';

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

const rows = (page) => page.locator('.traffic__cards > li');
const stats = (row) => row.locator('.plot-card__stats dd');
// Starts the page on 24h (the default is 30d, 1/1; this file's visits are
// all from today, before the log's first full day, so daily ranges show
// only the older counts). A range picked later still sticks.
const on24h = (page) => page.addInitScript(() => {
  if (!localStorage.getItem('map_heat_range')) localStorage.setItem('map_heat_range', '24h');
});
const metric = (page, name) => page.getByRole('group', { name: 'Chart shows' }).getByRole('button', { name });

test('Traffic | Map only shows only in Map, Traffic first; the list ranks by the chart\'s Time | Visitors; a name opens the plot', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await page.getByRole('button', { name: 'Both', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Traffic' }), 'not beside Shops | What\'s new').toHaveCount(0);
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page, 'Map opens on Traffic').toHaveURL(/\/traffic$/);
  await expect(page.getByRole('navigation', { name: 'View' }).getByRole('link')).toHaveText(['Traffic', 'Map only']);
  await expect(page.getByRole('link', { name: 'Traffic' })).toHaveAttribute('aria-current', 'page');

  // It starts on 30 days (the heatmap's range, 1/1); this test reads 24h.
  const range = page.getByRole('group', { name: 'Range', exact: true });
  await expect(range.getByRole('button', { name: '30d' })).toHaveAttribute('aria-pressed', 'true');
  await range.getByRole('button', { name: '24h' }).click();

  // Visitors (different people) for 24h, busiest first, ranked, the
  // number it's ranked by first.
  await expect(metric(page, 'Visitors')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page).first().getByRole('link')).toHaveAttribute('data-plot-id', 'corridors-1');
  await expect(rows(page).first().locator('.plot-card__rank')).toHaveText('Rank #1');
  await expect(rows(page).first().getByRole('term')).toHaveText(['Visitors', 'Time']);
  await expect(stats(rows(page).first())).toHaveText(['3', '6m']);
  // By time, the hour-long visit leads.
  await metric(page, 'Time').click();
  await expect(rows(page).first().getByRole('link')).toHaveAttribute('data-plot-id', 'corridors-2');
  await expect(stats(rows(page).first())).toHaveText(['1h', '1']);
  await expect(rows(page).nth(2).locator('.plot-card__stats'), 'nobody came: no numbers').toHaveCount(0);
  await expect(rows(page).nth(2).locator('.plot-card__rank'), 'and no place').toHaveCount(0);
  // Longer ranges add up days: Visits.
  await page.getByRole('button', { name: '90d' }).click();
  await expect(page.getByRole('button', { name: '90d' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.traffic-chart dt').last()).toHaveText('Visits');

  // The first 15 rows, then 15 more each time, focus on the first new one.
  await expect(rows(page)).toHaveCount(15);
  const left = Number((await page.locator('.traffic__all').textContent()).match(/\d+/)[0]);
  await expect(page.locator('.traffic__all')).toHaveText(`Show more (${left} left)`);
  await page.locator('.traffic__all').click();
  await expect(rows(page)).toHaveCount(30);
  await expect(rows(page).nth(15).getByRole('link')).toBeFocused();

  const plot2 = page.locator('.traffic__cards [data-plot-id="corridors-2"]');
  await showAll(page); // further down the 90-day list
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
  await expect(metric(page, 'Time')).toHaveAttribute('aria-pressed', 'true');

  // The search narrows the list and the map's matches.
  await page.getByRole('searchbox', { name: 'Search shops' }).fill('corridors-2');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator('.market-map__plot--matched').first()).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search shops' }).fill('no such shop anywhere');
  await expect(page.getByText('No shops match this search.')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search shops' }).fill('');

  // The map is a heatmap here, with the same board under it as in Both:
  // its own Mode, on Visitors whatever the saved one is, and Reports
  // doesn't change the saved one.
  await expect(page.getByRole('list', { name: 'Map key' })).toContainText('More');
  const mode = page.getByRole('group', { name: 'Mode' });
  await expect(mode.getByRole('button', { name: 'Visitors' })).toHaveAttribute('aria-pressed', 'true');
  await mode.getByRole('button', { name: 'Reports' }).click();
  await expect(page.getByRole('list', { name: 'Map key' })).toContainText('Active');
  expect(await page.evaluate(() => localStorage.getItem('map_colors'))).not.toBe('status');
  await mode.getByRole('button', { name: 'Visitors' }).click();
  await page.getByRole('button', { name: 'Map options' }).click();
  await expect(page.getByRole('group', { name: 'Color squares by' }).getByRole('button', { name: 'Visitors' })).toHaveAttribute('aria-pressed', 'true');

  // Another layout leaves Traffic for the market.
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page).toHaveURL(/\/market$/);
  await expectNoProblems(page);
});

test("Traffic's address opens the Map layout", async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await on24h(page);
  await page.goto('/market');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.goto('/traffic');
  await expect(page.getByRole('button', { name: 'Map', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page).first()).toBeVisible();
  await expect(page).toHaveTitle('Traffic | lofy');
  await expectNoProblems(page);
});

test("a shop's chart has its reported status as a strip, with a key, in words for each bar", async ({ browser }) => {
  const db = writeDb(server);
  const shop = db.prepare("SELECT id FROM shops WHERE plot_id = 'corridors-1' AND closed_at IS NULL").pluck().get();
  db.prepare('DELETE FROM reports WHERE shop_id = ?').run(shop);
  db.prepare("INSERT INTO reports (plot_id, shop_id, activity, lock, created_at) VALUES ('corridors-1', ?, 'active', 'locked', datetime('now', '-3 days'))").run(shop);
  db.close();
  const page = await pageAs(browser, server, null, DESKTOP);
  await on24h(page);
  await page.goto('/traffic/corridors-1');
  await expect(page.locator('.traffic-plot__strip')).toBeVisible();
  await expect(page.locator('.traffic-chart__key')).toHaveText(/Reported\s*Active\s*Locked\s*Inactive/);
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', /Reported Active, locked/);
  // The whole market has no strip.
  await page.getByRole('link', { name: 'All shops' }).click();
  await expect(page.getByRole('slider')).toBeVisible();
  await expect(page.locator('.traffic-plot__strip')).toHaveCount(0);
  await expect(page.locator('.traffic-chart__key')).toHaveCount(0);
  await expectNoProblems(page);
});

test('the whole market: Inside shops or Whole island; Maintainers stacks the shops\' owners and maintainers on a shop\'s bars', async ({ browser }) => {
  const db = writeDb(server);
  const now = Math.floor(Date.now() / 1000);
  const visit = db.prepare('INSERT INTO visits (visitor, place, start, end, seconds, own) VALUES (?, ?, ?, ?, ?, ?)');
  visit.run(50, '_island', now - 4000, now - 400, 3600, 0);
  visit.run(51, 'corridors-1', now - 3000, now - 2400, 600, 1); // the owner
  db.close();
  const page = await pageAs(browser, server, null, DESKTOP);
  await on24h(page);
  await page.goto('/traffic');
  const area = page.getByRole('group', { name: 'Area' });
  await expect(area.getByRole('button', { name: 'Inside shops' })).toHaveAttribute('aria-pressed', 'true');
  await area.getByRole('button', { name: 'Whole island' }).click();
  await expect(page.locator('#traffic-chart-title')).toHaveText('Whole island');
  await expect(page.getByRole('group', { name: 'Maintainers' }), 'nobody owns the island').toHaveCount(0);
  await area.getByRole('button', { name: 'Inside shops' }).click();
  await expect(page.locator('#traffic-chart-title')).toHaveText('All shops');

  await page.goto('/traffic/corridors-1');
  await expect(page.getByRole('group', { name: 'Area' }), 'only for the whole market').toHaveCount(0);
  const owners = page.getByRole('group', { name: 'Maintainers' }).getByRole('button');
  await expect(owners).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.traffic-plot__own rect')).toHaveCount(0);
  await owners.click();
  await expect(owners).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.traffic-plot__own rect').first(), 'one bar, or two if the visit crosses the hour').toBeVisible();
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', /Maintainers/);
  await expectNoProblems(page);
});

test('busiest times: a week of hours, folded away until opened', async ({ browser }) => {
  const db = writeDb(server);
  const now = Math.floor(Date.now() / 1000);
  const visit = db.prepare('INSERT INTO visits (visitor, place, start, end, seconds, own) VALUES (?, ?, ?, ?, ?, ?)');
  visit.run(60, '_island', now - 10 * 86400, now - 10 * 86400 + 60, 60, 0); // over a week of history
  visit.run(61, 'corridors-1', now - 3 * 3600, now - 3 * 3600 + 300, 300, 0);
  db.close();
  const page = await pageAs(browser, server, null, DESKTOP);
  await on24h(page);
  await page.goto('/traffic/corridors-1');
  const more = page.getByText('Busiest times', { exact: true });
  await expect(page.locator('.busiest__grid')).toHaveCount(0);
  await more.click();
  const grid = page.getByRole('table', { name: /Busiest times, visitors per hour on average, last 10 days/ });
  await expect(grid.locator('tbody tr')).toHaveCount(7);
  await expect(grid.locator('thead th')).toHaveCount(24);
  await expect(page.locator('.busiest__line')).toHaveText(/^Busiest: \w+day \d+[ap]m, [\d.]+ visitors? on average$/);
  await grid.locator('td[style*="oklch"]').first().hover();
  await expect(page.locator('.busiest__line')).toHaveText(/^\w+day \d+[ap]m: [\d.]+ visitors? on average$/);
  // A finger dragged across the grid: its events all go to the first
  // square, but the square under it is the one picked, and stays picked.
  const cells = grid.locator('tbody td');
  const from = await cells.nth(0).boundingBox();
  const to = await cells.nth(24 * 3 + 20).boundingBox(); // the fourth day, 8pm
  const touch = (type, box) => cells.nth(0).dispatchEvent(type, {
    pointerType: 'touch', bubbles: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2,
  });
  await touch('pointerdown', from);
  await touch('pointermove', to);
  await touch('pointerleave', to);
  await expect(page.locator('.busiest__line')).toHaveText(/^\w+day 8pm: /);
  await expect(cells.nth(24 * 3 + 20)).toHaveClass('busiest__cell--on');
  await page.getByRole('group', { name: 'Chart shows' }).getByRole('button', { name: 'Time' }).click();
  await expect(page.locator('.busiest__grid')).toHaveAccessibleName(/time per hour/);
  await expectNoProblems(page);
});

test('visit length: the typical visit and the share in each group, once there are enough', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await on24h(page);
  await page.goto('/traffic/corridors-2');
  await page.getByText('Visit length', { exact: true }).click();
  await expect(page.locator('.visit-length__note')).toHaveText('Too few visits yet to tell');

  const db = writeDb(server);
  const now = Math.floor(Date.now() / 1000);
  const visit = db.prepare('INSERT INTO visits (visitor, place, start, end, seconds, own) VALUES (?, ?, ?, ?, ?, ?)');
  for (let i = 0; i < 12; i++) visit.run(700 + i, 'corridors-3', now - 7200 - i * 60, now - 7200 - i * 60 + 90, 90, 0);
  db.close();
  await page.goto('/traffic/corridors-3');
  await page.getByText('Visit length', { exact: true }).click();
  await expect(page.locator('.visit-length__line')).toHaveText('Typical visit: 1m 30s, from 12 visits');
  await expect(page.locator('.visit-length__groups li')).toHaveText(['Under 1m0%', '1–5m100%', '5–15m0%', '15m+0%']);
  await expectNoProblems(page);
});

test('the heatmap scale: log, sqrt or linear, from the map settings, remembered', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await on24h(page);
  await page.goto('/traffic');
  await page.getByRole('button', { name: 'Map options' }).click();
  const scale = page.getByRole('group', { name: 'Heatmap scale' });
  await expect(scale.getByRole('button')).toHaveText(['Log', 'Sqrt', 'Linear']);
  await expect(scale.getByRole('button', { name: 'Log' })).toHaveAttribute('aria-pressed', 'true');
  await scale.getByRole('button', { name: 'Linear' }).click();
  await expect(scale.getByRole('button', { name: 'Linear' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('map_heat_scale'))).toBe('linear');
  // Not a heatmap (Reports, in the Map view): no scale.
  await page.goto('/market');
  await page.getByRole('button', { name: 'Map options' }).first().click();
  await expect(page.getByRole('group', { name: 'Heatmap scale' })).toHaveCount(0);
  await expectNoProblems(page);
});

test("the heatmap's range: Traffic's range, in the map settings too, remembered; the map's heatmap follows it outside Traffic", async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/traffic');
  await page.getByRole('button', { name: 'Map options' }).click();
  const heatRange = page.getByRole('group', { name: 'Heatmap range' });
  const chartRange = page.getByRole('group', { name: 'Range', exact: true });
  await expect(heatRange.getByRole('button')).toHaveText(['24h', '7d', '30d', '90d', 'Lifetime']);
  await expect(heatRange.getByRole('button', { name: '30d' })).toHaveAttribute('aria-pressed', 'true');
  // Either one moves both.
  await heatRange.getByRole('button', { name: '7d' }).click();
  await expect(chartRange.getByRole('button', { name: '7d' })).toHaveAttribute('aria-pressed', 'true');
  await chartRange.getByRole('button', { name: '90d' }).click();
  await expect(heatRange.getByRole('button', { name: '90d' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('map_heat_range'))).toBe('90d');

  // Both, Visitors: the squares are coloured by the range's visits, so
  // corridors-1 (visited today) isn't "no visits" grey, and changing the range
  // reloads the numbers.
  await page.goto('/market');
  await page.getByRole('button', { name: 'Both', exact: true }).click();
  await page.getByRole('button', { name: 'Map options' }).click();
  await page.getByRole('group', { name: 'Color squares by' }).getByRole('button', { name: 'Visitors' }).click();
  await expect(heatRange.getByRole('button', { name: '90d' })).toHaveAttribute('aria-pressed', 'true');
  const square = page.locator('.market-map__plot[aria-label$="(corridors-1)"]');
  await expect.poll(() => square.evaluate((el) => el.style.getPropertyValue('--plot-color'))).not.toBe('#4a463f');
  const loaded = page.waitForRequest((r) => r.url().includes('/api/traffic?range=24h'));
  await heatRange.getByRole('button', { name: '24h' }).click();
  await loaded;
  await expectNoProblems(page);
});

test("the layout switch's animation lands on Traffic, not Map only first", async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await on24h(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/market');
  await expect(page.locator('.plot-card__open').first()).toBeVisible();
  // What the page is when the View Transition takes its "after" picture.
  await page.evaluate(() => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => start(() => {
      update();
      window.afterSwitch = {
        chart: !!document.querySelector('.traffic-chart'),
        mode: document.querySelector('[role="group"][aria-label="Mode"] [aria-pressed="true"]')?.getAttribute('aria-label'),
      };
    });
  });
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.afterSwitch)).toEqual({ chart: true, mode: 'Visitors' });
  await expect(page).toHaveURL(/\/traffic$/);

  // And back out: List, with no Traffic left in the picture.
  await page.evaluate(() => { window.afterSwitch = null; });
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.afterSwitch?.chart)).toBe(false);
  await expect(page).toHaveURL(/\/market$/);
  await expectNoProblems(page);
});
