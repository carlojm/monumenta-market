// List | Both | Map (12/29): which of the market page's panels show.
// List: just the search and list (three card columns on a wide screen), a
// card opening beside the list. Map: just the map, its settings beside it,
// a card opening under the settings so neither moves. The pick is
// remembered in the browser, and the map's settings are shared, so a change
// made in Map shows in Both. Phones: the switch has the top row to itself
// and never moves; Shops | What's new stays with the list.

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, expectNoProblems, pageAs, serverForFile } from './helpers.js';

const server = serverForFile();
const layoutButton = (page, name) => page.getByRole('group', { name: 'Layout' }).getByRole('button', { name, exact: true });
const pick = async (page, name) => {
  await layoutButton(page, name).click();
  await expect(layoutButton(page, name)).toHaveAttribute('aria-pressed', 'true');
};
const boxOf = async (locator) => {
  const { x, y, width } = await locator.boundingBox();
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width) };
};

test('desktop: Both by default; List hides the map; Map hides the list', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await expect(page.locator('.plot-card__open').first()).toBeVisible();
  await expect(layoutButton(page, 'Both')).toHaveAttribute('aria-pressed', 'true');
  await expect(layoutButton(page, 'List')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.market-map')).toBeVisible();

  await pick(page, 'List');
  await expect(page.locator('.market-map')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Shops' })).toBeVisible();
  // The whole width: three columns of cards, the search a search box's width.
  const columns = await page.locator('.plot-cards').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(columns, 'three columns of cards').toBe(3);
  const search = await page.locator('.app-main__search').boundingBox();
  const rows = await page.locator('.app-main__rows').boundingBox();
  expect(search.width, 'the search keeps its width').toBeLessThan(rows.width * 0.75);

  // Map opens on Traffic; Map only has the settings beside the map.
  await pick(page, 'Map');
  await expect(page).toHaveURL(/\/traffic$/);
  await expect(page.locator('.app-main__rows')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Shops' }), 'the list\'s tabs go with it').toHaveCount(0);
  await page.getByRole('link', { name: 'Map only' }).click();
  await expect(page).toHaveURL(/\/market$/);
  await expect(page.getByRole('region', { name: 'Map settings' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Map options' }), 'no fold-out: the settings are open').toHaveCount(0);
  await expectNoProblems(page);
});

test('the pick is remembered after a reload', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await pick(page, 'List');
  await page.reload();
  await expect(layoutButton(page, 'List')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.market-map')).toHaveCount(0);
  await expectNoProblems(page);
});

test('List: a card opens beside the list, and closing it brings the list back', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await pick(page, 'List');
  const first = page.locator('.plot-card__open').first();
  const id = await first.getAttribute('data-plot-id');
  await first.click();
  const card = page.locator('section.plot-detail__sheet--inline');
  await expect(card).toBeVisible();
  await expect(page.locator('.market-map'), 'still no map').toHaveCount(0);
  const list = await page.locator('.app-main__map .app-main__rows').boundingBox();
  expect(list.x + list.width, 'the list is left of the card').toBeLessThanOrEqual((await card.boundingBox()).x);

  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator(`.app-main__list .plot-card__open[data-plot-id="${id}"]`)).toBeFocused();
  await expectNoProblems(page);
});

test('Map: a card opens under the settings; the map and settings stay put', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await pick(page, 'Map');
  await page.getByRole('link', { name: 'Map only' }).click();
  const map = page.locator('.market-map');
  const settings = page.getByRole('region', { name: 'Map settings' });
  const before = [await boxOf(map), await boxOf(settings)];

  await page.locator('.market-map__plot').first().click();
  const card = page.locator('section.plot-detail__sheet--inline');
  await expect(card).toBeVisible();
  expect([await boxOf(map), await boxOf(settings)], 'nothing moved').toEqual(before);
  const settingsBox = await settings.boundingBox();
  expect((await card.boundingBox()).y, 'the card is under the settings').toBeGreaterThan(settingsBox.y + settingsBox.height);

  await page.getByRole('button', { name: 'Close' }).click();
  await expect(card).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expectNoProblems(page);
});

test('a setting changed in Map shows in Both too', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await expect(page.locator('.market-map__plot').first()).toBeVisible();
  await pick(page, 'Map');
  await page.getByRole('link', { name: 'Map only' }).click();
  await page.getByRole('region', { name: 'Map settings' }).getByRole('button', { name: 'Plot overlay' }).click();
  await expect(page.locator('.market-map__plot')).toHaveCount(0);

  await pick(page, 'Both');
  await expect(page.locator('.market-map')).toBeVisible();
  await expect(page.locator('.market-map__plot'), 'still off in Both').toHaveCount(0);
  await expectNoProblems(page);
});

test('phones: the switch never moves; the tabs stay with the list; Traffic | Map only and the settings sit under it in Map', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/market');
  await expect(page.locator('.plot-card__open').first()).toBeVisible();
  const group = page.getByRole('group', { name: 'Layout' });
  const at = await boxOf(group);
  const tabs = page.getByRole('navigation', { name: 'View' });

  for (const name of ['Both', 'List']) {
    await pick(page, name);
    expect(await boxOf(group), `the switch stays put in ${name}`).toEqual(at);
    const tabsBox = await tabs.boundingBox();
    const searchBox = await page.getByPlaceholder('Search shops').boundingBox();
    expect(tabsBox.y, `the tabs sit right above the search in ${name}`).toBeLessThan(searchBox.y);
    expect(searchBox.y - (tabsBox.y + tabsBox.height)).toBeLessThan(40);
  }

  await pick(page, 'Map');
  expect(await boxOf(group), 'the switch stays put in Map').toEqual(at);
  await expect(page.getByRole('link', { name: 'Shops' }), "the list's tabs go with it").toHaveCount(0);
  // Traffic | Map only in their place, under the layout switch (12/31).
  const mapTabsBox = await tabs.boundingBox();
  expect(mapTabsBox.y, 'Traffic | Map only sit under the layout switch').toBeGreaterThan(at.y + 20);
  await tabs.getByRole('link', { name: 'Map only' }).click();
  expect(await boxOf(group), 'the switch stays put in Map only').toEqual(at);
  const mapBox = await page.locator('.market-map').boundingBox();
  const settingsBox = await page.getByRole('region', { name: 'Map settings' }).boundingBox();
  expect(settingsBox.y, 'the settings are under the map').toBeGreaterThan(mapBox.y + mapBox.height);
  await expectNoProblems(page);
});

test('with motion on: the cards roll in and end up shown; the switch still lands', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/market');
  const cards = page.locator('.app-main__rows .plot-cards > li');
  await expect(cards.first(), 'the roll-in starts').toHaveClass(/roll-(wait|in)/);
  await expect.poll(() => cards.nth(11).evaluate((li) => getComputedStyle(li).opacity), 'the twelfth card ends up shown').toBe('1');
  await expect(page.locator('.roll-wait, .roll-in'), 'every card is done').toHaveCount(0);

  // A new search rolls in only the cards it adds (and ones that moved far,
  // lib/rollIn.js); a card left in its place never rolls in again.
  await page.evaluate(() => document.querySelectorAll('.app-main__rows .plot-cards > li').forEach((li) => {
    li.dataset.was = `${li.offsetLeft},${li.offsetTop}`;
  }));
  await page.getByRole('textbox', { name: 'Search shops' }).fill('s');
  await expect(cards.filter({ hasNot: page.locator('[data-was]') }).first()).toBeAttached();
  const rerolled = await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() =>
    done([...document.querySelectorAll('.app-main__rows .plot-cards > li[data-was]')]
      .filter((li) => li.dataset.was === `${li.offsetLeft},${li.offsetTop}` && /roll-/.test(li.className)).length))))));
  expect(rerolled, 'cards left in place never roll in again').toBe(0);

  // The switch morphs (View Transitions) and still lands on the new layout.
  await pick(page, 'Map');
  await expect(page.locator('.app-main__rows')).toHaveCount(0);
  await expect(page.locator('.traffic-chart'), 'on Traffic').toBeVisible();
  await pick(page, 'List');
  await expect(page.locator('.market-map')).toHaveCount(0);
  await expect.poll(() => cards.nth(0).evaluate((li) => getComputedStyle(li).opacity), 'cards shown again').toBe('1');
  await expectNoProblems(page);
});

test("Both to List: the switch's after picture already has List's cards, so the list doesn't shrink mid-animation", async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/market');
  await pick(page, 'Both');
  const cards = page.locator('.app-main__rows .plot-cards > li');
  await expect(cards, "Both: one column's batch").toHaveCount(15);
  // How many cards there are when the View Transition takes its picture.
  await page.evaluate(() => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => start(() => {
      update();
      window.atPicture = document.querySelectorAll('.app-main__rows .plot-cards > li').length;
    });
  });
  await pick(page, 'List');
  await expect(cards, "List: three columns' batch").toHaveCount(45);
  expect(await page.evaluate(() => window.atPicture)).toBe(45);
  await expectNoProblems(page);
});
