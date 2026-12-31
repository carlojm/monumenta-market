// The list's toolbar after the December tweaks: quick filters (7.6), zone
// groups and "is none of" (7.6), the Last update sort (7.7), the padlock
// (7.8), and the shops as cards (7.30).

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile, showAll } from './helpers.js';

const server = serverForFile();
const report = (plot, activity, lock) => server.as(null).post(`/api/plots/${plot}/report`, { activity, lock });
const ids = (page) => page.locator('.plot-card__open').evaluateAll((els) => els.map((el) => el.dataset.plotId));

test('quick filters: only active, only unlocked; listed first in the menu', async ({ browser }) => {
  await report('lime-1', 'active', 'unlocked');
  await report('lime-2', 'active', 'locked');
  await report('lime-4', 'inactive', 'unlocked');
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const rows = page.locator('.plot-card__open');
  await showAll(page);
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
  await page.goto('/market');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Zone' }).click();
  const popup = page.locator('.filters__popup');
  await popup.getByRole('button', { name: 'Any guild zone' }).click();
  await showAll(page);
  await expect(page.locator('.plot-card__open')).toHaveCount(24);
  await expect(page.locator('.filters__chip-label')).toHaveText('Zone: Any guild zone');
  await page.locator('.filters__chip-label').click(); // Show more closed the popup

  await popup.getByRole('button', { name: 'Is none of' }).click();
  await showAll(page);
  await expect(page.locator('.plot-card__open')).toHaveCount(144);
  await expect(page.locator('.filters__chip-label')).toHaveText('Zone: not Any guild zone');
  await expectNoProblems(page);
});

// Status (12/24): every activity and lock, vacant and not reported, with
// any / all / none like tags.
test('status filter: all of Active and Locked, and "is none of"', async ({ browser }) => {
  await report('cyan-3', 'active', 'locked');
  await report('cyan-4', 'active', 'unlocked');
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Status' }).click();
  const popup = page.locator('.filters__popup');
  // Every card, past the first batch when there are more.
  const allIds = async () => {
    await page.waitForTimeout(100);
    await showAll(page, { optional: true });
    return ids(page);
  };
  // Show more is outside the popup, so it closes it.
  const reopen = async () => { if (!(await popup.isVisible())) await page.locator('.filters__chip-label').click(); };
  await expect(popup.getByRole('button')).toHaveText(['Is any of', 'Is all of', 'Is none of', '', 'Active', 'Inactive', 'WIP',
    'Unclear', 'Unlocked', 'Locked', 'Vacant', 'Not reported']);
  await popup.getByRole('button', { name: 'Active', exact: true }).click();
  await popup.getByRole('button', { name: 'Locked', exact: true }).click();
  let shown = await allIds();
  expect(shown, 'any of: active or locked').toEqual(expect.arrayContaining(['cyan-3', 'cyan-4']));
  await reopen();
  await popup.getByRole('button', { name: 'Is all of' }).click();
  await expect(page.locator('.filters__chip-label')).toHaveText('Status: all of Active, Locked');
  shown = await allIds();
  expect(shown).toContain('cyan-3');
  expect(shown, 'active but unlocked').not.toContain('cyan-4');
  await reopen();
  await popup.getByRole('button', { name: 'Is none of' }).click();
  await expect(page.locator('.filters__chip-label')).toHaveText('Status: not Active, Locked');
  shown = await allIds();
  expect(shown).not.toContain('cyan-3');
  expect(shown).not.toContain('cyan-4');
  await expectNoProblems(page);
});

test('the default sort is Last update: a page edit or a report, whichever is newer', async ({ browser }) => {
  await report('cyan-1', 'active', 'unlocked');
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await expect(page.locator('.plot-card__open').first()).toHaveAttribute('data-plot-id', 'cyan-1');
  await page.locator('.toolbar__menu-wrap .toolbar__button').last().click();
  const sorts = page.getByRole('menuitemradio');
  await expect(sorts.first()).toHaveText('Last update');
  await expect(sorts.first()).toHaveAttribute('aria-checked', 'true');
  await expect(sorts.nth(1)).toHaveText('Last page edit');
  await expect(sorts.nth(2)).toHaveText('Last status update');
  // Lines between the groups (12/24): by time, by visits, by name or place.
  await expect(page.getByRole('menu').getByRole('separator')).toHaveCount(2);
  await expect(sorts).toHaveText(['Last update', 'Last page edit', 'Last status update', '24h visitors', '30d visits', 'Lifetime visits', 'Name',
    'Zone and plot']);
  // Zone and plot says where each one is.
  await sorts.last().click();
  await expect(page.locator('.plot-card').first().locator('.plot-card__status')).toContainText(/, plot \d+$/);
  await expectNoProblems(page);
});

test('Status shows a padlock and the activity; screen readers hear both', async ({ browser }) => {
  await report('cyan-2', 'active', 'locked');
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const row = page.locator('.plot-card', { has: page.locator('[data-plot-id="cyan-2"]') });
  const label = row.locator('.status-label');
  await expect(label.locator('svg')).toHaveClass(/lucide-lock(?!-open)/);
  await expect(label).toHaveText('Active, locked');
  await expect(label.locator('.visually-hidden'), '"locked" only for screen readers').toHaveText(', locked');
  await expectNoProblems(page);
});

test('cards: a guild\'s tag and shop name; a shop name over its owner; the owner alone', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await showAll(page);
  const card = (id) => page.locator('.plot-card', { has: page.locator(`[data-plot-id="${id}"]`) });
  await expect(card('eastguild-3').locator('.plot-card__open')).toHaveText('[TCL] Stonkco');
  await expect(card('eastguild-1').locator('.plot-card__open'), 'no shop name: the guild\'s').toHaveText('[FISH] The Aquarium');
  await expect(card('eastguild-1').locator('.plot-card__owner')).toHaveCount(0);
  await expect(card('corridors-6').locator('.plot-card__open')).toHaveText('BB2 of 3');
  await expect(card('corridors-6').locator('.plot-card__owner')).toHaveText('Llg286');
  await expect(card('corridors-1').locator('.plot-card__open')).toHaveText('skelajon');
  await expect(card('corridors-1').locator('.plot-card__owner')).toHaveCount(0);

  // One stop per shop for the keyboard, but a click anywhere on the card opens it.
  await expect(page.getByRole('list', { name: 'Shops' }).getByRole('button').first()).toHaveClass(/plot-card__open/);
  await card('corridors-6').scrollIntoViewIfNeeded();
  const status = await card('corridors-6').locator('.plot-card__status').boundingBox();
  await page.mouse.click(status.x + status.width / 2, status.y + status.height / 2);
  await expect(page).toHaveURL(/\/plot\/corridors-6$/);
  await expectNoProblems(page);
});

test('Show more: 15 rows of cards at a time; focus carries on; a new search starts again', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const rows = page.locator('.plot-card__open');
  await expect(rows.first()).toBeVisible();
  const columns = await page.locator('.plot-cards').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  const batch = 15 * columns;
  await expect(rows).toHaveCount(batch);
  const button = page.getByRole('button', { name: `Show more (${168 - batch} left)` });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(2 * batch);
  await expect(rows.nth(batch), 'focus on the first new card').toBeFocused();
  await showAll(page);
  await expect(rows).toHaveCount(168);
  await expect(page.getByRole('button', { name: /^Show more/ }), 'gone once everything shows').toHaveCount(0);

  // Opening a card moves the list under the map; it stays whole there.
  const id = await rows.nth(100).getAttribute('data-plot-id');
  await rows.nth(100).focus(); // the keyboard: a click could land mid-scroll in the pane
  await page.keyboard.press('Enter');
  await expect(page.locator('section.plot-detail__sheet--inline')).toBeVisible();
  await expect(page.locator('.app-main__map .plot-card__open')).toHaveCount(168);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator(`.app-main__list .plot-card__open[data-plot-id="${id}"]`), 'focus back on its card').toBeFocused();

  await page.getByRole('textbox', { name: 'Search shops' }).fill('slime');
  await expect(rows).toHaveCount(batch);
  await expectNoProblems(page);
});
