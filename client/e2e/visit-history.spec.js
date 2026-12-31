// Visit history on the account page (12/31): a checkbox that turns it off
// and on, saved on the server; the delete form offers to delete it too,
// only while it's on.

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();

test('turning visit history off and on; the delete form offers it only while on', async ({ browser }) => {
  const page = await pageAs(browser, server, 'Tester', DESKTOP);
  await page.goto('/account');
  const record = page.getByRole('checkbox', { name: 'Record my visits to the market' });
  await expect(record).toBeChecked();
  await expect(record).toHaveAccessibleDescription('Turning this off deletes your visit history and stops future recording.');

  await page.getByRole('button', { name: 'Delete my account…' }).click();
  const alsoDelete = page.getByRole('checkbox', { name: 'Also delete my visit history and stop recording my visits' });
  await expect(alsoDelete).not.toBeChecked();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await record.uncheck();
  await expect(record).not.toBeChecked();
  await expect(record).toBeEnabled(); // saved
  await page.reload();
  await expect(record).not.toBeChecked();
  await page.getByRole('button', { name: 'Delete my account…' }).click();
  await expect(alsoDelete, 'nothing to delete').toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await record.check();
  await expect(record).toBeEnabled();
  await page.reload();
  await expect(record).toBeChecked();
  await expectNoProblems(page);
});
