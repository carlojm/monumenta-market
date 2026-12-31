// Desktop scrolling (12/31, was panes that each scrolled on their own): the
// page scrolls, and each column is sticky, so the shorter one stays in
// view while the longer one scrolls the page. A column taller than the
// window sticks by its bottom, so its end can always be reached. The
// footer is only ever at the real end.

import { expect, test } from '@playwright/test';
import { expectNoProblems, pageAs, serverForFile, showAll } from './helpers.js';

const server = serverForFile();
const LAPTOP = { viewport: { width: 1366, height: 800 } };
async function wheelOver(page, locator, dy = 1200) {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 300));
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, dy / 4);
  await page.waitForTimeout(400);
}

test('the page scrolls the list; the map stays in view beside it; the footer is at the end', async ({ browser }) => {
  const page = await pageAs(browser, server, null, LAPTOP);
  await page.goto('/market');
  await showAll(page);
  await expect(page.locator('.plot-card__open')).toHaveCount(168);
  await page.evaluate(() => scrollTo(0, 0)); // Show more's focus moved down the list
  await wheelOver(page, page.locator('.app-main__rows'));
  expect(await page.evaluate(() => scrollY), 'the page scrolled').toBeGreaterThan(300);
  const map = await page.locator('.app-main__map').boundingBox();
  expect(map.y, 'the map stuck near the top').toBeGreaterThanOrEqual(0);
  expect(map.y, 'the map stuck near the top').toBeLessThan(24);
  await expect(page.getByRole('contentinfo')).not.toBeInViewport();

  // At the end of the list: the footer.
  await wheelOver(page, page.locator('.app-main__rows'), 60000);
  await expect(page.getByRole('contentinfo')).toBeInViewport();
  await expectNoProblems(page);
});

test('a column taller than the window sticks by its bottom: the open map settings stay in reach', async ({ browser }) => {
  const page = await pageAs(browser, server, null, LAPTOP);
  await page.goto('/traffic');
  await page.getByRole('button', { name: 'Map options' }).click();
  const column = page.locator('.app-main__map');
  expect((await column.boundingBox()).height, 'taller than the window').toBeGreaterThan(800);
  await showAll(page); // a long page, so this is mid-way, not at its end
  await page.evaluate(() => scrollTo(0, 0));
  await wheelOver(page, page.locator('.traffic__rows'), 1500);
  const box = await column.boundingBox();
  expect(Math.abs(box.y + box.height - (800 - 16)), "the column's bottom sits at the window's, less its gap").toBeLessThan(2);
  await expect(page.getByRole('group', { name: 'Heatmap scale' })).toBeInViewport();
  await expectNoProblems(page);
});

test('a card opened far down the list shows from its top; closing it goes back to where the page was', async ({ browser }) => {
  // A long card: many comments.
  for (let i = 0; i < 25; i++) await server.as('Tester').post('/api/plots/corridors-1/comments', { body: `Comment ${i} with enough text to take some room on the card.` });
  const page = await pageAs(browser, server, null, LAPTOP);
  await page.goto('/market');
  await showAll(page);
  const shop = page.locator('.app-main__list .plot-card__open[data-plot-id="corridors-1"]');
  await shop.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  expect(before, 'far down').toBeGreaterThan(300);
  await shop.focus();
  await page.keyboard.press('Enter');
  const card = page.locator('section.plot-detail__sheet--inline');
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading').first()).toBeInViewport();

  // The left column: map, then search, then the whole list, scrolling with
  // the page; the search sticks to the top of the window.
  await expect(page.locator('.app-main__map .plot-card__open')).toHaveCount(168);
  await wheelOver(page, page.locator('.app-main__map .market-map'), 2000);
  const search = await page.locator('.app-main__map .app-main__search').boundingBox();
  expect(Math.abs(search.y), 'the search sticks to the top').toBeLessThan(2);

  await page.getByRole('button', { name: 'Close' }).click();
  await expect(shop, 'focus back on the shop').toBeFocused();
  expect(Math.abs(await page.evaluate(() => scrollY) - before), 'the page where it was').toBeLessThan(2);
  await expectNoProblems(page);
});
