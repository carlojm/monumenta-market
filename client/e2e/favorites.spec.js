// Starred shops (4.7): starred from the shop's page, kept in this browser,
// pinned to the top of the list with a star in the card's corner (only a
// sign: unstarring is on the page), and an "Only starred shops" filter.

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile, showAll } from './helpers.js';

const server = serverForFile();
let page;
let lastId; // starred in the first test
const rows = () => page.locator('.plot-card__open');
const rowStar = (id) => page.locator('.plot-card').filter({ has: page.locator(`.plot-card__open[data-plot-id="${id}"]`) }).locator('.plot-card__star');
// Unstarring happens on the shop's page.
async function unstar(id) {
  await page.locator(`.plot-card__open[data-plot-id="${id}"]`).click();
  await page.locator('.plot-detail__header .star-button').click();
  await page.getByRole('button', { name: 'Close' }).click();
}

test('starring a shop on its card pins its row to the top, and it stays after a reload', async ({ browser }) => {
  page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await expect(rows().first()).toBeVisible();
  await showAll(page);
  await expect(rows()).toHaveCount(168);
  await expect(page.locator('.plot-card__star'), 'no stars until something is starred').toHaveCount(0);
  // The last shop in the list (vacant plots come after the shops).
  lastId = await page.locator('.plot-card:not(.plot-card--vacant) .plot-card__open').last().getAttribute('data-plot-id');
  await page.goto(`/plot/${lastId}`);
  await page.locator('.plot-detail__header .star-button').click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(rows().first(), 'pinned to the top').toHaveAttribute('data-plot-id', lastId);
  await expect(rowStar(lastId)).toBeVisible();
  await showAll(page); // a new page load: the first batch again
  await expect(page.locator('.plot-cards button'), 'a sign, not a button: one button per card').toHaveCount(168);
  await expect(page.locator(`.plot-card__open[data-plot-id="${lastId}"]`), 'screen readers hear it').toContainText(', starred');
  await expect(page.locator('.plot-card__star'), 'only on the starred card').toHaveCount(1);
  await page.reload();
  await expect(rows().first(), 'kept in this browser').toHaveAttribute('data-plot-id', lastId);
  await expectNoProblems(page);
});

test('the card has the same star, and the keyboard works it', async () => {
  await page.goto('/plot/corridors-2');
  const cardStar = page.locator('.plot-detail__header .star-button');
  await expect(cardStar).toHaveAttribute('aria-pressed', 'false');
  await cardStar.focus();
  await page.keyboard.press('Enter');
  await expect(cardStar).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  await expect(cardStar).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await expect(cardStar).toHaveAttribute('aria-pressed', 'true');
  await expectNoProblems(page);
});

test('"Only starred shops" shows just the starred ones', async () => {
  await page.goto('/market');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('menuitem', { name: /Only starred shops/ }).click();
  await expect(page.locator('.filters__chip')).toHaveCount(1);
  await expect(rows()).toHaveCount(2);
  await unstar('corridors-2');
  await expect(rows(), 'unstarring removes it').toHaveCount(1);
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /Only starred shops/ }), 'one at a time').toBeDisabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Remove filter Only starred shops' }).click();
  await expect(rowStar('corridors-2'), 'and its star').toHaveCount(0);
  // Clicking the corner star opens the shop, like the rest of the card.
  const star = await rowStar(lastId).boundingBox();
  await page.mouse.click(star.x + star.width / 2, star.y + star.height / 2);
  await expect(page).toHaveURL(new RegExp(`/plot/${lastId}$`));
  await expectNoProblems(page);
});

test('vacant plots have no star', async () => {
  await page.goto('/market');
  await showAll(page); // vacant plots come last, after the first batch
  const vacant = page.locator('.plot-card--vacant').first();
  await expect(vacant).toBeVisible();
  await expect(vacant.locator('.plot-card__star')).toHaveCount(0);
  await expectNoProblems(page);
});
