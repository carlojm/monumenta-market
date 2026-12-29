import { test } from '@playwright/test';
const S = '/tmp/claude-1000/s/782862663830/scratchpad';
for (const rm of ['no-preference', 'reduce']) test(rm, async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: rm });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('http://localhost:5173/lander');
  const sec = page.locator('section[aria-labelledby="lander-dynmap-title"]');
  await sec.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const where = (sel) => sec.locator(sel).evaluateAll((cs) => cs.map((c) => { const b = c.getBoundingClientRect(); const s = c.ownerSVGElement.getBoundingClientRect(); const inside = b.x >= s.x - 2 && b.right <= s.right + 2 && b.y >= s.y - 2 && b.bottom <= s.bottom + 2; return `${Math.round(b.x - s.x)},${Math.round(b.y - s.y)}${inside ? '' : '(OUT)'}`; }).join(' '));
  for (let i = 0; i < 4; i++) { await page.waitForTimeout(1500); console.log(rm, `t${i}`, await where('[data-walker]')); }
  await sec.locator('.search-demo__try button').first().click();
  await page.waitForTimeout(200);
  await sec.screenshot({ path: `${S}/dyn4-grow-${rm}.png` });
  await page.waitForTimeout(800);
  console.log(rm, 'ring', await where('.dynmap-demo__ring'), 'line visible', await sec.locator('.dynmap-demo__route').evaluate((l) => l.style.visibility !== 'hidden'));
  await sec.screenshot({ path: `${S}/dyn4-${rm}.png` });
  console.log(rm, 'errors', errors.length ? errors.join(' / ').slice(0, 300) : 'none');
  await ctx.close();
});
