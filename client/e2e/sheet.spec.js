// The phone card as a rigid sheet (12/21): always the full height but a
// strip at the top, whatever its content, with a drag handle that closes it.

import { expect, test } from '@playwright/test';
import { PHONE, expectNoProblems, pageAs, serverForFile, showAll } from './helpers.js';

const server = serverForFile();
const sheetBox = (page) => page.locator('dialog.plot-detail__dialog').boundingBox();

test('the same size for a long shop and an empty plot: a strip at the top, down to the bottom', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  const empty = (await server.as(null).get('/api/plots')).body.find((p) => !p.shop).id;
  const boxes = [];
  for (const plot of ['corridors-1', empty]) {
    await page.goto(`/plot/${plot}`);
    await expect(page.locator('dialog.plot-detail__dialog')).toBeVisible();
    boxes.push(await sheetBox(page));
  }
  const height = PHONE.viewport.height;
  for (const box of boxes) {
    expect(box.y, 'a strip of the page above').toBeGreaterThan(20);
    expect(box.y).toBeLessThan(60);
    expect(Math.round(box.y + box.height), 'to the bottom edge').toBe(height);
  }
  expect(boxes[1].y, 'content never moves the top').toBe(boxes[0].y);
  await expectNoProblems(page);
  await page.context().close();
});

test('a short drag on the handle snaps back; a long one closes the card', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/market');
  await showAll(page);
  await page.locator('.plot-card__open[data-plot-id="corridors-1"]').click();
  const sheet = page.locator('dialog.plot-detail__dialog');
  await expect(sheet).toBeVisible();
  const grip = await page.locator('.plot-detail__handle-grip').boundingBox();
  const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
  const top = (await sheetBox(page)).y;

  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x, y + i * 4, { steps: 2 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(sheet).toBeVisible();
  await expect.poll(async () => (await sheetBox(page)).y, { message: 'back in place' }).toBe(top);

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 250, { steps: 10 });
  await page.mouse.up();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/market$/);
  await expectNoProblems(page);
  await page.context().close();
});

test('the banner starts at the sheet\'s top edge, under the handle', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/plot/corridors-1');
  await expect(page.locator('dialog.plot-detail__dialog')).toBeVisible();
  await page.waitForTimeout(400); // the opening slide
  const sheet = await sheetBox(page);
  const banner = await page.locator('dialog .plot-detail__gallery').boundingBox();
  expect(Math.abs(banner.y - sheet.y), 'no gap').toBeLessThan(2);
  await page.context().close();
});

// Touches through Chrome's DevTools protocol (Playwright's touchscreen only taps).
async function swipe(page, x, from, to) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', from);
  for (let i = 1; i <= 12; i++) await touch('touchMove', from + ((to - from) * i) / 12);
  await touch('touchEnd');
}

test('pulling down on the card at its top closes it; scrolling it is left alone', async ({ browser }) => {
  const page = await pageAs(browser, server, 'Tester', PHONE); // logged in: a comment box
  await page.goto('/market');
  await showAll(page);
  await page.locator('.plot-card__open[data-plot-id="corridors-1"]').click();
  const sheet = page.locator('dialog.plot-detail__dialog');
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(400);
  const box = await sheetBox(page);
  const x = box.x + box.width / 2;
  // Scrolled down a bit: a pull scrolls back up instead of closing.
  await sheet.evaluate((el) => { el.scrollTop = 200; });
  await swipe(page, x, box.y + 300, box.y + 600);
  await expect(sheet).toBeVisible();
  // Typing (the keyboard would be up), or a comment not yet sent: no pull.
  await sheet.evaluate((el) => { el.scrollTop = 0; });
  const comment = page.locator('dialog .plot-detail__comment-form textarea');
  await comment.focus();
  await swipe(page, x, box.y + 300, box.y + 600);
  await expect(sheet, 'typing: stays').toBeVisible();
  await comment.fill('Half a comment');
  await comment.blur();
  await sheet.evaluate((el) => { el.scrollTop = 0; });
  await swipe(page, x, box.y + 300, box.y + 600);
  await expect(sheet, 'unsent text: stays').toBeVisible();
  await comment.fill('');
  await comment.blur();
  // At the top: the pull closes the card.
  await sheet.evaluate((el) => { el.scrollTop = 0; });
  await swipe(page, x, box.y + 300, box.y + 600);
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/market$/);
  await expectNoProblems(page);
  await page.context().close();
});

test('the page behind is held still while the card is open, and back where it was after', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/market');
  const target = page.locator('.plot-card__open').nth(12); // in the first 15
  await target.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => scrollY);
  expect(y, 'scrolled down the list').toBeGreaterThan(500);
  const before = (await target.boundingBox()).y;
  await target.click();
  await expect(page.locator('dialog.plot-detail__dialog')).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).position), 'held in place').toBe('fixed');
  expect(Math.round((await target.boundingBox()).y), 'nothing moved behind the card').toBe(Math.round(before));
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('dialog.plot-detail__dialog')).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).position)).toBe('static');
  expect(await page.evaluate(() => scrollY), 'back where it was').toBe(y);
  await page.context().close();
});
