// Foot traffic (12/23), from a fake Dynmap with a visitor in corridors-1:
// the card's Visitors row, the 24h / 30d / Lifetime visits leaderboards, and the heatmap.

import http from 'node:http';
import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile, writeDb } from './helpers.js';

const players = [{ name: 'Visitor', x: -690, z: 980, y: 60, world: 'Project_Epic-plots' }]; // in corridors-1
const dynmap = http.createServer((req, res) => {
  if (req.url === '/standalone/dynmap_Project_Epic-plots.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ players }));
  }
  res.writeHead(404);
  res.end();
});
test.beforeAll(async () => { await new Promise((resolve) => { dynmap.listen(0, '127.0.0.1', resolve); }); });
test.afterAll(() => dynmap.close());

const server = serverForFile({ env: () => ({
  DYNMAP_URL: `http://127.0.0.1:${dynmap.address().port}`, PLAYERS_POLL_MS: '200', VISITS_SAMPLE_MS: '1',
}) });

test.beforeAll(async () => {
  // A few samples: one visitor, some time.
  await expect.poll(async () => (await server.as(null).get('/api/plots')).body
    .find((p) => p.id === 'corridors-1').visits?.recent_seconds ?? 0, { timeout: 10_000 }).toBeGreaterThanOrEqual(90);
});

test('the card says who stopped by', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/plot/corridors-1');
  const row = page.locator('.plot-detail__visits');
  await expect(row.locator('span').first()).toHaveText('1 person stopped by in the last 24 hours');
  await expect(row).toContainText('1 in the last 30 days, 1 all time');
  await expect(row).toContainText(/\dm spent here in the last 30 days/);
  await expect(row.getByRole('link', { name: 'See traffic' })).toHaveAttribute('href', '/traffic/corridors-1');
  await page.goto('/plot/corridors-2');
  await expect(page.locator('.plot-detail__meta--status')).toBeVisible();
  await expect(page.locator('.plot-detail__visits'), 'nobody visited: no row').toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});

// Two more visited plots, by hand: one busy long ago (nobody in the last 30
// days), one with 5 visitors today in the older daily counts and 3 in the
// last few hours in the visit history (which the last 24 hours come from;
// days before its first whole day come from the older counts).
function addVisits(oldId, todayId) {
  const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  const db = writeDb(server);
  try {
    const add = db.prepare('INSERT INTO plot_visits (plot_id, day, visitors, seconds, visitors_all, seconds_all) VALUES (?, ?, ?, ?, ?, ?)');
    const total = db.prepare('INSERT INTO plot_visits_total (plot_id, visitors, seconds, visitors_all, seconds_all) VALUES (?, ?, ?, ?, ?)');
    add.run(oldId, day(60), 1250, 36_000, 1250, 36_000);
    total.run(oldId, 1250, 36_000, 1250, 36_000);
    add.run(todayId, day(0), 5, 600, 5, 600);
    total.run(todayId, 5, 600, 5, 600);
    const now = Math.floor(Date.now() / 1000);
    const visit = db.prepare('INSERT INTO visits (visitor, place, start, end, seconds, own) VALUES (?, ?, ?, ?, ?, 0)');
    for (const v of [901, 902, 903]) visit.run(v, todayId, now - 3600, now - 3300, 300);
  } finally { db.close(); }
}

test('the leaderboards: 24h visitors, 30d visits and Lifetime visits, with places and numbers in columns', async ({ browser }) => {
  const others = (await server.as(null).get('/api/plots')).body.filter((p) => p.shop && !p.visits).slice(0, 2).map((p) => p.id);
  addVisits(...others);
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const sortBy = async (name) => {
    // The menu stays open after a pick (its directions are in it).
    if (!(await page.getByRole('menu').isVisible())) await page.locator('.toolbar__menu-wrap .toolbar__button').last().click();
    await page.getByRole('menuitemradio', { name }).click();
  };
  const card = (i) => page.locator('.plot-card').nth(i);
  const stats = (i) => card(i).locator('.plot-card__stats dd').allTextContents();

  await sortBy('24h visitors');
  await expect(card(0).locator('.plot-card__open')).toHaveAttribute('data-plot-id', others[1]);
  expect(await stats(0)).toEqual(['3', '15m']); // 24 hours, time
  await expect(card(0).getByRole('term')).toHaveText(['24h', 'Time']);
  await expect(card(1).locator('.plot-card__open')).toHaveAttribute('data-plot-id', 'corridors-1');

  await sortBy('30d visits');
  await expect(card(0).locator('.plot-card__open')).toHaveAttribute('data-plot-id', others[1]);
  await expect(card(0).locator('.plot-card__rank')).toHaveText('Rank #1');
  expect(await stats(0)).toEqual(['5', '10m', '3']); // 30 days, time, 24 hours
  await expect(card(0).getByRole('term')).toHaveText(['30 days', 'Time', '24h']);
  await expect(card(1).locator('.plot-card__open')).toHaveAttribute('data-plot-id', 'corridors-1');
  await expect(card(1).locator('.plot-card__rank')).toHaveText('Rank #2');
  await expect(card(1).getByRole('definition').first()).toHaveText('1');
  await expect(card(2).locator('.plot-card__open'), 'visited, but not lately').toHaveAttribute('data-plot-id', others[0]);
  await expect(card(2).locator('.plot-card__rank'), 'no place').toHaveCount(0);
  await expect(card(0).locator('.plot-card__status'), 'the numbers replace the status').toHaveCount(0);

  // The columns line up down the list.
  const lefts = await page.locator('.plot-card__stats').evaluateAll((els) => els.slice(0, 4).map((el) => Math.round(el.getBoundingClientRect().right)));
  expect(new Set(lefts).size).toBe(1);

  await sortBy('Lifetime visits');
  await expect(card(0).locator('.plot-card__open')).toHaveAttribute('data-plot-id', others[0]);
  expect(await stats(0)).toEqual(['1,250', '10h']); // all time, time
  await expect(card(0).getByRole('term')).toHaveText(['All time', 'Time']);
  await expect(card(2).locator('.plot-card__rank')).toHaveText('Rank #3');
  await expect(card(3).locator('.plot-card__stats'), 'never visited: no numbers').toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('.plot-cards').screenshot({ path: 'test-results/leaderboard.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.plot-cards').screenshot({ path: 'test-results/leaderboard-phone.png' });
  // A phone has room for the numbers beside the name (the place is a badge, 12/24).
  const box = await card(0).locator('.plot-card__stats').boundingBox();
  const name = await card(0).locator('.plot-card__open').boundingBox();
  expect(Math.abs((box.y + box.height / 2) - (name.y + name.height / 2)), 'same line').toBeLessThan(16);
  await expectNoProblems(page);
  await page.context().close();
});

test('the heatmap: Visitors recolours the squares, with its own key, and is remembered', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const square = (id) => page.locator(`.market-map__plot[aria-label$="(${id})"]`);
  const colorOf = (id) => square(id).evaluate((el) => el.style.getPropertyValue('--plot-color'));
  const before = await colorOf('corridors-1');
  const legend = page.getByRole('list', { name: 'Map key' });
  // innerText: only the words shown (each key word keeps the other mode's
  // word under it, invisible, for room).
  const shown = () => legend.evaluate((el) => el.innerText.replace(/\s+/g, ' ').trim());
  const spots = () => legend.evaluate((el) => ['.map-board__scale', '.map-board__swatch']
    .map((s) => Math.round(el.querySelector(s).getBoundingClientRect().left)));
  await expect.poll(shown).toBe('Inactive to Active Vacant');
  const spotsBefore = await spots();
  await page.getByRole('button', { name: 'Map options' }).click();
  const choice = page.getByRole('group', { name: 'Color squares by' });
  await expect(choice.getByRole('button', { name: 'Reports' })).toHaveAttribute('aria-pressed', 'true');
  await choice.getByRole('button', { name: 'Visitors' }).click();
  await expect.poll(shown).toBe('Less to More No data');
  expect(await spots(), 'the scale and swatch stay put').toEqual(spotsBefore);
  const visited = await colorOf('corridors-1');
  expect(visited).not.toBe(before);
  expect(visited).toMatch(/^oklch/);
  expect(await colorOf('corridors-2'), 'nobody visited: grey').toBe('#4a463f');
  // The quick switch by the options button follows, and works too.
  const quick = page.getByRole('group', { name: 'Mode', exact: true });
  await expect(quick.getByRole('button', { name: 'Visitors' })).toHaveAttribute('aria-pressed', 'true');
  await quick.getByRole('button', { name: 'Reports' }).click();
  await expect(legend).toContainText('Inactive');
  await expect(choice.getByRole('button', { name: 'Reports' })).toHaveAttribute('aria-pressed', 'true');
  await quick.getByRole('button', { name: 'Visitors' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Map options' }).click();
  await expect(page.getByRole('group', { name: 'Color squares by' }).getByRole('button', { name: 'Visitors' }))
    .toHaveAttribute('aria-pressed', 'true');

  // Shop icons off: the bare colours, overlay still on; remembered.
  const icons = page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Shop icons' });
  await expect(icons).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.market-map__icon, .market-map__tag').first()).toBeAttached();
  await icons.click();
  await expect(page.locator('.market-map__icon, .market-map__tag')).toHaveCount(0);
  await expect(square('corridors-1')).toBeVisible();
  const overlay = page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Plot overlay' });
  await overlay.click();
  await expect(icons, 'nothing to hide without the overlay').toBeDisabled();
  await overlay.click();
  await page.reload();
  await page.getByRole('button', { name: 'Map options' }).click();
  await expect(page.getByRole('button', { name: 'Shop icons' })).toHaveAttribute('aria-pressed', 'false');
  await expectNoProblems(page);
});

// Phones (12/23): the key, the quick Mode switch and the options button
// share one line at common widths, in both modes (it wrapped at 390).
test('the key stays on one line on phones', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/market');
  const oneLine = () => page.evaluate(() => {
    const tops = [...document.querySelectorAll('.map-board__key li, .map-board__quick')]
      .map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
    return Math.max(...tops) - Math.min(...tops) < 4;
  });
  for (const mode of ['Reports', 'Visitors']) {
    await page.getByRole('group', { name: 'Mode', exact: true }).getByRole('button', { name: mode }).click();
    for (const width of [360, 375, 390, 393, 412, 430]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await oneLine(), `${mode} at ${width}px`).toBe(true);
    }
  }
  await page.context().close();
});
