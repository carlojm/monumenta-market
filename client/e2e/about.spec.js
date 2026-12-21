// The About page (4.1), reached from the navbar on every page, and the
// site footer: at the end of the list (inside its scroll area on desktop)
// and at the bottom of the other pages.

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();

for (const [size, options] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  test(`the navbar links to About (${size})`, async ({ browser }) => {
    const page = await pageAs(browser, server, null, options);
    await page.goto('/');
    await page.locator('.navbar').getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole('heading', { level: 2, name: 'About' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Link a new account' })).toHaveAttribute('href', '/account?tab=link');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'no sideways scroll').toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/about-${size}.png`, fullPage: true });
    await expectNoProblems(page);
  });
}

test('the footer ends the list on desktop, inside its scroll area, and ends the other pages', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  for (const path of ['/', '/new']) {
    await page.goto(path);
    const footer = page.locator('.app-main__rows > footer');
    await expect(footer, path).toContainText('This is a fan project not affiliated with Team Monumenta, Mojang or Minecraft.');
    await expect(footer.getByRole('link', { name: 'Ko-fi' })).toHaveAttribute('href', 'https://ko-fi.com/carlojm');
    await expect(footer.getByRole('link', { name: 'tovle.net' })).toHaveAttribute('href', 'https://tovle.net');
    const [pageHeight, windowHeight] = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
    expect(pageHeight, `${path}: still only the list scrolls`).toBe(windowHeight);
  }
  await page.locator('footer').getByRole('link', { name: 'About' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('contentinfo'), 'a page-level footer').toBeVisible();
  await page.goto('/account');
  await expect(page.getByRole('contentinfo')).toBeVisible();
  await page.context().close();
});
