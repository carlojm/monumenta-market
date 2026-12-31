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
  await page.goto('/market');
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
  await expect(items.nth(1)).toContainText('ShopOwner posted a MOTD');
  await expect(items.nth(1).locator('q')).toHaveText('Sale on now');
  await expect(items.nth(2)).toContainText('ShopOwner edited');
  await expect(group.locator('time'), 'one time for entries made together').toHaveCount(1);
  await expect(items.locator('.shop-history__icon svg'), 'each row has its icon').toHaveCount(3);
  await expect(items.nth(2).locator('.revision-changes__list'), 'the change itself, not folded').toContainText('Fresh stock');
  await expect(group.getByText('Show changes')).toHaveCount(0);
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
  await page.getByPlaceholder('Search shops').fill('zzzz nothing matches');
  await expect(page.getByText('Nothing new at these shops in the last 90 days.')).toBeVisible();
  await page.getByPlaceholder('Search shops').fill('');

  await page.getByRole('button', { name: 'Show' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Comments' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Comments' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.whats-new__comment')).toHaveCount(0);
  await expect(page.locator('.whats-new__group').first()).toContainText('posted a MOTD');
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

test('one person\'s same edit at 5 or more shops is one item, with the shops folded', async ({ browser }) => {
  const all = (await server.as(null).get('/api/plots')).body;
  const plots = all.filter((p) => p.shop && ![P, 'corridors-1'].includes(p.id)).slice(0, 5).map((p) => p.id);
  for (const plot of plots) {
    const r = await edit(server.as, 'ModTester', plot, { palette: 'Tidied' }, { summary: 'Same fix everywhere' });
    expect(r.status, plot).toBe(201);
  }
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/new');
  const bulk = page.locator('.whats-new__group--bulk');
  await expect(bulk).toHaveCount(1);
  await expect(bulk).toContainText('ModTester edited');
  await expect(bulk).toContainText('at 5 shops');
  await expect(bulk).toContainText('“Same fix everywhere”');
  for (const plot of plots) await expect(page.locator(`.whats-new__open[data-plot-id="${plot}"]`), 'no group of its own').toHaveCount(0);
  await bulk.getByText('Show shops').click();
  await expect(bulk.locator('.whats-new__shop')).toHaveCount(5);
  await bulk.locator('.whats-new__shop').first().click();
  await expect(page).toHaveURL(new RegExp(`/plot/(${plots.join('|')})$`));
  await expectNoProblems(page);
  await page.context().close();
});

test('a long change is cut to a few lines, and "more" shows the rest', async ({ browser }) => {
  const long = Array.from({ length: 20 }, (_, i) => `Line ${i + 1} of the new stock list`).join('\n');
  expect((await edit(server.as, 'ShopOwner', P, { stock: long })).status).toBe(201);
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/new');
  // The change with the long list (the last test's bulk edit can share its
  // second, so it isn't always the first group).
  const row = page.locator('.whats-new__group .shop-history__item', { hasText: 'Line 20 of the new stock list' }).first();
  const more = row.getByRole('button', { name: 'more' });
  await expect(more).toBeVisible();
  const clamp = row.locator('.clamp');
  expect(await clamp.evaluate((el) => el.scrollHeight > el.clientHeight + 20), 'cut off').toBe(true);
  await more.click();
  await expect(more).toHaveCount(0);
  await expect(row.locator('.clamp'), 'focus moves to the changes').toBeFocused();
  await expectNoProblems(page);
  await page.context().close();
});

test('desktop: What\'s new scrolls with the page, the footer at its end', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/new');
  await expect(page.locator('.whats-new__group').first()).toBeVisible();
  const [pageHeight, footerEnd] = await page.evaluate(() => {
    const footer = document.querySelector('.site-footer');
    return [document.documentElement.scrollHeight, footer.offsetTop + footer.offsetHeight];
  });
  expect(footerEnd).toBe(pageHeight);
  await page.context().close();
});
