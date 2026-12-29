// How long the list takes to catch up with a search, on a slowed-down CPU
// (like an older laptop). Not part of the normal run: it measures, it doesn't
// pass or fail. Run it with
//   PERF=1 npx playwright test perf.spec.js
// and compare the numbers before and after a change to the list.

import { test } from '@playwright/test';
import { DESKTOP, PHONE, pageAs, serverForFile } from './helpers.js';

test.skip(!process.env.PERF, 'set PERF=1 to measure');

const server = serverForFile();
const SLOWDOWN = 4; // Chrome's "4x slowdown" setting
const WORDS = ['p', 'po', 'pot', 'potion', 'po', '', 'ore', 'frost', ''];

async function measure(browser, options, label) {
  const page = await pageAs(browser, server, null, options);
  await page.goto('/market');
  await page.locator('[data-plot-id]').first().waitFor();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
  const box = page.locator('.toolbar input').first();
  const times = [];
  for (const word of WORDS) {
    // From the change to the list settling: no DOM changes for 300 ms.
    times.push(await box.evaluate(async (input, w) => {
      const start = performance.now();
      let last = start;
      const watcher = new MutationObserver(() => { last = performance.now(); });
      watcher.observe(document.querySelector('main'), { subtree: true, childList: true, attributes: true, characterData: true });
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(input, w);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      while (performance.now() - last < 300) await new Promise((r) => setTimeout(r, 50));
      watcher.disconnect();
      // Minus the search's own 150 ms pause after typing (SEARCH_PAUSE_MS).
      return Math.max(0, Math.round(last - start - 150));
    }, word));
  }
  await box.fill('');
  const sorted = [...times].sort((a, b) => a - b);
  console.log(`${label}: median ${sorted[Math.floor(sorted.length / 2)]} ms, worst ${sorted.at(-1)} ms (${times.join(', ')})`);
  await page.context().close();
}

test('search updates on a slow CPU', async ({ browser }) => {
  await measure(browser, DESKTOP, 'desktop');
  await measure(browser, PHONE, 'phone');
});
