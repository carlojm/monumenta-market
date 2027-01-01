// Admin → Tools → Mark old comments as outdated (1/1): the list, all ticked;
// untick one, confirm, and the rest are marked and leave the list.

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile, writeDb } from './helpers.js';

const server = serverForFile();

function addOldComments(bodies) {
  const db = writeDb(server);
  try {
    const shop = db.prepare("SELECT id FROM shops WHERE plot_id = 'corridors-1' AND closed_at IS NULL").get().id;
    const insert = db.prepare(`INSERT INTO comments (shop_id, author, body, status, created_at)
      VALUES (?, 'Old_Typer', ?, 'approved', datetime('now', '-2 years'))`);
    for (const body of bodies) insert.run(shop, body);
  } finally { db.close(); }
}

test('an admin marks the ticked old comments as outdated', async ({ browser }) => {
  addOldComments(['Old stock list A', 'Still right B', 'Old prices C']);
  const page = await pageAs(browser, server, 'AdminTester', DESKTOP);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByText('Mark old comments as outdated').click();

  const keep = page.getByRole('checkbox', { description: 'Still right B' });
  await expect(keep).toBeChecked();
  const count = await page.getByRole('checkbox').count();
  await keep.uncheck();
  await expect(page.getByText(`${count - 1} ticked`)).toBeVisible();

  await page.getByRole('button', { name: 'Mark ticked as outdated' }).click();
  await page.getByRole('button', { name: `Yes, mark ${count - 1} as outdated` }).click();
  await expect(page.getByText(`Marked ${count - 1} comments as outdated.`)).toBeVisible();
  await expect(page.getByRole('checkbox'), 'only the unticked one is left').toHaveCount(1);
  await expect(page.getByRole('checkbox', { description: 'Still right B' })).toBeVisible();
  await expectNoProblems(page);
  await page.context().close();
});
