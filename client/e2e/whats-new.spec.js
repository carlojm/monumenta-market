// What's new (7.33): the Shops | What's new switch above the search, the
// feed grouped by plot, the same search and filters, the Show menu, long
// comments with "more", and opening a plot from the feed.

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, edit, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();
const P = 'corridors-2'; // ShopOwner's
const LONG = `${'Very good prices on every potion I tried here. '.repeat(8)}The end.`;

test('the switch goes to /new, where one plot\'s recent changes are one group', async ({ browser }) => {
  expect((await edit(server.as, 'ShopOwner', P, { palette: 'Fresh stock' })).status).toBe(201);
  expect((await server.as('ShopOwner').post(`/api/plots/${P}/motd`, { text: 'Sale on now' })).status).toBe(201);
  expect((await server.as('Tester').post(`/api/plots/${P}/comments`, { body: LONG })).status).toBe(201);

  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/');
  const views = page.getByRole('navigation', { name: 'View' });
  await expect(views.getByRole('link', { name: 'Shops' })).toHaveAttribute('aria-current', 'page');
  await views.getByRole('link', { name: "What's new" }).click();
  await expect(page).toHaveURL(/\/new$/);
  await expect(views.getByRole('link', { name: "What's new" })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Show' }), 'Show in place of Sort').toBeVisible();

  const group = page.locator('.whats-new__group').first();
  await expect(group.locator(`[data-plot-id="${P}"]`)).toBeVisible();
  const items = group.locator('.shop-history__item');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('Tester commented');
  await expect(items.nth(1)).toContainText('Posted MOTD: "Sale on now"');
  await expect(items.nth(2)).toContainText('ShopOwner edited');
  await expect(group.locator('time'), 'one time for entries made together').toHaveCount(1);
  await expectNoProblems(page);
  await page.context().close();
});

test('a long comment is cut with "more", which shows the rest', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/new');
  const comment = page.locator('.whats-new__comment').first();
  await expect(comment).not.toContainText('The end.');
  await comment.getByRole('button', { name: 'more' }).click();
  await expect(comment).toHaveText(LONG);
  await expect(comment, 'focus stays on the comment').toBeFocused();
  await page.context().close();
});

test('search, filters and the Show menu narrow the feed', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/new');
  await expect(page.locator(`.whats-new__group [data-plot-id="${P}"]`)).toHaveCount(1);
  await page.getByPlaceholder('Search shops, owners, comments...').fill('zzzz nothing matches');
  await expect(page.getByText('Nothing new at these shops in the last 90 days.')).toBeVisible();
  await page.getByPlaceholder('Search shops, owners, comments...').fill('');

  await page.getByRole('button', { name: 'Show' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Comments' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Comments' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.whats-new__comment')).toHaveCount(0);
  await expect(page.locator('.whats-new__group').first()).toContainText('Posted MOTD');
  await page.context().close();
});

test('a group\'s name opens the plot at its usual address, over the feed; closing goes back to it', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/new');
  await page.locator(`.whats-new__open[data-plot-id="${P}"]`).click();
  await expect(page, "the shop's one address").toHaveURL(new RegExp(`/plot/${P}$`));
  await expect(page.locator('dialog')).toBeVisible();
  await expect(page.locator('.whats-new__group').first(), 'the feed stays under the card').toBeAttached();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/new$/);
  await expectNoProblems(page);
  await page.context().close();
});

test('"Only starred shops" loads just their updates, all at once', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.addInitScript((id) => localStorage.setItem('starred-plots', JSON.stringify([id])), P);
  await page.goto('/new');
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('menuitem', { name: /Only starred shops/ }).click();
  const groups = page.locator('.whats-new__group');
  await expect(groups.first().locator(`[data-plot-id="${P}"]`), 'no Load more needed').toBeVisible();
  await expect(page.locator('.whats-new__group [data-plot-id]:not([data-plot-id="' + P + '"])')).toHaveCount(0);
  await expect(page.getByText("That's everything from the last 90 days.")).toBeVisible();
  await expectNoProblems(page);
  await page.context().close();
});
