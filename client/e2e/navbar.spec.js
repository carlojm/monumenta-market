// The navbar's account button (12/21): the player's face in place of the
// person icon once the server has it, and the name dropped (never cut off
// with "…") when there isn't room.

import { expect, test } from '@playwright/test';
import { DESKTOP, expectNoProblems, pageAs, serverForFile, writeDb } from './helpers.js';

const server = serverForFile();
// A 1x1 PNG, standing in for a face from the head check.
const FACE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('the face replaces the icon; the name goes when it would be cut off, and comes back with room', async ({ browser }) => {
  const db = writeDb(server);
  db.prepare("UPDATE accounts SET head_url = ?, head_checked_at = CURRENT_TIMESTAMP WHERE name = 'AdminTester'").run(FACE);
  db.close();
  const page = await pageAs(browser, server, 'AdminTester', DESKTOP);
  await page.goto('/about');
  const button = page.getByRole('link', { name: 'Account: AdminTester' });
  await expect(button.locator('img.navbar__head')).toHaveAttribute('src', FACE);
  await expect(button.locator('svg.lucide-user'), 'no person icon').toHaveCount(0);
  await expect(button.getByText('AdminTester')).toBeVisible();

  await page.setViewportSize({ width: 300, height: 700 });
  await expect(button).toHaveClass(/navbar__account--compact/);
  await expect(button.getByText('AdminTester'), 'gone, not cut off').toBeHidden();
  await expect(button, 'still named for screen readers').toHaveAccessibleName('Account: AdminTester');

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(button.getByText('AdminTester'), 'back with room').toBeVisible();
  await expectNoProblems(page);
  await page.context().close();
});

test('without a face yet: the person icon', async ({ browser }) => {
  const page = await pageAs(browser, server, 'Tester', DESKTOP);
  await page.goto('/about');
  const button = page.getByRole('link', { name: 'Account: Tester' });
  await expect(button.locator('svg.lucide-user')).toBeVisible();
  await expect(button.locator('img')).toHaveCount(0);
  await page.context().close();
});
