// Follow mode (12/24), from a fake Dynmap: Start is greyed out until you're
// on the island; it opens the shop you stand in; the refresh button follows
// you to the next one (then rests); leaving the island or End stops it.

import http from 'node:http';
import { expect, test } from '@playwright/test';
import { PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

let players = [];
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
  DYNMAP_URL: `http://127.0.0.1:${dynmap.address().port}`, PLAYERS_POLL_MS: '300', PLAYERS_REFRESH_MS: '1',
}) });

const stand = (name, plot) => ({ name, x: plot.x + 2, z: plot.z + 2, y: 60, world: 'Project_Epic-plots' });
const serverSees = (n) => expect.poll(async () => (await server.as(null).get('/api/players')).body.players.length).toBe(n);

test('follow mode: start on the island, open where you stand, refresh, and stop when you leave', async ({ browser }) => {
  const plots = (await server.as(null).get('/api/plots')).body;
  const [first, second] = ['corridors-1', 'corridors-2'].map((id) => plots.find((p) => p.id === id));
  players = [stand('SomeoneElse', second)];
  await serverSees(1);
  const page = await pageAs(browser, server, 'Tester', PHONE);
  await page.clock.install();
  await page.goto('/market');
  await page.getByRole('button', { name: 'Map options' }).click(); // Follow is the options' last row
  const start = page.getByRole('button', { name: 'Start Follow Mode' });
  await expect(start, 'not on the island').toBeDisabled();
  await expect(page.locator('#follow-start-note')).toHaveText('Join the market island to start');

  players = [stand('SomeoneElse', second), stand('Tester', first)];
  await serverSees(2);
  await page.clock.fastForward(31_000); // the list's next read
  await expect(start).toBeEnabled();
  await expect(page.locator('#follow-start-note')).toHaveText('Shop pages will auto open based on your fetched position');
  await page.locator('.map-board').evaluate((el) => el.scrollIntoView());
  await page.screenshot({ path: 'test-results/follow-start.png' });
  await start.click();
  await expect(page).toHaveURL(/\/plot\/corridors-1$/);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: 'End follow' })).toBeVisible();
  // Side by side, top left, in the accent; still there after scrolling the card.
  // Level with the round buttons top right.
  const star = await sheet.locator('.star-button').boundingBox();
  const pill = await sheet.getByRole('button', { name: 'End follow' }).boundingBox();
  expect(Math.abs((star.y + star.height / 2) - (pill.y + pill.height / 2)), 'level').toBeLessThan(5);
  const end = await sheet.getByRole('button', { name: 'End follow' }).boundingBox();
  const fetchNow = await sheet.getByRole('button', { name: 'Fetch my position now' }).boundingBox();
  expect(Math.abs(end.y - fetchNow.y), 'side by side').toBeLessThan(2);
  expect(fetchNow.x + fetchNow.width).toBeLessThanOrEqual(end.x + 1);
  await sheet.evaluate((el) => { el.scrollTop = 400; });
  expect((await sheet.getByRole('button', { name: 'End follow' }).boundingBox()).y, 'pinned').toBeCloseTo(end.y, 0);
  await page.screenshot({ path: 'test-results/follow-pinned.png' });
  await sheet.evaluate((el) => { el.scrollTop = 0; });
  await page.screenshot({ path: 'test-results/follow-bar.png' });

  // Walk to the next shop; the refresh button reads now, then rests.
  players = [stand('SomeoneElse', second), stand('Tester', second)];
  await serverSees(2);
  const refresh = page.getByRole('dialog').getByRole('button', { name: 'Fetch my position now' });
  // The keyboard: a click waits on the sheet's scroll, which the test clock holds still.
  await refresh.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/plot\/corridors-2$/);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Fetch my position now' }), 'resting').toBeDisabled();
  await page.clock.fastForward(15_500);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Fetch my position now' })).toBeEnabled();

  // Back closes the page rather than going back to the first shop.
  await page.goBack();
  await expect(page).toHaveURL(/\/market$/);
  // Back on the map, still following: the controls over its corner, even with the options closed.
  await page.getByRole('button', { name: 'Map options' }).click();
  const onMap = page.locator('.market-map .follow-controls__map');
  await expect(onMap.getByRole('button', { name: 'End follow' })).toBeVisible();
  await page.locator('.market-map').screenshot({ path: 'test-results/follow-map.png' });
  await page.getByRole('button', { name: 'Map options' }).click();

  // Leaving the island ends it.
  players = [stand('SomeoneElse', second)];
  await serverSees(1);
  await page.clock.fastForward(31_000);
  await expect(page.getByRole('button', { name: 'Start Follow Mode' })).toBeDisabled();
  await expectNoProblems(page);
  await page.context().close();
});

test('Open Shop I\'m In opens once; End follow stops following; nobody signed in sees no Start', async ({ browser }) => {
  const plots = (await server.as(null).get('/api/plots')).body;
  players = [stand('Tester', plots.find((p) => p.id === 'corridors-1'))];
  await serverSees(1);
  const anon = await pageAs(browser, server, null, PHONE);
  await anon.goto('/market');
  await expect(anon.locator('.map-board')).toBeVisible();
  await anon.getByRole('button', { name: 'Map options' }).click();
  await expect(anon.getByRole('button', { name: 'Start Follow Mode' })).toHaveCount(0);
  await anon.context().close();

  const page = await pageAs(browser, server, 'Tester', PHONE);
  await page.goto('/market');
  await page.getByRole('button', { name: 'Map options' }).click();
  // Open Shop I'm In: once, no following.
  await page.getByRole('button', { name: "Open Shop I'm In" }).click();
  await expect(page).toHaveURL(/\/plot\/corridors-1$/);
  await expect(page.getByRole('button', { name: 'End follow' }), 'not following').toHaveCount(0);
  await page.goBack();
  await page.getByRole('button', { name: 'Start Follow Mode' }).click();
  await expect(page).toHaveURL(/\/plot\/corridors-1$/);
  await page.getByRole('dialog').getByRole('button', { name: 'End follow' }).click();
  await expect(page.getByRole('button', { name: 'End follow' })).toHaveCount(0);

  // Logging out ends it too (it follows the signed-in player).
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Start Follow Mode' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'End follow' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'Account: Tester' }).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  // Logging out lands on the lander (12/29); back to the market from it,
  // without a reload.
  await page.getByRole('link', { name: 'Log in' }).waitFor();
  await page.getByRole('link', { name: 'Open the market' }).click();
  // Still following would pin End follow on any shop page.
  await page.locator('.plot-card__open').first().click();
  await expect(page.getByRole('dialog').getByRole('heading', { level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'End follow' })).toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});
