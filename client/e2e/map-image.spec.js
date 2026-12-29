// The map's Xaero | Dynmap switch (12/23): hidden until there's a Dynmap
// image; the pick changes every map (and the mini-map) and is remembered;
// under Dynmap, how fresh it is. Admin Tools can fetch it now.

import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile, writeDb } from './helpers.js';

const server = serverForFile();

// The test server never reaches Dynmap: an image is put in place by hand
// (any picture will do), as the daily job would.
function addDynmapImage() {
  const file = path.join(path.dirname(server.dbPath), 'uploads', 'map', 'dynmap-1.webp');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(new URL('../src/assets/market_map.png', import.meta.url), file);
  const db = writeDb(server);
  try {
    db.prepare("INSERT INTO map_images (storage_key, checked_at) VALUES ('map/dynmap-1', CURRENT_TIMESTAMP)").run();
  } finally { db.close(); }
}

test('no switch until there is a Dynmap image', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await expect(page.locator('.market-map__image')).toBeVisible();
  await page.getByRole('button', { name: 'Map options' }).click();
  await expect(page.getByRole('group', { name: 'Map image' })).toHaveCount(0);
  await expect(page.getByText(/^Xaero image updated \d+mo ago$/), 'the Xaero date, even without a switch').toBeVisible();
  await page.context().close();
});

test('Xaero by default; Dynmap changes the map and the mini-map, and is remembered', async ({ browser }) => {
  addDynmapImage();
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/market');
  await page.getByRole('button', { name: 'Map options' }).click();
  const choice = page.getByRole('group', { name: 'Map image' });
  const map = page.locator('.market-map__image');
  await expect(choice.getByRole('button', { name: 'Xaero' })).toHaveAttribute('aria-pressed', 'true');
  await expect(map).not.toHaveAttribute('src', /dynmap/);
  await expect(page.getByText(/^Dynmap image updated/)).toHaveCount(0);
  const xaeroBox = await choice.boundingBox();

  await choice.getByRole('button', { name: 'Dynmap' }).click();
  await expect(choice.getByRole('button', { name: 'Dynmap' })).toHaveAttribute('aria-pressed', 'true');
  await expect(map).toHaveAttribute('src', '/test-uploads/map/dynmap-1.webp');
  await expect(page.getByText('Dynmap image updated just now', { exact: true })).toBeVisible();
  expect((await choice.boundingBox()).x, 'the switch stays put when its note changes').toBe(xaeroBox.x);
  await page.locator('.map-board').screenshot({ path: 'test-results/map-board.png' });

  await page.reload();
  await expect(page.locator('.market-map__image')).toHaveAttribute('src', /dynmap-1/);
  await page.locator('.plot-card__open').first().click();
  await expect(page.locator('dialog .mini-map__image')).toHaveAttribute('src', /dynmap-1/);
  await expectNoProblems(page);
  await page.context().close();
});

test('admins can fetch it now from Tools', async ({ browser }) => {
  const page = await pageAs(browser, server, 'AdminTester', DESKTOP);
  const polls = [];
  page.on('request', (r) => { if (/\/api\/admin\/(map-image|heads)$/.test(r.url())) polls.push(r.url()); });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Tools' }).click();
  await expect(page.getByRole('heading', { name: 'Map image' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh map image' })).toBeEnabled();
  await expect(page.getByText(/Last checked just now\./)).toBeVisible();
  // With nothing running, each section asks once (12/23: the map's kept
  // asking, every render, until the rate limit).
  await page.waitForTimeout(2000);
  expect(polls.length, polls.join('\n')).toBeLessThanOrEqual(4);
  await expectNoProblems(page);
});
