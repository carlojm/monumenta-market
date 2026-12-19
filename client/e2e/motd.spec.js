// A shop's MOTD (7.31) on the page and the card: the owner posts it (with a
// characters-left count), takes it down and posts it again; players only
// read it; a moderator removes it.

import { expect, test } from '@playwright/test';
import { PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();
const P = 'corridors-2'; // ShopOwner's

async function open(browser, name) {
  const page = await pageAs(browser, server, name, PHONE);
  await page.goto(`/plot/${P}`);
  const dialog = page.locator('dialog');
  await expect(dialog.locator('.plot-detail__meta')).toBeVisible();
  return { page, dialog, motd: dialog.locator('.shop-motd') };
}

test('the owner posts a MOTD; it shows on the page and the card', async ({ browser }) => {
  const { page, dialog, motd } = await open(browser, 'ShopOwner');
  const field = dialog.getByRole('textbox', { name: 'MOTD' });
  await field.fill('~*~ Holiday Sale! ~*~');
  await expect(motd.getByText('39 characters left')).toBeVisible();
  await expect(field).toHaveAttribute('maxlength', '60');
  await motd.getByRole('button', { name: 'Post' }).click();
  await expect(motd.locator('.shop-motd__text')).toHaveText('~*~ Holiday Sale! ~*~');
  await expect(motd.getByText('Expires in 7 days')).toBeVisible();
  await expect(field, 'cleared for the next one').toHaveValue('');
  await expect(dialog.locator('.plot-detail__status')).toContainText('just now');

  await page.keyboard.press('Escape');
  const card = page.locator('.plot-card', { has: page.locator(`[data-plot-id="${P}"]`) });
  await expect(card.locator('.plot-card__motd')).toHaveText('~*~ Holiday Sale! ~*~');
  await expectNoProblems(page);
  await page.context().close();
});

test('players read it, with no box', async ({ browser }) => {
  const { page, dialog, motd } = await open(browser, 'Tester');
  await expect(motd.locator('.shop-motd__text')).toHaveText('~*~ Holiday Sale! ~*~');
  await expect(dialog.getByRole('textbox', { name: 'MOTD' })).toHaveCount(0);
  await expect(motd.getByRole('button')).toHaveCount(0);
  await page.context().close();
});

test('taking it down keeps the text for Post again', async ({ browser }) => {
  const { page, dialog, motd } = await open(browser, 'ShopOwner');
  await motd.getByRole('button', { name: 'Take down' }).click();
  await expect(motd.locator('.shop-motd__text')).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: 'MOTD' }), 'focus moves to the box').toBeFocused();
  await expect(motd.locator('.shop-motd__old')).toHaveText('~*~ Holiday Sale! ~*~');
  await motd.getByRole('button', { name: 'Post again' }).click();
  await expect(motd.locator('.shop-motd__text')).toHaveText('~*~ Holiday Sale! ~*~');
  await expectNoProblems(page);
  await page.context().close();
});

test('a moderator removes it', async ({ browser }) => {
  const { page, motd } = await open(browser, 'ModTester');
  await motd.getByRole('button', { name: 'Remove' }).click();
  await expect(motd.locator('.shop-motd__text')).toHaveCount(0);
  await expect(motd.locator('.shop-motd__old'), 'the text goes too').toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});
