// Weekly update (12/21): a shop field (locks / does not lock / unknown), a
// quiet line under the card's status, and a warning before a locked or
// inactive report in the 24 hours after the update (Wednesdays 11pm Eastern).

import { expect, test } from '@playwright/test';
import { DESKTOP, edit, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();
// Wednesday 23 December 2026, 11pm Eastern (EST) is 04:00 UTC on the 24th.
const SIX_HOURS_AFTER = new Date('2026-12-24T10:30:00Z');
const TWO_DAYS_AFTER = new Date('2026-12-26T10:30:00Z');

async function openCard(browser, name, plot, when) {
  const page = await pageAs(browser, server, name, DESKTOP);
  await page.clock.setFixedTime(when);
  await page.goto(`/plot/${plot}`);
  const card = page.locator('section.plot-detail__sheet').first();
  await expect(card).toBeVisible();
  return { page, card };
}

let locks, unknown;
test.beforeAll(async () => {
  const plots = (await server.as(null).get('/api/plots')).body.filter((p) => p.shop && p.id.startsWith('lime-'));
  [locks, unknown] = [plots[0].id, plots[1].id];
  expect((await edit(server.as, 'ModTester', locks, { weekly_lock: 'yes' })).status).toBe(201);
});

test('a shop that locks: the line says when the update was, and Locked brings a warning', async ({ browser }) => {
  const { page, card } = await openCard(browser, null, locks, SIX_HOURS_AFTER);
  await expect(card.locator('.plot-detail__weekly')).toHaveText('Locks on weekly update, which was 6h ago');
  const warning = card.locator('.plot-detail__weekly-warning');
  await expect(warning).toHaveCount(0);
  await card.getByRole('button', { name: 'Locked', exact: true }).click();
  await expect(warning).toHaveText('This shop locks on weekly update, which was 6h ago. We recommend coming back a bit later before marking it locked or inactive.');
  await card.locator('.plot-detail__status').screenshot({ path: 'test-results/weekly-warning.png' });
  const report = card.locator('.plot-detail__submit');
  await expect(report, 'the Report button points to it').toHaveAttribute('aria-describedby', await warning.getAttribute('id'));
  await card.getByRole('button', { name: 'Unlocked', exact: true }).click();
  await expect(warning, 'unlocked: no warning').toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});

test('unknown: no line, and its own warning for inactive', async ({ browser }) => {
  const { page, card } = await openCard(browser, null, unknown, SIX_HOURS_AFTER);
  await expect(card.locator('.plot-detail__weekly')).toHaveCount(0);
  await card.getByRole('button', { name: 'Inactive', exact: true }).click();
  await expect(card.locator('.plot-detail__weekly-warning')).toHaveText('Weekly update was 6h ago, and many shops lock for a day after it. We recommend coming back a bit later before marking this shop locked or inactive.');
  await page.context().close();
});

test('after the 24 hours: just the line, and no warning', async ({ browser }) => {
  const { page, card } = await openCard(browser, null, locks, TWO_DAYS_AFTER);
  await expect(card.locator('.plot-detail__weekly')).toHaveText('Locks on weekly update');
  await card.getByRole('button', { name: 'Locked', exact: true }).click();
  await expect(card.locator('.plot-detail__weekly-warning')).toHaveCount(0);
  await page.context().close();
});

test('the edit form: three choices; "does not lock" shows its line and never warns', async ({ browser }) => {
  const { page, card } = await openCard(browser, 'ModTester', unknown, SIX_HOURS_AFTER);
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  await card.locator('.shop-edit__choice').first().click(); // "Edit <shop>" (7.9)
  const group = card.getByRole('radiogroup', { name: 'Weekly update' });
  await expect(group.getByRole('radio')).toHaveCount(3);
  await expect(group.getByRole('radio', { name: 'Unknown' })).toBeChecked();
  // Each radio sits just before its words, at the start of the line.
  for (const radio of await group.getByRole('radio').all()) {
    const box = await radio.boundingBox();
    expect(box.width, 'not stretched').toBeLessThan(30);
    expect(box.x - (await group.boundingBox()).x, 'at the start').toBeLessThan(10);
  }
  await group.screenshot({ path: 'test-results/weekly-radios.png' });
  await group.getByRole('radio', { name: 'This shop does not lock on weekly update' }).check();
  await card.getByRole('button', { name: 'Force edit' }).click();
  await expect(card.locator('.plot-detail__weekly')).toHaveText("Doesn't lock on weekly update");
  await card.getByRole('button', { name: 'Locked', exact: true }).click();
  await expect(card.locator('.plot-detail__weekly-warning')).toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});
