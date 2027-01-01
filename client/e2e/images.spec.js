// Shop images (3.11): the screenshots sit at the top of the card. They're
// part of edits: the owner, maintainers and staff add and remove them in the
// edit form, and an edit adding one waits for a moderator unless a moderator
// made it, like any suggestion (on the card or in the admin queue).

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile, showAll } from './helpers.js';

const server = serverForFile();
const P = 'corridors-2'; // ShopOwner's

// A PNG drawn by the page's canvas, as a file for an <input type="file">.
async function png(page, name, width = 1280, height = 720, color = '#4a7') {
  const data = await page.evaluate(([w, h, c]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.fillRect(w / 4, h / 4, w / 2, h / 2);
    return canvas.toDataURL('image/png').split(',')[1];
  }, [width, height, color]);
  return { name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

let page;
const gallery = () => page.locator('.plot-detail__gallery > .plot-detail__carousel'); // the banner, not the viewer
const viewer = () => page.getByRole('dialog', { name: 'Screenshot, full size' });
const form = () => page.locator('.shop-edit');
const edit = async () => {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('.shop-edit__choice').first().click(); // "Edit <shop>" (7.9)
};
const button = (name) => form().getByRole('button', { name, exact: true });
const inEdit = () => form().getByRole('list', { name: 'Screenshots in your edit' });
const textbox = (name) => form().getByRole('textbox', { name, exact: true });
// The card's suggestions waiting for review, opened.
async function openPending() {
  await page.locator('.pending-edits').getByRole('button', { name: 'Show' }).click();
  return page.locator('.pending-edits__list > li').first();
}

test('other players: a plain banner, and no images in the edit form', async ({ browser }) => {
  page = await pageAs(browser, server, 'Tester', PHONE);
  await page.goto(`/plot/${P}`);
  await expect(page.locator('.plot-detail__meta').first()).toBeVisible();
  await expect(page.locator('.plot-detail__meta--body'), 'never edited (only imported): no last edit').not.toContainText('Last edit');
  await expect(gallery(), 'no screenshots yet').toHaveCount(0);
  // A plain banner instead, with the card's buttons over it, like a card with screenshots.
  const [banner, close] = await Promise.all([page.locator('.plot-detail__banner').boundingBox(),
    page.getByRole('button', { name: 'Close' }).boundingBox()]);
  expect(close.y + close.height).toBeLessThan(banner.y + banner.height);
  await expect(page.locator('.plot-detail__banner'), "no color picked: the zone's (Ephemeral Corridors)")
    .toHaveCSS('background-color', 'rgb(137, 0, 0)');
  await edit();
  await expect(form()).toBeVisible();
  await expect(form().getByText('Add screenshots')).toHaveCount(0);
  await expect(form().getByLabel('Banner color')).toHaveCount(0);
  await expectNoProblems(page);
  await page.context().close();
});

test("the owner picks a banner color: a Force edit, shown while there are no screenshots", async ({ browser }) => {
  page = await pageAs(browser, server, 'ShopOwner', DESKTOP);
  await page.goto(`/plot/${P}`);
  await edit();
  await form().getByLabel('Banner color').fill('#3a7bd5');
  await button('Force edit').click();
  await expect(page.getByRole('status').filter({ hasText: 'Edit saved.' })).toBeAttached();
  await expect(page.locator('.plot-detail__banner')).toHaveCSS('background-color', 'rgb(58, 123, 213)');
  // At the end of the details: when the page was last edited.
  await expect(page.locator('.plot-detail__meta dt').last()).toHaveText('Last edit');
  await expect(page.locator('.plot-detail__meta dd').last()).toHaveText('just now');
  await expectNoProblems(page);
  await page.context().close();
});

test('the owner adds a screenshot: part of the edit, and it must be suggested', async ({ browser }) => {
  page = await pageAs(browser, server, 'ShopOwner', PHONE);
  await page.goto(`/plot/${P}`);
  await edit();
  await expect(form()).toContainText('ONLY in-game screenshots');
  await expect(button('Force edit'), 'before adding one, the owner can Force edit').toBeVisible();
  await form().getByLabel('Add screenshots').setInputFiles(await png(page, 'shop.png'));
  await expect(inEdit().getByRole('img', { name: 'Screenshot 1' })).toBeVisible();
  await expect(button('Force edit'), 'a new image needs a moderator').toHaveCount(0);
  await expect(form()).toContainText('A moderator reviews it before it shows.');
  await button('Show changes').click();
  await expect(form().getByRole('img', { name: 'Screenshot, added' })).toBeVisible();
  await button('Back to editing').click();

  // A file that's too small is refused with the reason, and the edit keeps the first.
  await form().getByLabel('Add screenshots').setInputFiles(await png(page, 'tiny.png', 300, 200));
  await expect(form().getByRole('alert')).toContainText('tiny.png: Screenshots need to be at least 640 by 360 pixels.');
  await expect(inEdit().getByRole('listitem')).toHaveCount(1);

  await button('Suggest edit').click();
  await expect(page.getByText('Sent for review.', { exact: true })).toBeVisible();
  await expect(gallery(), 'not on the card yet').toHaveCount(0);
  const item = await openPending();
  await expect(item.getByRole('img', { name: 'Screenshot, added' })).toBeVisible();
  await expect(item.getByRole('button', { name: 'Approve', exact: true }), 'only a moderator approves it').toHaveCount(0);
  await expectNoProblems(page, { statuses: [400] });
  await page.context().close();
});

test('a moderator approves it on the card; players see it, and the whole picture in the viewer', async ({ browser }) => {
  page = await pageAs(browser, server, 'ModTester', DESKTOP);
  await page.goto(`/plot/${P}`);
  const pendingItem = await openPending();
  await pendingItem.getByRole('checkbox', { name: /in-game screenshots/ }).check(); // 7.22: confirmed before approving
  await pendingItem.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(gallery().getByRole('button', { name: 'Screenshot 1 of 1, open full size' })).toBeVisible();
  const box = await gallery().boundingBox();
  expect(Math.abs(box.width / box.height - 2), 'desktop: a shorter 2:1 banner').toBeLessThan(0.02);
  await expectNoProblems(page);
  await page.context().close();

  page = await pageAs(browser, server, 'Tester', PHONE);
  await page.goto(`/plot/${P}`);
  const picture = gallery().getByRole('button', { name: 'Screenshot 1 of 1, open full size' });
  await expect(picture, 'players see it').toBeVisible();
  // The caption is there for screen readers; on screen, on hover and in the viewer.
  await expect(gallery().locator('figcaption')).toHaveText('Uploaded by ShopOwner');
  await expect(gallery().locator('.plot-detail__carousel-by')).toHaveCSS('opacity', '0');
  await picture.click();
  await expect(viewer().getByRole('img', { name: 'Screenshot 1 of 1' })).toBeVisible();
  await expect(viewer().locator('.plot-detail__carousel-by')).toHaveCSS('opacity', '1');
  await viewer().getByRole('button', { name: 'Close screenshot' }).click();
  await expect(viewer()).toBeHidden();
  // The card's buttons float over it, top right; it's above the details.
  const [frame, close, details] = await Promise.all([gallery().boundingBox(),
    page.getByRole('button', { name: 'Close' }).boundingBox(), page.locator('.plot-detail__meta').first().boundingBox()]);
  expect(close.y).toBeLessThan(frame.y + frame.height / 3);
  expect(close.x).toBeGreaterThan(frame.x + frame.width / 2);
  expect(frame.y).toBeLessThan(details.y);
  await page.context().close();
});

test('the admin queue shows an edit with a new screenshot; approving puts it on the card', async ({ browser }) => {
  page = await pageAs(browser, server, 'ShopOwner', PHONE);
  await page.goto(`/plot/${P}`);
  await edit();
  await form().getByLabel('Add screenshots').setInputFiles(await png(page, 'second.png', 1920, 1080, '#47a'));
  await expect(inEdit().getByRole('listitem')).toHaveCount(2);
  await button('Suggest edit').click();
  await expect(page.getByText('Sent for review.', { exact: true })).toBeVisible();
  await page.context().close();

  page = await pageAs(browser, server, 'ModTester', DESKTOP);
  await page.goto('/admin');
  const tab = page.locator('.admin-page__tabs').getByRole('button', { name: /Needs review/ });
  await expect(tab).toHaveText('Needs review (1)');
  const item = page.locator('.admin-review__item');
  await expect(item.getByRole('img', { name: 'Screenshot, added' })).toBeVisible();
  await item.getByRole('checkbox', { name: /in-game screenshots/ }).check();
  await item.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(tab).toHaveText('Needs review (0)');
  await page.goto(`/plot/${P}`);
  await expect(gallery().locator('.plot-detail__carousel-count')).toHaveText('1 / 2');
  await expectNoProblems(page);
  await page.context().close();
});

test("a moderator's screenshot is live at once; the banner keeps its size; Escape closes only the viewer", async ({ browser }) => {
  page = await pageAs(browser, server, 'ModTester', PHONE);
  await page.goto(`/plot/${P}`);
  await edit();
  await expect(form(), "a moderator's own images need no review").not.toContainText('Images must be approved');
  await form().getByLabel('Add screenshots').setInputFiles(await png(page, 'square.png', 900, 900, '#a47'));
  await expect(inEdit().getByRole('listitem')).toHaveCount(3);
  await button('Force edit').click();
  const count = gallery().locator('.plot-detail__carousel-count');
  await expect(count).toHaveText('1 / 3');
  const heights = [];
  for (let i = 0; i < 3; i++) {
    heights.push(Math.round((await gallery().boundingBox()).height));
    await gallery().getByRole('button', { name: 'Next screenshot' }).click();
  }
  expect(new Set(heights).size, `the same height every time: ${heights}`).toBe(1);
  const { width } = await gallery().boundingBox();
  expect(Math.abs(heights[0] - (width * 9) / 16), '16:9 on phones, whatever the screenshots are').toBeLessThan(1.5);

  // The square one (the newest, third), whole in the viewer; Escape closes
  // the viewer only, not the card.
  await gallery().getByRole('button', { name: 'Previous screenshot' }).click();
  await expect(viewer().locator('img'), 'no full size picture before opening').toHaveCount(0);
  await gallery().getByRole('button', { name: 'Screenshot 3 of 3, open full size' }).click();
  const whole = viewer().getByRole('img', { name: 'Screenshot 3 of 3' });
  await expect(whole).toBeVisible();
  // 1/1: it really loaded (a lazy picture in the dialog stayed empty in some browsers).
  await expect.poll(() => whole.evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  // Whole: fitted inside the frame, not trimmed.
  await expect(whole).toHaveCSS('object-fit', 'contain');
  // 1/1: one frame for every shape, so the arrows don't move.
  const frame = viewer().locator('.shop-viewer__frame');
  const sizeOf = async () => { const f = await frame.boundingBox(); return `${Math.round(f.width)}x${Math.round(f.height)}`; };
  await page.waitForTimeout(400); // the viewer's opening grow
  const before = await sizeOf();
  await page.keyboard.press('ArrowRight');
  await expect(viewer().getByRole('img', { name: 'Screenshot 1 of 3' }), 'arrow keys move').toBeVisible();
  expect(await sizeOf(), 'the same frame for a square and a wide screenshot').toBe(before);
  await page.keyboard.press('Escape');
  await expect(viewer()).toBeHidden();
  await expect(page.locator('.plot-detail__meta').first(), 'the card stays open').toBeVisible();
  // 1/1: the viewer moves on its own; the banner stays where it was.
  await expect(gallery().getByRole('button', { name: 'Screenshot 3 of 3, open full size' })).toBeVisible();
  await expectNoProblems(page);
  await page.context().close();
});

test('the owner removes a screenshot with a Force edit', async ({ browser }) => {
  page = await pageAs(browser, server, 'ShopOwner', DESKTOP);
  await page.goto(`/plot/${P}`);
  await edit();
  await inEdit().getByRole('button', { name: 'Remove screenshot 3' }).click();
  await expect(inEdit().getByRole('listitem')).toHaveCount(2);
  await button('Force edit').click();
  await expect(page.getByRole('status').filter({ hasText: 'Edit saved.' })).toBeAttached();
  await expect(gallery().locator('.plot-detail__carousel-count')).toHaveText('1 / 2');
  await expectNoProblems(page);
  await page.context().close();
});

test('icons: the owner suggests one, a moderator approves it, and it shows in the list', async ({ browser }) => {
  page = await pageAs(browser, server, 'ShopOwner', PHONE);
  await page.goto(`/plot/${P}`);
  await edit();
  await expect(form()).toContainText('Must be some kind of icon representing your shop');
  // Not square: cut to one.
  await form().getByLabel('Add icon').setInputFiles(await png(page, 'icon.png', 200, 100, '#c33'));
  await expect(form().getByRole('img', { name: "The shop's icon" })).toBeVisible();
  await expect(form().getByLabel('Replace icon')).toBeAttached();
  await button('Suggest edit').click();
  await expect(page.getByText('Sent for review.', { exact: true })).toBeVisible();
  await page.context().close();

  page = await pageAs(browser, server, 'ModTester', DESKTOP);
  await page.goto('/market');
  await showAll(page);
  const row = page.locator('.plot-card').filter({ has: page.locator(`[data-plot-id="${P}"]`) });
  await expect(row).toBeVisible();
  await expect(page.locator('.plot-card__icon'), 'no shop has one yet: no icon space').toHaveCount(0);
  await page.goto(`/plot/${P}`);
  const item = await openPending();
  await expect(item.getByRole('img', { name: 'Icon, added' })).toBeVisible();
  await item.getByRole('checkbox', { name: /in-game screenshots/ }).check();
  await item.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.plot-detail__shop-icon')).toBeVisible();

  await page.goto('/market');
  await showAll(page);
  const icon = row.locator('img.plot-card__icon');
  await expect(icon).toBeVisible();
  expect(await icon.evaluate((img) => [img.naturalWidth, img.naturalHeight])).toEqual([128, 128]);
  // On the map too (7.34), in the middle of its square, only for this shop.
  await expect(page.locator('.market-map__icon')).toHaveCount(1);
  const [square, onMap] = await Promise.all([
    page.getByRole('button', { name: new RegExp(`\\(${P}\\)$`) }).boundingBox(),
    page.locator('.market-map__icon').boundingBox(),
  ]);
  expect(Math.abs((square.x + square.width / 2) - (onMap.x + onMap.width / 2))).toBeLessThan(1);
  // Shops without one take no room for it: their name starts further left.
  const [mine, other] = await Promise.all([
    row.locator('.plot-card__open').boundingBox(),
    page.locator('.plot-card').filter({ has: page.locator('[data-plot-id="corridors-1"]') }).locator('.plot-card__open').boundingBox(),
  ]);
  expect(mine.x - other.x).toBeGreaterThan(20);
  await expectNoProblems(page);
  await page.context().close();

  // The owner takes it off again: removing needs no review.
  page = await pageAs(browser, server, 'ShopOwner', DESKTOP);
  await page.goto(`/plot/${P}`);
  await edit();
  await form().getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(form().getByLabel('Add icon')).toBeAttached();
  await button('Force edit').click();
  await expect(page.getByRole('status').filter({ hasText: 'Edit saved.' })).toBeAttached();
  await expect(page.locator('.plot-detail__shop-icon')).toHaveCount(0);
  await page.context().close();
});

// 7.14: Edit and approve has the images: a reviewer can leave out a
// suggested screenshot and approve the rest.
test('Edit and approve: leave out a suggested screenshot, keep the rest', async ({ browser }) => {
  page = await pageAs(browser, server, 'ShopOwner', DESKTOP);
  await page.goto(`/plot/${P}`);
  await edit();
  const had = await inEdit().getByRole('listitem').count();
  await form().getByLabel('Add screenshots').setInputFiles(await png(page, 'extra.png', 1280, 720, '#47a'));
  await expect(inEdit().getByRole('listitem'), 'uploaded').toHaveCount(had + 1);
  await textbox('Appearance').fill('Spruce, with a new screenshot');
  await button('Suggest edit').click();
  await expect(page.getByRole('status').filter({ hasText: 'Sent for review' })).toBeAttached();
  const before = (await server.as(null).get(`/api/plots/${P}`)).body.shop.images.length;
  await page.context().close();

  page = await pageAs(browser, server, 'ModTester', DESKTOP);
  await page.goto('/admin');
  const item = page.locator('.admin-review__item').first();
  await item.getByRole('button', { name: 'Edit and approve' }).click();
  const shots = item.getByRole('group', { name: 'Screenshots' });
  await expect(shots.getByText('Suggested', { exact: true })).toHaveCount(1);
  const last = shots.getByRole('listitem').last();
  await last.getByRole('button', { name: /^Remove screenshot/ }).click();
  await expect(last.getByRole('button', { name: /^Keep screenshot/ }), 'can be kept again').toBeVisible();
  await item.getByRole('checkbox', { name: /in-game screenshots/ }).check();
  await item.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.admin-review__status')).toHaveText(/^Approved/);
  const shop = (await server.as(null).get(`/api/plots/${P}`)).body.shop;
  expect(shop.palette).toBe('Spruce, with a new screenshot');
  expect(shop.images.length, 'the left-out screenshot isn’t added').toBe(before);
  await expectNoProblems(page);
  await page.context().close();
});

test('the plot editor has the images part, and a moderator adds a screenshot there', async ({ browser }) => {
  page = await pageAs(browser, server, 'ModTester', DESKTOP);
  await page.goto('/admin');
  await page.locator('.admin-page__tabs').getByRole('button', { name: 'Plots', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(P) }).first().click();
  const before = (await server.as(null).get(`/api/plots/${P}`)).body.shop.images.length;
  await page.getByLabel('Add screenshots').setInputFiles(await png(page, 'editor.png', 1280, 720, '#a74'));
  await expect(page.getByRole('list', { name: 'Screenshots in your edit' }).getByRole('listitem')).toHaveCount(before + 1);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect((await server.as(null).get(`/api/plots/${P}`)).body.shop.images.length).toBe(before + 1);
  await expectNoProblems(page);
  await page.context().close();
});

test("the owner's head (7.35b): a button beside Add icon, not on guild shops; problems are explained", async ({ browser }) => {
  // No Mojang in the browser tests (server/test/heads.test.js has a fake
  // one): the button's request fails, and the form says so.
  const p = await pageAs(browser, server, 'ModTester', DESKTOP);
  await p.goto('/plot/corridors-3');
  await p.getByRole('button', { name: 'Edit', exact: true }).click();
  await p.locator('.shop-edit__choice').first().click();
  const owner = (await server.as(null).get('/api/plots/corridors-3')).body.shop.owner;
  const head = p.locator('.shop-edit').getByRole('button', { name: `Use ${owner}'s head` });
  await head.click();
  await expect(p.locator('.shop-edit').getByRole('alert')).toHaveText("Couldn't get the head from Mojang right now. Try again later.");
  await expect(head, 'ready to try again').toBeEnabled();
  await expectNoProblems(p, { statuses: [503] });

  await p.goto('/plot/eastguild-1');
  await p.getByRole('button', { name: 'Edit', exact: true }).click();
  await p.locator('.shop-edit__choice').first().click();
  await expect(p.locator('.shop-edit').getByRole('button', { name: /head$/ }), 'a guild has no one head').toHaveCount(0);
  await p.context().close();
});
