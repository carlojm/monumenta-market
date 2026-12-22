// The phone card as a rigid sheet (12/21): always the full height but a
// strip at the top, whatever its content, with a drag handle that closes it.

import { expect, test } from '@playwright/test';
import { PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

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
  await page.goto('/');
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
  await expect(page).toHaveURL(/\/$/);
  await expectNoProblems(page);
  await page.context().close();
});
