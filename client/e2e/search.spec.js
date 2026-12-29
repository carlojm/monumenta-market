// The main search (App): results follow the typing (useDeferredValue), the
// best matches rank first, the list and map dim what doesn't match, and
// matching tags are offered.

import { expect, test } from '@playwright/test';
import { DESKTOP, PHONE, edit, expectNoProblems, pageAs, serverForFile, showAll } from './helpers.js';

const server = serverForFile();

test('typing searches; clearing shows everything again', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const rows = page.locator('.plot-card__open');
  await showAll(page);
  await expect(rows).toHaveCount(168);
  const box = page.getByPlaceholder('Search shops');
  await box.pressSequentially('slime', { delay: 30 });
  await expect(box, 'every letter shows').toHaveValue('slime');
  await expect(rows.first(), 'the best match first').toHaveAttribute('data-plot-id', 'corridors-1');
  // A new search starts again at the first 40 (12/23).
  await expect(rows).toHaveCount(40);
  await showAll(page);
  // Search ranks and dims; it doesn't hide (filters hide).
  const dimmedRows = page.locator('.plot-card--dimmed');
  await expect(dimmedRows.first()).toBeVisible();
  const dimmed = await dimmedRows.count();
  expect(dimmed).toBeGreaterThan(100);
  await expect(page.locator('.market-map__plot--dimmed'), 'the map dims the same ones').toHaveCount(dimmed);
  await expect(page.locator('.market-map__plot--matched'), 'and circles the rest').toHaveCount(168 - dimmed);
  await expect(page.locator('.plot-card__match').first(), 'with where it matched').not.toBeEmpty();
  await box.fill('');
  await expect(page.locator('.plot-card--dimmed')).toHaveCount(0);
  await expect(page.locator('.market-map__plot--dimmed')).toHaveCount(0);
  await expect(page.locator('.market-map__plot--matched'), 'no search: no circles').toHaveCount(0);
  await expectNoProblems(page);
});

test('a matching tag is offered, and picking it filters; the × clears only the text', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const box = page.getByRole('textbox', { name: 'Search shops' });
  await expect(page.getByRole('button', { name: 'Clear search' }), 'nothing to clear yet').toHaveCount(0);
  await box.fill('giveaway');
  const chip = page.locator('.search-tags').getByRole('button', { name: /Giveaway/ });
  await chip.click();
  await expect(page.locator('.filters__chip')).toHaveCount(1);
  await expect(box, 'the text stays').toHaveValue('giveaway');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(box).toHaveValue('');
  await expect(box, 'back in the box').toBeFocused();
  await expect(page.locator('.filters__chip'), 'the tag filter stays').toHaveCount(1);
  await expectNoProblems(page);
});

test('a misspelled tag is still offered, as loosely as the search itself matches', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const box = page.getByRole('textbox', { name: 'Search shops' });
  const chips = page.locator('.search-tags').getByRole('button');
  await box.fill('phrrys');
  await expect(chips.first(), 'one letter missing').toContainText('Phyrrys, City of Fallen Stars');
  await box.fill('arrara');
  await expect(chips.first(), 'two letters wrong').toContainText('Aurora');
  await box.fill('pots');
  await expect(chips.first(), 'an exact alias still comes first').toContainText('Potions');
  await expectNoProblems(page);
});

test('typing a search goes back to Best match, even after picking a sort', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const box = page.getByRole('textbox', { name: 'Search shops' });
  const sortButton = page.locator('.toolbar__menu-wrap').filter({ has: page.locator('.toolbar__label--wide') }).locator('.toolbar__button');
  await box.fill('potion');
  await expect(sortButton).toContainText('Best match');
  await sortButton.click();
  await page.getByRole('menuitemradio', { name: 'Last update' }).click();
  await expect(sortButton).toContainText('Last update');
  await box.press('s');
  await expect(sortButton).toContainText('Best match');
});

test('the match box under a card: none, the About with only a tag filter, where it matched while searching', async ({ browser }) => {
  const rental = (await server.as(null).get('/api/tags')).body.tags.find((t) => t.name === 'Rental');
  await edit(server.as, 'ModTester', 'corridors-1', { tag_ids: [rental.id] });
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const card = page.locator('.plot-card', { has: page.locator('[data-plot-id="corridors-1"]') });
  await expect(page.locator('.plot-card__open').first()).toBeVisible();
  await expect(page.locator('.plot-card__match'), 'nothing narrows the list: no boxes').toHaveCount(0);
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('menuitem', { name: 'Tags' }).click();
  await page.locator('.filters__popup input[type="text"]').first().fill('Rental');
  await page.locator('.filters__popup .tag-picker__option').first().click();
  await page.mouse.click(5, 5);
  await expect(card.locator('.plot-card__about')).toHaveText('Slime shop for slimey needs.');
  await expect(card.getByRole('list', { name: 'Tags' }).locator('.plot-card__tag--found')).toHaveText('Rental (matches)');
  await page.getByPlaceholder('Search shops').fill('slime');
  await expect(card.locator('.plot-card__about'), 'searching wins').toHaveCount(0);
  await expect(card.locator('.plot-card__match mark').first()).toHaveText(/^slime$/i);
  await expect(card.getByRole('list', { name: 'Tags' }).locator('.plot-card__tag--found'), 'the filter\'s tags stay').toHaveText('Rental (matches)');
  await page.getByPlaceholder('Search shops').fill('');

  // "Has none of" counts as a tag filter too.
  await page.locator('.filters__chip-label').click();
  await page.locator('.filters__popup').getByRole('button', { name: /has none of/i }).click();
  await page.mouse.click(5, 5);
  await expect(page.locator('.filters__chip-label')).toContainText('has none of');
  await expect(page.locator('.plot-card__open[data-plot-id="corridors-1"]'), 'the Rental shop is left out').toHaveCount(0);
  await expectNoProblems(page);
});

test('desktop: the columns and the map keep their size and place when a card opens', async ({ browser }) => {
  const page = await pageAs(browser, server, null, { viewport: { width: 1366, height: 800 } });
  await page.goto('/market');
  const boxes = () => Promise.all(['.market-map', '.app-main__map', '.app-main__list'].map((s) => page.locator(s).boundingBox()));
  const [map, left, right] = await boxes();
  expect(Math.abs((map.x + map.width / 2) - (left.x + left.width / 2)), 'the map is centered in its column').toBeLessThan(1);
  await page.locator('.plot-card__open').nth(2).click();
  await expect(page.locator('section.plot-detail__sheet--inline')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  const [mapNow, leftNow, rightNow] = await boxes();
  expect(mapNow).toEqual(map);
  expect([leftNow.x, leftNow.width, rightNow.x, rightNow.width]).toEqual([left.x, left.width, right.x, right.width]);
});

test('whole words rank first: "lime" puts the Lime plots before the Slime shop', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await page.getByPlaceholder('Search shops').fill('lime');
  const rows = page.locator('.plot-card__open');
  // The search lands a moment after typing (useDeferredValue); until then the
  // old list also shows 40 cards and a Show all, so wait for its snippets.
  await expect(page.locator('.plot-card__match mark').first()).toBeVisible();
  await expect(rows).toHaveCount(40); // the new search's first 40
  await showAll(page);
  await expect(page.locator('.plot-card--dimmed').first()).toBeVisible();
  const ids = await rows.evaluateAll((els) => els.map((el) => el.dataset.plotId));
  expect(ids.indexOf('lime-1'), 'lime-1 matched').toBeGreaterThanOrEqual(0);
  expect(ids.indexOf('lime-1'), 'before the slime shop').toBeLessThan(ids.indexOf('corridors-1'));
  // The snippet shows the exact word, not a loose match.
  await expect(page.locator('.plot-card__match mark').first()).toHaveText(/^lime$/i);
  await expectNoProblems(page);
});

test('words found together rank first, and the snippet shows them from the About text', async ({ browser }) => {
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await page.getByPlaceholder('Search shops').fill('ephemeral enhancement');
  await expect(page.locator('.plot-card--dimmed').first()).toBeVisible();
  const ids = await page.locator('.plot-card__open').evaluateAll((els) => els.map((el) => el.dataset.plotId));
  // Both say "Ephemeral Enhancement(s)"; other Ephemeral shops come after.
  expect(ids.slice(0, 2).sort()).toEqual(['lime-8', 'shifting-7']);
  const lime8 = page.locator('.plot-card', { has: page.locator('[data-plot-id="lime-8"]') });
  await expect(lime8.locator('.plot-card__field')).toHaveText('About:');
  await expect(lime8.locator('.plot-card__match mark')).toHaveText(/^ephemeral enhancement$/i);
  await expectNoProblems(page);
});

test('"Last page edit" sorts by the shop page\'s last change', async ({ browser }) => {
  await edit(server.as, 'ModTester', 'corridors-3', { description: 'Just edited.' });
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  await page.locator('.toolbar__menu-wrap .toolbar__button').last().click();
  await page.getByRole('menuitemradio', { name: 'Last page edit' }).click();
  const first = page.locator('.plot-card__open').first();
  await expect(first).toHaveAttribute('data-plot-id', 'corridors-3');
  await page.getByRole('button', { name: 'Oldest first' }).click();
  await expect(first).not.toHaveAttribute('data-plot-id', 'corridors-3');
  await expectNoProblems(page);
});

test('phones: the name and status share a row; the match box hangs under the card', async ({ browser }) => {
  const page = await pageAs(browser, server, null, PHONE);
  await page.goto('/market');
  await page.getByPlaceholder('Search shops').fill('slime');
  const card = page.locator('.plot-card', { has: page.locator('[data-plot-id="corridors-1"]') });
  await expect(card.locator('.plot-card__match')).toBeVisible();
  const [body, name, status, match] = await Promise.all(['.plot-card__body', '.plot-card__open', '.plot-card__status', '.plot-card__match']
    .map((s) => card.locator(s).boundingBox()));
  expect(status.x, 'the status is right of the name').toBeGreaterThan(name.x + name.width - 1);
  expect(match.y, 'the match box is under the card').toBeGreaterThanOrEqual(body.y + body.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no sideways scrolling').toBeLessThanOrEqual(390);
  await expectNoProblems(page);
});

// main.jsx: iOS zooms into text fields when they're tapped, unless the
// viewport says maximum-scale=1. Other phones keep the plain setting, since
// there it would also block pinch zoom.
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
test('iPhones get maximum-scale=1, so tapping a field doesn\'t zoom; other phones don\'t', async ({ browser }) => {
  const viewport = (page) => page.locator('meta[name="viewport"]').getAttribute('content');
  const iphone = await pageAs(browser, server, null, { ...PHONE, userAgent: IPHONE_UA });
  await iphone.goto('/market');
  expect(await viewport(iphone)).toContain('maximum-scale=1');
  const android = await pageAs(browser, server, null, PHONE);
  await android.goto('/market');
  expect(await viewport(android)).not.toContain('maximum-scale');
  await expectNoProblems(iphone);
  await expectNoProblems(android);
});

test('a search that finds a tag marks it among the shop\'s categories, not as a snippet', async ({ browser }) => {
  const { tags } = (await server.as(null).get('/api/tags')).body;
  const id = (name) => tags.find((t) => t.name === name).id;
  await edit(server.as, 'ModTester', 'corridors-1', { tag_ids: [id('Rental'), id('Potions')] });
  const page = await pageAs(browser, server, null, DESKTOP);
  await page.goto('/market');
  const box = page.getByPlaceholder('Search shops');
  const card = page.locator('.plot-card', { has: page.locator('[data-plot-id="corridors-1"]') });
  const chips = card.getByRole('list', { name: 'Tags' }).getByRole('listitem');

  await box.fill('potion'); // only its Potions tag says it ("Potion" is its alias)
  await expect(chips).toHaveText(['Rental', 'Potions (matches)']);
  await expect(card.locator('.plot-card__field'), 'no "Tag:" line').toHaveCount(0);

  await box.fill('slimey'); // in its About: the categories still show
  await expect(card.locator('.plot-card__field')).toHaveText('About:');
  await expect(chips).toHaveText(['Rental']);
  await expectNoProblems(page);
});
