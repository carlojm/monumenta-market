// Foot traffic (12/23), from a fake Dynmap with a visitor in corridors-1:
// the card's Visitors row, the Most visited sort, and the heatmap.

import http from 'node:http';
import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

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
  await expect(row.locator('span').first()).toHaveText('1 person stopped by today');
  await expect(row).toContainText('1 in the last 30 days, 1 all time');
  await expect(row).toContainText(/\dm spent here in the last 30 days/);
  await page.goto('/plot/corridors-2');
  await expect(page.locator('.plot-detail__meta--status')).toBeVisible();
  await expect(page.locator('.plot-detail__visits'), 'nobody visited: no row').toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});

test('Most visited puts it first, with its number', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/');
  await page.locator('.toolbar__menu-wrap .toolbar__button').last().click();
  await page.getByRole('menuitemradio', { name: 'Most visited' }).click();
  const first = page.locator('.plot-card').first();
  await expect(first.locator('.plot-card__open')).toHaveAttribute('data-plot-id', 'corridors-1');
  await expect(first).toContainText('1 visitor in 30 days');
  await expectNoProblems(page);
  await page.context().close();
});

test('the heatmap: Visitors recolours the squares, with its own key, and is remembered', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/');
  const square = (id) => page.locator(`.market-map__plot[aria-label$="(${id})"]`);
  const colorOf = (id) => square(id).evaluate((el) => el.style.getPropertyValue('--plot-color'));
  const before = await colorOf('corridors-1');
  const choice = page.getByRole('group', { name: 'Color squares by' });
  await expect(choice.getByRole('button', { name: 'Status' })).toHaveAttribute('aria-pressed', 'true');
  await choice.getByRole('button', { name: 'Visitors' }).click();
  const legend = page.locator('.market-map__legend');
  await expect(legend).toContainText('Fewer');
  await expect(legend).toContainText('More');
  await expect(legend).toContainText('No visitors');
  const visited = await colorOf('corridors-1');
  expect(visited).not.toBe(before);
  expect(visited).toMatch(/^oklch/);
  expect(await colorOf('corridors-2'), 'nobody visited: grey').toBe('#4a4c44');
  await page.reload();
  await expect(page.getByRole('group', { name: 'Color squares by' }).getByRole('button', { name: 'Visitors' }))
    .toHaveAttribute('aria-pressed', 'true');
  await expectNoProblems(page);
});
