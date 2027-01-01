// The About page (4.1), reached from the navbar on every page, and the
// site footer at the bottom of every page (on desktop's map view, just
// below the panes).

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();

for (const [size, options] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  test(`the navbar links to About (${size})`, async ({ browser }) => {
    const page = await pageAs(browser, server, null, options);
    await page.goto('/market');
    await page.locator('.navbar').getByRole('link', { name: 'info' }).click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole('heading', { level: 2, name: 'About' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Link a new account' })).toHaveAttribute('href', '/account?tab=link');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'no sideways scroll').toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/about-${size}.png`, fullPage: true });
    await expectNoProblems(page);
  });
}

test('every page ends with the footer', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  for (const path of ['/market', '/new']) {
    await page.goto(path);
    const footer = page.getByRole('contentinfo');
    await expect(footer, path).toContainText('This is a fan project not affiliated with Team Monumenta, Mojang or Minecraft.');
    await expect(footer.getByRole('link', { name: 'Become a Supporter' })).toHaveAttribute('href', '/about#support');
    const also = footer.getByRole('list', { name: 'Also see:' });
    await expect(also.getByRole('link')).toHaveText(['Spare the Sympathy', 'Oh the Misery (old)', 'Tovle']);
    await expect(also.getByRole('link', { name: 'Tovle' })).toHaveAttribute('href', 'https://tovle.net');
    const [pageHeight, footerEnd] = await page.evaluate(() => {
      const footer = document.querySelector('.site-footer');
      return [document.documentElement.scrollHeight, footer.offsetTop + footer.offsetHeight];
    });
    expect(footerEnd, `${path}: the footer is the end of the page`).toBe(pageHeight);
  }
  await page.getByRole('contentinfo').getByRole('link', { name: 'About' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('contentinfo'), 'a page-level footer').toBeVisible();
  await page.goto('/account');
  await expect(page.getByRole('contentinfo')).toBeVisible();
  await page.context().close();
});

for (const [size, options] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  test(`"Become a Supporter" lands on Support, with the Ko-fi button; the tips fold away (${size})`, async ({ browser }) => {
    const page = await pageAs(browser, server, null, options);
    await page.goto('/market');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Become a Supporter' }).click();
    await expect(page).toHaveURL(/\/about#support$/);
    const support = page.getByRole('heading', { level: 3, name: 'Support' });
    await expect(support).toBeInViewport();
    const kofi = page.getByRole('link', { name: 'Support me on Ko-fi' });
    await expect(kofi).toHaveAttribute('href', 'https://ko-fi.com/carlojm');
    const box = await kofi.boundingBox();
    expect(box.height, 'a big enough tap target').toBeGreaterThanOrEqual(44);

    // The two tip sections: closed, headings still in the outline; a click opens one.
    for (const name of ['Tips for finding shops', 'Tips for keeping it current']) {
      await expect(page.getByRole('heading', { level: 3, name })).toBeAttached();
    }
    const search = page.getByText('will match shop descriptions');
    await expect(search).toBeHidden();
    await page.getByText('Tips for finding shops').click();
    await expect(search).toBeVisible();
    await expectNoProblems(page);
    await page.context().close();
  });
}

for (const [size, options] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  test(`Terms and Privacy, from the footer and About (${size})`, async ({ browser }) => {
    const page = await pageAs(browser, server, null, options);
    await page.goto('/about');
    await expect(page.getByRole('main').getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
    await expect(page.getByRole('main').getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
    for (const [link, heading, path] of [['Terms', 'Terms of Service', '/terms'], ['Privacy', 'Privacy policy', '/privacy']]) {
      await page.getByRole('contentinfo').getByRole('link', { name: link, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 2, name: heading })).toBeVisible();
      await expect(main.getByText(/^Last updated: /)).toBeVisible();
      await expect(main.getByRole('link', { name: 'CC BY 4.0' }), 'the license credit').toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
      await expect(main.getByRole('link', { name: 'Report a problem' }).first()).toHaveAttribute('href', '/report');
      await expect(main, 'the age line').toContainText('13');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, 'no sideways scroll').toBeLessThanOrEqual(0);
      await page.screenshot({ path: `test-results/${link.toLowerCase()}-${size}.png`, fullPage: true });
      await expectNoProblems(page);
    }
    await page.context().close();
  });
}
