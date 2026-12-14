// The list's toolbar after the December tweaks: quick filters (7.6), zone
// groups and "is none of" (7.6), the Last update sort (7.7), and the padlock
// in the Status column (7.8).

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();
const report = (plot, activity, lock) => server.as(null).post(`/api/plots/${plot}/report`, { activity, lock });
const ids = (page) => page.locator('.plot-table__open').evaluateAll((els) => els.map((el) => el.dataset.plotId));

test('quick filters: only active, only unlocked; listed first in the menu', async ({ browser }) => {
  await report('lime-1', 'active', 'unlocked');
  await report('lime-2', 'active', 'locked');
  await report('lime-4', 'inactive', 'unlocked');
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/');
  const rows = page.locator('.plot-table__open');
  await expect(rows).toHaveCount(168);

  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const quick = page.getByRole('menuitem').filter({ hasText: /^Only|^Hide/ });
  await expect(quick).toHaveText(['Only active shops', 'Only unlocked shops', 'Hide vacant plots', 'Only starred shops']);
  await page.getByRole('menuitem', { name: 'Only active shops' }).click();
  let shown = await ids(page);
  expect(shown).toContain('lime-1');
  expect(shown).toContain('lime-2');
  expect(shown, 'inactive left out').not.toContain('lime-4');

  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Only unlocked shops' }).click();
  shown = await ids(page);
  expect(shown).toContain('lime-1');
  expect(shown, 'locked left out').not.toContain('lime-2');
  await expect(page.locator('.filters__chip-label')).toHaveText(['Only active shops', 'Only unlocked shops']);
  await expectNoProblems(page);
});

test('zone filter: any guild zone, and "is none of"', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Zone' }).click();
  const popup = page.locator('.filters__popup');
  await popup.getByRole('button', { name: 'Any guild zone' }).click();
  await expect(page.locator('.plot-table__open')).toHaveCount(24);
  await expect(page.locator('.filters__chip-label')).toHaveText('Zone: Any guild zone');

  await popup.getByRole('button', { name: 'Is none of' }).click();
  await expect(page.locator('.plot-table__open')).toHaveCount(144);
  await expect(page.locator('.filters__chip-label')).toHaveText('Zone: not Any guild zone');
  await expectNoProblems(page);
});

test('the default sort is Last update: a page edit or a report, whichever is newer', async ({ browser }) => {
  await report('cyan-1', 'active', 'unlocked');
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/');
  await expect(page.locator('.plot-table__open').first()).toHaveAttribute('data-plot-id', 'cyan-1');
  await page.locator('.toolbar__menu-wrap .toolbar__button').last().click();
  const sorts = page.getByRole('menuitemradio');
  await expect(sorts.first()).toHaveText('Last update');
  await expect(sorts.first()).toHaveAttribute('aria-checked', 'true');
  await expect(sorts.nth(1)).toHaveText('Last page edit');
  await expect(sorts.nth(2)).toHaveText('Last status update');
  await expectNoProblems(page);
});

test('Status shows a padlock and the activity; screen readers hear both', async ({ browser }) => {
  await report('cyan-2', 'active', 'locked');
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/');
  const row = page.locator('tr', { has: page.locator('[data-plot-id="cyan-2"]') });
  const label = row.locator('.status-label');
  await expect(label.locator('svg')).toHaveClass(/lucide-lock(?!-open)/);
  await expect(label).toHaveText('Active, locked');
  await expect(label.locator('.visually-hidden'), '"locked" only for screen readers').toHaveText(', locked');
  await expectNoProblems(page);
});
