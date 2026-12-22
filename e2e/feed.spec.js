// Pictures published from the backend (src/feed.js). The local test server answers /api from
// e2e/fixtures/feed.json for tests that set the e2e-feed cookie. @smoke checks the live backend.
const { test, expect } = require('@playwright/test');

const DAY = new Date('2026-12-21T10:00:00');
const calm = { 'tm:settings': JSON.stringify({ seenColour: true, sound: false, calm: true }) };
async function start(page) {
  await page.clock.setFixedTime(DAY);
  await page.addInitScript((s) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v)); } }, calm);
  await page.goto('/');
  await page.locator('#pname').fill('Ava');
  await page.locator('#padd').click();
  await expect(page.locator('#home')).toHaveClass(/on/);
}
const feedOn = (context, baseURL, on) => (on ? context.addCookies([{ name: 'e2e-feed', value: '1', url: baseURL }]) : context.clearCookies());

test("published pictures appear without a release, and today's is the picture of the day", async ({ page, context, baseURL }) => {
  test.skip(!!process.env.E2E_URL, 'local server only');
  page.on('console', (m) => { if (m.type() !== 'log') console.log('page:', m.text()); });
  await feedOn(context, baseURL, true);
  await start(page);
  await page.waitForFunction(() => window.__tm.PICS.some((p) => p.feed), null, { timeout: 15000 });
  await expect(page.locator('.continue.daily')).toHaveAttribute('data-id', 'e2e-today');
  await expect(page.locator('.continue.daily')).toContainText('Daily fox');
  const tile = page.locator('#home [data-id="e2e-week"]:not(.daily)');
  await expect(tile).toBeVisible();
  await expect(tile).toContainText('NEW');
  // colour two squares of today's picture
  await page.locator('.continue.daily').click();
  await expect(page.locator('#play')).toHaveClass(/on/);
  await page.evaluate(() => { window.__tm.fillCell(0); window.__tm.fillCell(1); window.__tm.afterFill(); });
  await page.waitForTimeout(700);
  // reload with the backend gone: the pictures come from the device, progress intact
  await feedOn(context, baseURL, false);
  await page.reload();
  await expect(page.locator('#play')).toHaveClass(/on/);
  expect(await page.evaluate(() => window.__tm.G && window.__tm.G.pic.id)).toBe('e2e-today');
  expect(await page.evaluate(() => window.__tm.G.order.length)).toBeGreaterThanOrEqual(1);
});

test('with no backend the app shows its built-in pictures and no error', async ({ page }) => {
  test.skip(!!process.env.E2E_URL, 'local server only');
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await expect(page.locator('.tile').first()).toBeVisible();
  await expect(page.locator('.continue.daily')).toBeVisible();
  expect(errors).toEqual([]);
});

test('@smoke the live backend lists published pictures', async ({ request, baseURL }) => {
  test.skip(!process.env.E2E_URL, 'live only');
  const res = await request.get(baseURL + '/api/feed');
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(Array.isArray(body.pictures)).toBe(true);
  for (const m of body.pictures.slice(-3)) {
    const p = await request.get(`${baseURL}/api/pic/${m.id}?h=${m.hash}`);
    expect(p.status()).toBe(200);
  }
});
