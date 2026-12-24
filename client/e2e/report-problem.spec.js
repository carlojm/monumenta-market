// Report a problem (12/23): from the footer, anonymous, an optional shop and
// email; staff see it in Admin → Problems (only admins see the email);
// Resolved folds it away and clears the email.

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();
const HINT = 'Only add an email if you would like a reply, for example to a copyright notice. This is only seen by the admin and is deleted when the report is resolved.';

test('sending one from the footer, on a phone', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/about');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Report a problem' }).click();
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Report a problem' })).toBeVisible();

  const message = page.getByRole('textbox', { name: "What's the problem?" });
  const shop = page.getByRole('combobox', { name: 'Shop (optional)' });
  const email = page.getByRole('textbox', { name: 'Email (optional)' });
  await expect(email).toHaveAccessibleDescription(HINT);

  await message.fill('That screenshot is mine');
  await shop.fill('somewhere made up');
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('alert')).toHaveText('Pick a shop from the list, or leave this empty.');

  await shop.fill('skelajon (corridors-1)');
  await email.fill('me@example.com');
  await page.getByRole('button', { name: 'Send report' }).click();
  const thanks = page.getByText('Thanks for the report.', { exact: true });
  await expect(thanks).toBeFocused();
  await expect(message, 'the form clears').toHaveValue('');
  await expect(email).toHaveValue('');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'no sideways scroll').toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/report-phone.png', fullPage: true });
  await expectNoProblems(page);
});

test('staff: moderators see that there is an email; admins see it; Resolved folds it', async ({ browser }) => {
  await server.as(null).post('/api/problems', { message: 'Map is off by one' });

  const mod = await pageAs(browser, server, 'ModTester', DESKTOP);
  await mod.goto('/admin');
  await expect(mod.getByRole('button', { name: 'Problems (2)' })).toBeVisible();
  await mod.getByRole('button', { name: /^Problems/ }).click();
  const mine = mod.locator('.admin-problems li').filter({ hasText: 'That screenshot is mine' });
  await expect(mine).toContainText('Email given (admins only)');
  await expect(mine).not.toContainText('me@example.com');
  await expect(mine.getByRole('link')).toHaveAttribute('href', '/plot/corridors-1');
  await mod.context().close();

  const admin = await pageAs(browser, server, 'AdminTester', DESKTOP);
  await admin.goto('/admin');
  await admin.getByRole('button', { name: /^Problems/ }).click();
  const item = admin.locator('.admin-problems > ul li').filter({ hasText: 'That screenshot is mine' });
  await expect(item).toContainText('me@example.com');
  await item.getByRole('button', { name: 'Resolved' }).click();
  await expect(admin.getByRole('button', { name: 'Problems (1)' })).toBeVisible();
  const fold = admin.locator('.admin-problems__resolved');
  await expect(fold.locator('summary')).toHaveText('Resolved (1)');
  await fold.locator('summary').click();
  const done = fold.locator('li').filter({ hasText: 'That screenshot is mine' });
  await expect(done, 'the email is gone').not.toContainText('me@example.com');
  await done.getByRole('button', { name: 'Not resolved' }).click();
  await expect(admin.getByRole('button', { name: 'Problems (2)' })).toBeVisible();
  await expectNoProblems(admin);
});
