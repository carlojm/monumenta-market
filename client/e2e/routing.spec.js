// The addresses (12/29): the lander is the front door at /, the market is
// /market, and shop links stay short (/plot/:id), as does /new. The old
// /lander address goes to /. The lander's links open the market in the
// layout that fits (List for a search or What's new, Both for "map" and to
// open the market); that's for the visit only, so the player's own pick
// stays. The market's logo goes back to the lander.

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();
const pressed = (page) => page.getByRole('group', { name: 'Layout' }).locator('[aria-pressed="true"]');
const lander = (page) => page.locator('.lander');

test('/ is the lander, and the old /lander address goes there', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/');
  await expect(lander(page)).toBeVisible();
  await page.goto('/lander');
  await expect(page).toHaveURL(/\/$/);
  await expect(lander(page)).toBeVisible();
  await expectNoProblems(page);
});

test("the lander's search opens the market in List with the search", async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/');
  const box = page.getByRole('search').getByRole('searchbox');
  await box.fill('lime');
  await box.press('Enter');
  await expect(page).toHaveURL(/\/market$/);
  await expect(pressed(page)).toHaveText('List');
  await expect(page.getByPlaceholder('Search shops')).toHaveValue('lime');
  await expectNoProblems(page);
});

test('each lander link picks its layout for the visit, not for good', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  for (const [link, url, layout] of [
    [page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'market', exact: true }), /\/market$/, 'Both'],
    [page.getByRole('link', { name: 'Open the main view' }), /\/market$/, 'Both'],
    [page.getByRole('link', { name: 'Open the market' }), /\/market$/, 'Both'],
    [page.getByRole('link', { name: "What's new" }), /\/new$/, 'List'],
  ]) {
    await page.goto('/');
    await link.click();
    await expect(page).toHaveURL(url);
    await expect(pressed(page), `${layout} for this link`).toHaveText(layout);
  }
  // Nothing was saved: a fresh visit to the market opens in Both.
  await page.goto('/market');
  await expect(pressed(page)).toHaveText('Both');
  await expectNoProblems(page);
});

test("the market's logo goes back to the lander", async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await page.locator('.navbar__logo').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(lander(page)).toBeVisible();
  await expectNoProblems(page);
});
