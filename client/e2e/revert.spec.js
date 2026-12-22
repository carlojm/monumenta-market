// Revert from the Mod log (7.20): the move-before-edit mix-up, fixed from
// the log. Revert asks first, puts the page back, sends the suggestion back
// to Needs review, and the entry then says it was reverted.

import { expect, test } from '@playwright/test';
import { DESKTOP, edit, expectNoProblems, pageAs, readDb, serverForFile } from './helpers.js';

const server = serverForFile();
const current = (plot) => { const db = readDb(server); try { return db.prepare('SELECT * FROM shops WHERE plot_id = ? AND closed_at IS NULL').get(plot); } finally { db.close(); } };

test('revert an approved move from the Mod log; it goes back to Needs review', async ({ browser }) => {
  const as = server.as;
  const vacant = (await as(null).get('/api/plots')).body.find((p) => !p.shop).id;
  await edit(as, 'Tester', 'corridors-1', { description: 'Now sells cooked cod' });
  const move = (await as('Player2').post(`/api/plots/${vacant}/revisions`, { action: 'open', proposed: { owner: 'skelajon', tag_ids: [] } })).body.id;
  await as('ModTester').post(`/api/revisions/${move}/approve`, {});
  expect(current('corridors-1'), 'moved away').toBeUndefined();

  const page = await pageAs(browser, server, 'ModTester', DESKTOP);
  await page.goto('/admin');
  await page.locator('.admin-page__tabs').getByRole('button', { name: 'Mod log', exact: true }).click();
  const entry = page.locator('.modlog-entry').filter({ hasText: `#${move}` }).filter({ hasText: 'approved' });
  await entry.getByRole('button', { name: 'Revert' }).click();
  await expect(entry.getByText('Put back these changes? Later changes to unaffected fields will stay.')).toBeVisible();
  await expect(entry.getByRole('button', { name: 'Cancel' }), 'focus on the safe choice').toBeFocused();
  await entry.getByRole('button', { name: 'Cancel' }).click();
  await expect(entry.getByRole('button', { name: 'Revert' }), 'back on Revert').toBeFocused();

  await entry.getByRole('button', { name: 'Revert' }).click();
  await entry.getByRole('button', { name: 'Revert' }).click();
  const done = entry.getByText(/^Reverted by #\d+$/);
  await expect(done).toBeVisible();
  await expect(done, 'focus moves to it').toBeFocused();
  await expect(page.locator('.modlog-entry').first()).toContainText('The suggestion is back in Needs review');
  expect(current('corridors-1').owner, 'the shop is back').toBe('skelajon');
  await expect(page.locator('.admin-page__tabs').getByRole('button', { name: /Needs review/ })).toContainText('(2)');
  await expectNoProblems(page);
});

test('an older edit whose field changed since says so; reverting the newer one frees it', async ({ browser }) => {
  const first = (await edit(server.as, 'ModTester', 'lime-1', { palette: 'First' })).body.id;
  await edit(server.as, 'ModTester', 'lime-1', { palette: 'Second' });
  const page = await pageAs(browser, server, 'ModTester', DESKTOP);
  await page.goto('/admin');
  await page.locator('.admin-page__tabs').getByRole('button', { name: 'Mod log', exact: true }).click();
  const [newer, older] = [page.locator('.modlog-entry').nth(0), page.locator('.modlog-entry').nth(1)];
  await expect(older).toContainText('Appearance has changed since, so this can no longer be undone. Edit it instead.');
  await expect(older.getByRole('button', { name: 'Revert' })).toHaveCount(0);
  await newer.getByRole('button', { name: 'Revert' }).click();
  await newer.getByRole('button', { name: 'Revert' }).click();
  // The log reloads in place: the revert is now first, and the older edit can go.
  const firstEntry = page.locator('.modlog-entry').filter({ has: page.getByText(`#${first}`, { exact: true }) });
  await expect(firstEntry.getByRole('button', { name: 'Revert' })).toBeVisible();
  await expectNoProblems(page);
});

// 7.20b and c: Reopen a rejection, and undo a tag action, from the log.
test('Reopen a rejected suggestion, and retire a tag added by mistake, from the Mod log', async ({ browser }) => {
  const id = (await edit(server.as, 'Tester', 'lime-4', { palette: 'Too soon' })).body.id;
  await server.as('ModTester').post(`/api/revisions/${id}/reject`, {});
  await server.as('ModTester').post('/api/admin/tags', { kind: 'category', name: 'Oops Category' });
  const page = await pageAs(browser, server, 'ModTester', DESKTOP);
  await page.goto('/admin');
  await page.locator('.admin-page__tabs').getByRole('button', { name: 'Mod log', exact: true }).click();

  const rejected = page.locator('.modlog-entry').filter({ hasText: 'rejected' }).filter({ hasText: `#${id}` });
  await rejected.getByRole('button', { name: 'Reopen' }).click();
  await expect(rejected.getByText('Send this suggestion back to Needs review?')).toBeVisible();
  await rejected.getByRole('button', { name: 'Reopen' }).click();
  await expect(rejected.getByText(/^Reopened as #\d+$/)).toBeFocused();
  await expect(page.locator('.modlog-entry').first()).toContainText(`reopened Tester's rejected suggestion #${id}`);

  const added = page.locator('.modlog-entry').filter({ hasText: 'Added category "Oops Category"' });
  await added.getByRole('button', { name: 'Retire tag' }).click();
  await added.getByRole('button', { name: 'Retire tag' }).click();
  await expect(page.locator('.modlog-entry').first()).toContainText('Retired tag "Oops Category"');
  await expect(page.locator('.modlog-entry').first().getByRole('button', { name: 'Bring back' })).toBeVisible();
  await expectNoProblems(page);
});
