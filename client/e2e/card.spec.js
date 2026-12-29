// The shop card (3.0a): a real modal dialog on phones, focus handling,
// announcements, tap targets, scrolling; an inline panel on desktop.

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();
const focusedInfo = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return { tag: a?.tagName, text: a?.textContent?.trim().slice(0, 40), inDialog: !!a?.closest('dialog'), plotId: a?.dataset?.plotId ?? null };
});
let page, firstRow, firstId, dialog;
const closed = () => expect(page.locator('dialog')).toHaveCount(0);
const path = () => new URL(page.url()).pathname;

test('phone: the card is a modal dialog that keeps focus inside', async ({ browser }) => {
  page = await pageAs(browser, server, 'Tester', PHONE);
  await page.goto('/market');
  firstRow = page.locator('.plot-card__open').first();
  firstId = await firstRow.getAttribute('data-plot-id');
  const firstName = (await firstRow.textContent()).trim();
  await firstRow.focus();
  await page.keyboard.press('Enter');
  // The card says "[TAG] Name" for a guild; the page's title is the name.
  dialog = page.getByRole('dialog', { name: firstName.replace(/^\[[^\]]+\] /, '') });
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('dialog').matches(':modal')), 'modal').toBe(true);
  expect((await focusedInfo(page)).inDialog, 'focus moved inside').toBe(true);
  expect(await page.evaluate(() => document.activeElement === document.querySelector('dialog')),
    'on the card itself, not a button that would show a focus ring').toBe(true);
  // Past the last button, Tab goes to the browser's own toolbar (activeElement
  // = body); it must never land on the page behind.
  let leaked = null;
  let cycled = false;
  for (let i = 0; i < 60 && !leaked; i++) {
    await page.keyboard.press('Tab');
    const info = await focusedInfo(page);
    if (info.tag === 'BODY') cycled = true;
    else if (!info.inDialog) leaked = info;
  }
  expect(leaked, 'Tab never reaches the page behind').toBeNull();
  expect(cycled, 'Tab does reach past the end and back').toBe(true);
});

test('phone: every way of closing it', async () => {
  await page.keyboard.press('Escape');
  await closed();
  expect(path()).toBe('/market');
  expect((await focusedInfo(page)).plotId, 'focus returns to the row').toBe(firstId);

  await firstRow.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(195, 20); // the dimmed page above the sheet
  await closed();

  await firstRow.click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await closed();
  expect((await focusedInfo(page)).plotId, 'Back returns focus to the row').toBe(firstId);

  await firstRow.click();
  await expect(dialog).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await closed();
  expect(path()).toBe('/market');
});

test('phone: comments, reports and announcements', async () => {
  await firstRow.click();
  const box = dialog.getByLabel(/Add a comment/);
  await expect(box, 'a real label').toHaveCount(1);
  await box.fill('Testing the card');
  await dialog.getByRole('button', { name: 'Post comment' }).click();
  await expect(page.locator('[role=status]').first()).toContainText('Comment posted');
  await dialog.getByRole('button', { name: 'Delete' }).first().click();
  expect((await focusedInfo(page)).text, 'Delete: focus on the safe Cancel').toBe('Cancel');
  await page.keyboard.press('Enter');
  expect((await focusedInfo(page)).text, 'Cancel: back on Delete').toBe('Delete');
  await dialog.getByRole('button', { name: 'Delete' }).first().click();
  await dialog.getByRole('button', { name: 'Yes' }).click();
  await expect(page.locator('[role=status]').first()).toContainText('Comment deleted');
  expect((await focusedInfo(page)).text, 'focus on the Comments heading').toBe('Comments');

  const activity = dialog.getByRole('group', { name: 'Activity' }).getByRole('button');
  await expect(activity, 'no Vacant chip (12/22)').toHaveText(['Active', 'Inactive', 'WIP', 'Unclear']);
  const tops = await activity.evaluateAll((bs) => new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top))).size);
  expect(tops, 'one row of activity chips').toBe(1);
  await expect(dialog.locator('.plot-detail__meta--status dt'), 'Status sits between lines').toHaveText(['Status']);
  await expect(dialog.locator('.plot-detail__meta dd').filter({ hasText: / at -?\d+, -?\d+$/ }), 'Plot and coords in one row').toHaveCount(1);
  await activity.first().click();
  await dialog.getByRole('button', { name: 'Locked', exact: true }).click();
  await dialog.locator('.plot-detail__submit').click();
  await expect(page.locator('[role=status]').first()).toContainText('Report sent');

  await page.route('**/api/plots/*/comments', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Test failure"}' }));
  await box.fill('will fail');
  await dialog.getByRole('button', { name: 'Post comment' }).click();
  await expect(dialog.getByRole('alert'), 'a failed post is read out').toContainText('Test failure');
  await page.unroute('**/api/plots/*/comments');
  const before = await box.evaluate((el) => el.offsetHeight);
  await box.fill('line\n'.repeat(12));
  expect(await box.evaluate((el) => el.offsetHeight), 'the comment box grows').toBeGreaterThan(before);
});

test('phone: tap targets', async () => {
  const small = await page.evaluate(() => [...document.querySelectorAll('dialog button, dialog summary, dialog a')]
    .filter((el) => el.offsetParent !== null)
    .map((el) => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 24), h: r.height, w: r.width, inText: el.tagName === 'A' && !!el.closest('p') }; })
    .filter((t) => !t.inText && (t.h < 24 || t.w < 24)));
  expect(small, 'everything at least 24px').toEqual([]);
  const touch = await page.evaluate(() => [...document.querySelectorAll('dialog .plot-detail__chips button, dialog .plot-detail__comment-actions button, dialog .tag-chip--add, dialog summary')]
    .filter((el) => el.offsetParent !== null)
    // The tap area: the button, or its invisible margin (a ::after) when it looks slimmer (12/21).
    .map((el) => Math.round(Math.max(el.getBoundingClientRect().height, parseFloat(getComputedStyle(el, '::after').height) || 0))));
  expect(touch.length > 0 && touch.every((h) => h >= 36), `chips, votes, + and toggles tap at 36px: ${touch}`).toBe(true);
  // A tap just above a slim button's edge still lands on it (the report
  // chips have the same margin; they're gone here, after the report above).
  const chip = page.locator('dialog .plot-detail__comment-actions button').first();
  const hit = await chip.evaluate((el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.top - 3) === el; });
  expect(hit, 'the tap area reaches past its edge').toBe(true);
  await expectNoProblems(page, { statuses: [500] }); // the failed post above, on purpose
  await page.context().close();
});

test('a narrow desktop window: centered, and scrolling stays in the card', async ({ browser }) => {
  const m = await pageAs(browser, server, null, { viewport: { width: 800, height: 700 } });
  await m.goto('/market');
  await m.locator('.plot-card__open').first().click();
  await expect(m.locator('dialog')).toBeVisible();
  const y0 = await m.evaluate(() => scrollY);
  await m.mouse.move(400, 400);
  for (let i = 0; i < 15; i++) await m.mouse.wheel(0, 600);
  await m.waitForTimeout(300);
  expect(await m.evaluate(() => scrollY), 'the page behind never scrolls').toBe(y0);
  expect(await m.evaluate(() => document.querySelector('dialog').scrollTop > 0), 'the card did').toBe(true);
  expect(await m.evaluate(() => { const r = document.querySelector('dialog').getBoundingClientRect(); return r.bottom < innerHeight - 5 && r.width <= 482; }),
    'centered, not a bottom sheet').toBe(true);
  await m.context().close();
});

test('desktop: an inline card, with focus handled', async ({ browser }) => {
  const d = await pageAs(browser, server, null, DESKTOP);
  await d.goto('/market');
  const row = d.locator('.plot-card__open').nth(3);
  const rowId = await row.getAttribute('data-plot-id');
  await row.focus();
  await d.keyboard.press('Enter');
  await expect(d.getByRole('heading', { level: 2 })).toBeVisible();
  expect((await focusedInfo(d)).tag, 'focus on the title').toBe('H2');
  await expect(d.locator('dialog'), 'not a dialog').toHaveCount(0);
  await d.getByRole('button', { name: 'Close' }).focus();
  await d.keyboard.press('Enter');
  await expect.poll(async () => (await focusedInfo(d)).plotId, 'Close returns focus to the row').toBe(rowId);
  await d.locator('.plot-card__open').nth(5).click();
  await expect(d.getByRole('heading', { level: 2 })).toBeVisible();
  expect(await d.evaluate(() => document.activeElement.matches(':focus-visible')), 'no focus ring after a mouse click').toBe(false);
  const small = await d.evaluate(() => [...document.querySelectorAll('.plot-detail__sheet button, .plot-detail__sheet summary')]
    .filter((el) => el.offsetParent !== null).map((el) => ({ label: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 20), h: el.getBoundingClientRect().height }))
    .filter((t) => t.h < 24));
  expect(small, 'everything at least 24px').toEqual([]);
  await expectNoProblems(d);
});

// 7.5 and 7.10: tapping your vote again takes it back; outdated comments sit
// in a closed section at the end, but only once the card loads again.
test('votes can be taken back, and outdated comments move to their own section on reload', async ({ browser }) => {
  const id = (await server.as('Tester').post('/api/plots/lime-2/comments', { body: 'Sells cooked cod' })).body.id;
  const page = await pageAs(browser, server, 'Tester', PHONE);
  await page.goto('/plot/lime-2');
  const dialog = page.locator('dialog');
  await dialog.getByRole('tab', { name: 'Comments' }).click();
  const comment = dialog.locator('.plot-detail__comments li', { hasText: 'Sells cooked cod' });
  const outdated = comment.getByRole('button', { name: 'Outdated' });

  await outdated.click();
  await expect(outdated).toHaveAttribute('aria-pressed', 'true');
  await expect(comment, 'grays out where it is').toHaveClass(/plot-detail__comment--outdated/);
  await outdated.click();
  await expect(outdated, 'tapped again: taken back').toHaveAttribute('aria-pressed', 'false');
  await expect(comment).not.toHaveClass(/plot-detail__comment--outdated/);

  await outdated.click();
  await expect(outdated).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await dialog.getByRole('tab', { name: 'Comments' }).click();
  const section = dialog.locator('.plot-detail__outdated-comments');
  await expect(section.locator('summary')).toHaveText('Outdated comments (1)');
  await expect(section.getByText('Sells cooked cod'), 'closed until opened').toBeHidden();
  await section.locator('summary').click();
  await expect(section.getByText('Sells cooked cod')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Outdated' }), 'still yours to take back').toHaveAttribute('aria-pressed', 'true');
  await expectNoProblems(page);
  await server.as('Tester').delete(`/api/comments/${id}`);
});

// A status report can be taken back right after sending (7.5).
test('Undo right after a report takes it back and brings the form back', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/plot/lime-3');
  const dialog = page.locator('dialog');
  const status = dialog.locator('.plot-detail__status');
  const before = await status.textContent();

  await dialog.getByRole('button', { name: 'Inactive', exact: true }).click();
  await dialog.getByRole('button', { name: 'Locked', exact: true }).click();
  await dialog.locator('.plot-detail__submit').click();
  await expect(status).toContainText('Inactive');
  const undo = dialog.getByRole('button', { name: 'Undo' });
  await expect(undo, 'focus moves to Undo').toBeFocused();

  await undo.click();
  await expect(page.locator('[role=status]').first()).toContainText('Report undone');
  await expect(status).toHaveText(before);
  await expect(dialog.locator('.plot-detail__chips button').first(), 'the form is back, focused').toBeFocused();
  await page.reload();
  await expect(status, 'gone from the server too').toHaveText(before);
  await expectNoProblems(page);
});
