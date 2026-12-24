// Players on the market island (12/23), from a fake Dynmap: heads on the
// map (yours in a pin, on top), the list under it, the Players button, and the Locate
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

test('heads on the map, yours in a pin on top; Online names them; the Players button', async ({ browser }) => {
  const page = await pageAs(browser, server, 'Tester', DESKTOP);
  const reads = [];
  page.on('request', (r) => { if (r.url().includes('/api/players?') || r.url().endsWith('/api/players')) reads.push(r.url()); });
  await page.goto('/');
  const heads = page.locator('.market-map .player-heads__head');
  await expect(heads).toHaveCount(2);
  await expect(page.locator('.market-map .player-heads')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.player-heads__head--me img')).toHaveAttribute('src', '/api/players/face/Tester');
  expect(await heads.first().evaluate((el) => getComputedStyle(el).pointerEvents), 'clicks reach the squares').toBe('none');
  expect(await page.locator('.player-heads__head--me').evaluate((el) => getComputedStyle(el).zIndex), 'yours on top').toBe('1');

  // Online: inside the options, their last row (12/23).
  const online = page.getByRole('list', { name: 'Online' });
  await expect(online).toHaveCount(0);
  const options = page.getByRole('button', { name: 'Map options' });
  await options.click();
  await expect(online.getByRole('listitem')).toHaveText(['Renko_Usami', 'Tester']);
  await expect(page.locator('#map-options .map-board__online')).toBeVisible();
  await page.locator('.map-board').screenshot({ path: 'test-results/map-board-online.png' });
  // Shown and hidden by an open or closed eye.
  const eye = (name) => page.getByRole('button', { name, exact: true }).locator('svg').getAttribute('class');
  expect(await eye('Players')).toMatch(/lucide-eye(?!-closed)/);
  const box = page.getByRole('button', { name: 'Players', exact: true });
  await expect(box).toHaveAttribute('aria-pressed', 'true');
  await box.click();
  await expect(heads).toHaveCount(0);
  expect(await eye('Players')).toMatch(/lucide-eye-closed/);
  await page.reload();
  await page.getByRole('button', { name: 'Map options' }).click();
  await expect(page.getByRole('button', { name: 'Players', exact: true }), 'remembered').toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.market-map .player-heads__head')).toHaveCount(0);
  await page.getByRole('button', { name: 'Players', exact: true }).click();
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

test('Locate: a line from your pin to the shop\'s circle, in its colour', async ({ browser }) => {
  const page = await pageAs(browser, server, 'Tester', PHONE); // Tester stands at -700, 990
  // A shop well away from there, so the line has room.
  const far = (await server.as(null).get('/api/plots')).body.filter((p) => p.shop)
    .sort((a, b) => Math.hypot(b.x + 700, b.z - 990) - Math.hypot(a.x + 700, a.z - 990))[0];
  await page.goto(`/plot/${far.id}`);
  await page.getByRole('button', { name: /^Locate / }).click();
  const popup = page.getByRole('dialog', { name: /on the map$/ });
  const line = popup.locator('.mini-map__route-line');
  await expect(line).toHaveCount(1);
  const ring = await popup.locator('.mini-map__ring').evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(await line.evaluate((el) => getComputedStyle(el).stroke)).toBe(ring);
  await popup.screenshot({ path: 'test-results/locate-route.png' });
  // The line starts at the pin's tip and ends on the circle's outside (both drawn over its ends).
  const gaps = await popup.evaluate((dialog) => {
    const line = dialog.querySelector('.mini-map__route-line');
    const svg = line.ownerSVGElement.getBoundingClientRect();
    const k = svg.width / line.ownerSVGElement.viewBox.baseVal.width;
    const at = (x, y) => [svg.x + line[x].baseVal.value * k, svg.y + line[y].baseVal.value * k];
    const [x1, y1] = at('x1', 'y1');
    const [x2, y2] = at('x2', 'y2');
    const r = dialog.querySelector('.mini-map__ring').getBoundingClientRect();
    const radius = r.width / 2;
    const head = dialog.querySelector('.player-heads__head--me').getBoundingClientRect();
    const tip = [head.x + head.width / 2, head.bottom + head.height * 0.56];
    return {
      circle: Math.abs(Math.hypot(x2 - (r.x + r.width / 2), y2 - (r.y + r.height / 2)) - radius),
      pin: Math.hypot(x1 - tip[0], y1 - tip[1]),
    };
  });
  expect(gaps.circle, 'meets the circle').toBeLessThan(1.5);
  expect(gaps.pin, 'starts at the pin').toBeLessThan(1.5);
  await expectNoProblems(page);
  await page.context().close();
});

test('nobody on the island', async ({ browser }) => {
  players.length = 0;
  const page = await pageAs(browser, server, null, DESKTOP);
  // The server's next read (every 0.5s here).
  await expect.poll(async () => (await server.as(null).get('/api/players')).body.players.length).toBe(0);
  await page.goto('/');
  await page.getByRole('button', { name: 'Map options' }).click();
  await expect(page.locator('.map-board__online')).toHaveText('Nobody on the island right now.');
});
