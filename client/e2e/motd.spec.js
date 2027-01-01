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
  await expect(dialog.locator('.plot-detail__meta').first()).toBeVisible();
  return { page, dialog, motd: dialog.locator('.shop-motd') };
}

const HELP = "Owners/Maintainers can post a Message of the Day. This will expire after 7 days. Don't say anything crass! This is only for promoting your shop.";

test('the owner posts a MOTD from the row; it shows on the page and the card', async ({ browser }) => {
  const { page, dialog, motd } = await open(browser, 'ShopOwner');
  await motd.getByRole('button', { name: 'Post a MOTD' }).click();
  const field = dialog.getByRole('textbox', { name: 'MOTD' });
  await expect(field).toBeFocused();
  await field.fill('~*~ Holiday Sale! ~*~');
  await expect(motd.locator('.shop-motd__help')).toHaveText(`${HELP} 19 characters remaining`);
  await expect(field).toHaveAttribute('maxlength', '40');
  await field.press('Enter');
  await expect(motd.locator('.shop-motd__text')).toHaveText('~*~ Holiday Sale! ~*~');
  await expect(field, 'posting closes the editor').toHaveCount(0);
  await expect(motd.getByRole('button', { name: 'Edit MOTD' }), 'focus back on the pencil').toBeFocused();
  await expect(dialog.locator('.plot-detail__status')).toContainText('just now');

  await page.keyboard.press('Escape');
  const card = page.locator('.plot-card', { has: page.locator(`[data-plot-id="${P}"]`) });
  // On the list card (1/1): after a megaphone, no quotes, no time.
  await expect(card.locator('.plot-card__motd')).toHaveText('~*~ Holiday Sale! ~*~');
  await expect(card.locator('.plot-card__motd .plot-card__motd-icon')).toHaveAttribute('aria-hidden', 'true');
  await expect(card.locator('.plot-card__motd .plot-card__age')).toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});

test('players read it, with no pencil', async ({ browser }) => {
  const { page, motd } = await open(browser, 'Tester');
  await expect(motd.locator('.shop-motd__text')).toHaveText('~*~ Holiday Sale! ~*~');
  await expect(motd.getByRole('button')).toHaveCount(0);
  await page.context().close();
});

test('Esc closes only the editor; taking it down keeps the text for Post again', async ({ browser }) => {
  const { page, dialog, motd } = await open(browser, 'ShopOwner');
  await motd.getByRole('button', { name: 'Edit MOTD' }).click();
  await expect(motd.getByText('Expires in 7 days')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog, 'the page stays open').toBeVisible();
  await expect(motd.getByRole('button', { name: 'Edit MOTD' })).toBeFocused();

  await motd.getByRole('button', { name: 'Edit MOTD' }).click();
  await motd.getByRole('button', { name: 'Take down' }).click();
  await expect(motd.locator('.shop-motd__text')).toHaveCount(0);
  await expect(motd.getByRole('button', { name: 'Post a MOTD' })).toBeFocused();
  await motd.getByRole('button', { name: 'Post a MOTD' }).click();
  await expect(motd.locator('.shop-motd__old')).toHaveText('~*~ Holiday Sale! ~*~');
  await motd.getByRole('button', { name: 'Post again' }).click();
  await expect(motd.locator('.shop-motd__text')).toHaveText('~*~ Holiday Sale! ~*~');
  await expectNoProblems(page);
  await page.context().close();
});

test('a moderator removes it', async ({ browser }) => {
  const { page, motd } = await open(browser, 'ModTester');
  await motd.getByRole('button', { name: 'Edit MOTD' }).click();
  await motd.getByRole('button', { name: 'Remove' }).click();
  await expect(motd.locator('.shop-motd__text')).toHaveCount(0);
  await motd.getByRole('button', { name: 'Post a MOTD' }).click();
  await expect(motd.locator('.shop-motd__old'), 'the text goes too').toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});
