// Desktop scrolling (4.17): the panes fill the window, and each column
// scrolls on its own. Scrolling over the list moves only the list; over a
// long card, only the card; with a card open, the left column (map, search,
// whole list) scrolls as one. Only the footer is below the panes: the end of
// a pane goes on to scroll the page down to it (12/20).

import { expect, test } from '@playwright/test';
import { expectNoProblems, pageAs, serverForFile, showAll } from './helpers.js';

const server = serverForFile();
const LAPTOP = { viewport: { width: 1366, height: 800 } };
const scrollTops = (page) => page.evaluate(() => ({
  window: window.scrollY,
  rows: document.querySelector('.app-main__list .app-main__rows')?.scrollTop ?? null,
  left: document.querySelector('.app-main__map')?.scrollTop ?? null,
  right: document.querySelector('.app-main__list')?.scrollTop ?? null,
}));
async function wheelOver(page, locator, dy = 1200) {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 300));
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, dy / 4);
  await page.waitForTimeout(400);
}

test('no card: the wheel over the list scrolls only the list', async ({ browser }) => {
  const page = await pageAs(browser, server, null, LAPTOP);
  await page.goto('/market');
  await expect(page.locator('.plot-card__open').first()).toBeVisible();
  const search = page.getByPlaceholder('Search shops');
  const searchTop = (await search.boundingBox()).y;
  await wheelOver(page, page.locator('.app-main__rows'));
  const after = await scrollTops(page);
  expect(after.window, 'the page waits for the end of the list').toBe(0);
  expect(after.rows, 'the list did').toBeGreaterThan(300);
  expect((await search.boundingBox()).y, 'the search stays put').toBe(searchTop);
  await expect(page.locator('.navbar')).toBeInViewport();

  // At the end of the list, more scrolling goes on down to the footer, and
  // the page is only the panes and the footer.
  await wheelOver(page, page.locator('.app-main__rows'), 40000);
  await expect(page.getByRole('contentinfo')).toBeInViewport({ ratio: 1 });
  const [scrolled, footer, extra] = await page.evaluate(() => [
    scrollY, document.querySelector('.site-footer').offsetHeight, document.documentElement.scrollHeight - innerHeight]);
  expect(scrolled, 'scrolled to the bottom').toBe(extra);
  expect(extra, 'no more than the footer').toBe(footer);
  await expectNoProblems(page);
});

test('a long card scrolls in its own pane; the left column scrolls as one', async ({ browser }) => {
  // A long card: many comments.
  for (let i = 0; i < 25; i++) await server.as('Tester').post('/api/plots/corridors-1/comments', { body: `Comment ${i} with enough text to take some room on the card.` });
  const page = await pageAs(browser, server, null, LAPTOP);
  await page.goto('/market');
  await showAll(page);
  await page.locator('.plot-card__open[data-plot-id="corridors-1"]').click();
  const card = page.locator('section.plot-detail__sheet--inline');
  await expect(card).toBeVisible();
  await wheelOver(page, card);
  let tops = await scrollTops(page);
  expect(tops.window, 'not the page').toBe(0);
  expect(tops.right, 'the card pane scrolled').toBeGreaterThan(300);
  expect(tops.left, 'the left column did not').toBe(0);
  await expect(page.locator('.navbar')).toBeInViewport();

  // The left column: map, then search, then the whole list.
  const rows = page.locator('.app-main__map .plot-card__open');
  await expect(rows).toHaveCount(168);
  await wheelOver(page, page.locator('.app-main__map .market-map'));
  tops = await scrollTops(page);
  expect(tops.left, 'the left column scrolled').toBeGreaterThan(300);
  expect(tops.window).toBe(0);
  const search = await page.locator('.app-main__map .app-main__search').boundingBox();
  const column = await page.locator('.app-main__map').boundingBox();
  expect(Math.abs(search.y - column.y), 'the search sticks to the top of the column').toBeLessThan(2);

  // Closing the card: the list is where it was, with focus on the shop.
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.app-main__list .plot-card__open[data-plot-id="corridors-1"]')).toBeFocused();
  await expectNoProblems(page);
});
