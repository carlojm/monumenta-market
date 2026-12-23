// The phone card's mini-map (12/21): the plot and its surroundings beside
// the icon (12/21: beside it), centered and circled; tapping opens the whole island in a popup
// over the card. Desktop's card has none (the big map is beside it).

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();
const P = 'corridors-1'; // skelajon's

test('the mini-map is centered on the plot; tapping it opens the whole island, and closing it keeps the card', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto(`/plot/${P}`);
  const card = page.locator('dialog.plot-detail__dialog');
  const mini = card.getByRole('button', { name: 'Locate skelajon on the map' });
  await expect(mini).toBeVisible();
  const box = await mini.boundingBox();
  const here = await mini.locator('.mini-map__plot--here').boundingBox();
  expect(Math.abs(here.x + here.width / 2 - (box.x + box.width / 2)), 'centered across').toBeLessThan(3);
  expect(Math.abs(here.y + here.height / 2 - (box.y + box.height / 2)), 'centered down').toBeLessThan(3);

  await mini.click();
  const popup = page.getByRole('dialog', { name: 'skelajon on the map' });
  await expect(popup).toBeVisible();
  await expect(popup).toContainText(`${P} at `);
  await expect(popup.locator('.mini-map__plot')).toHaveCount(168);
  await expect(popup.locator('.mini-map__plot--here')).toHaveCount(1);
  // A tap outside closes it, and the card stays.
  await page.mouse.click(5, 800);
  await expect(popup).toHaveCount(0);
  await expect(card).toBeVisible();
  await mini.click();
  await expect(popup).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(card, 'the card stays open').toBeVisible();
  await expect(mini, 'focus back on the mini-map').toBeFocused();
  await expectNoProblems(page);
  await page.context().close();
});

test('desktop: the mini-map is in the card too (12/22), and opens the popup', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto(`/plot/${P}`);
  const card = page.locator('section.plot-detail__sheet--inline');
  await expect(card.locator('.mini-map')).toHaveCount(1);
  await card.locator('.mini-map').click();
  const popup = page.getByRole('dialog', { name: /on the map/ });
  await expect(popup).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});
