// Players on the market island (12/23), from a fake Dynmap: heads on the
// map (yours with a ring), the list under it, Hide players, and the Locate
// popup reading faster while open.

import http from 'node:http';
import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const players = [
  { name: 'Renko_Usami', x: -642, z: 1067, y: 60, world: 'Project_Epic-plots' },
  { name: 'Tester', x: -700, z: 990, y: 60, world: 'Project_Epic-plots' },
  { name: 'AtSpawn', x: -2454, z: 1109, y: 60, world: 'Project_Epic-plots' },
];
// A 1 x 1 PNG for every face.
const FACE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const dynmap = http.createServer((req, res) => {
  if (req.url === '/standalone/dynmap_Project_Epic-plots.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ players }));
  }
  if (req.url.startsWith('/tiles/faces/16x16/')) {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return res.end(FACE);
  }
  res.writeHead(404);
  res.end();
});

test.beforeAll(async () => {
  await new Promise((resolve) => { dynmap.listen(0, '127.0.0.1', resolve); });
});
test.afterAll(() => dynmap.close());

const server = serverForFile({ env: () => ({ DYNMAP_URL: `http://127.0.0.1:${dynmap.address().port}`, PLAYERS_POLL_MS: '500' }) });

test('heads on the map, yours with a ring; the list names them', async ({ browser }) => {
  const page = await pageAs(browser, server, 'Tester', DESKTOP);
  const reads = [];
  page.on('request', (r) => { if (r.url().includes('/api/players?') || r.url().endsWith('/api/players')) reads.push(r.url()); });
  await page.goto('/');
  const heads = page.locator('.market-map .player-heads__head');
  await expect(heads).toHaveCount(2);
  await expect(page.locator('.market-map .player-heads')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.player-heads__head--me')).toHaveAttribute('src', '/api/players/face/Tester');
  expect(await heads.first().evaluate((el) => getComputedStyle(el).pointerEvents), 'clicks reach the squares').toBe('none');

  const list = page.locator('.market-map__players');
  await list.locator('summary').click();
  await expect(list.locator('summary')).toHaveText('Players on the island (2)');
  await expect(list.locator('li')).toHaveText(['Renko_Usami', 'Tester']);
  await expect(list).toContainText('Updates live from Dynmap');

  await page.getByRole('button', { name: 'Hide players' }).click();
  await expect(heads).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show players' }), 'remembered').toBeVisible();
  await expect(page.locator('.market-map .player-heads__head')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show players' }).click();
  await expect(heads).toHaveCount(2);
  expect(reads.length, 'one read per page load, not a stream').toBeLessThanOrEqual(4);
  await expectNoProblems(page);
  await page.context().close();
});

test('the Locate popup shows them and reads every 3 seconds', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/plot/corridors-1');
  const reads = [];
  page.on('request', (r) => { if (r.url().includes('/api/players')) reads.push(r.url()); });
  await page.getByRole('button', { name: /^Locate / }).click();
  const popup = page.getByRole('dialog', { name: /on the map$/ });
  await expect(popup.locator('.player-heads__head')).toHaveCount(2);
  await page.waitForTimeout(3500);
  const live = reads.filter((u) => u.endsWith('/api/players?live=1'));
  expect(live.length, `fast reads: ${reads.join(', ')}`).toBeGreaterThanOrEqual(2);
  await expectNoProblems(page);
});

test('nobody on the island', async ({ browser }) => {
  players.length = 0;
  const page = await pageAs(browser, server, null, DESKTOP);
  // The server's next read (every 0.5s here).
  await expect.poll(async () => (await server.as(null).get('/api/players')).body.players.length).toBe(0);
  await page.goto('/');
  const list = page.locator('.market-map__players');
  await list.locator('summary').click();
  await expect(list.locator('summary')).toHaveText('Players on the island (0)');
  await expect(list).toContainText('Nobody on the island right now.');
});
