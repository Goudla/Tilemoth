// Pictures published from the backend (src/feed.js), with /api answered by the test itself.
// @smoke checks the live backend answers; the rest run against the local copy.
const { test, expect } = require('@playwright/test');

const DAY = new Date('2026-12-21T10:00:00');
const calm = { 'tm:settings': JSON.stringify({ seenColour: true, sound: false, calm: true }) };
const pic = (id, tier, name) => ({ id, name, tier, w: 16, h: 16, pal: [['#ff8a2a', 'Orange'], ['#26306b', 'Night'], ['#f6f3ec', 'White']], d: Array.from({ length: 256 }, (_, i) => String(((i % 16) >> 2) % 3)).join('') });
const PICS = [
  { p: pic('e2e-today', 0, 'Daily fox'), date: '2026-12-21' },
  { p: pic('e2e-week', 1, 'Beach hut'), date: '2026-12-18' },
  { p: pic('e2e-tomorrow', 0, 'Not yet'), date: '2026-12-22' },
];
async function serveFeed(page, list = PICS) {
  const hits = [];
  await page.route('**/api/feed', (r) => { hits.push('feed'); r.fulfill({ json: { v: 1, pictures: list.map(({ p, date }) => ({ id: p.id, name: p.name, tier: p.tier, date, hash: 'aaaaaaaaaa' + p.id.length.toString().padStart(2, '0'), w: p.w, h: p.h })), retired: [] } }); });
  await page.route('**/api/pic/**', (r) => { const id = decodeURIComponent(new URL(r.request().url()).pathname.split('/').pop()); const hit = list.find(({ p }) => p.id === id); hits.push(id); hit ? r.fulfill({ json: hit.p }) : r.fulfill({ status: 404, json: {} }); });
  return hits;
}
async function start(page) {
  await page.clock.setFixedTime(DAY);
  await page.addInitScript((s) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v)); } }, calm);
  await page.goto('/');
  await page.locator('#pname').fill('Ava');
  await page.locator('#padd').click();
  await expect(page.locator('#home')).toHaveClass(/on/);
}

test("published pictures appear without a release, and today's is the picture of the day", async ({ page }) => {
  const hits = await serveFeed(page);
  page.on('console', (m) => { if (m.type() !== 'log') console.log('page:', m.text()); });
  await start(page);
  // the feed arrives after start-up; wait for it rather than racing it
  await page.waitForFunction(() => window.__tm.PICS.some((p) => p.feed), null, { timeout: 15000 });
  await expect(page.locator('.continue.daily')).toHaveAttribute('data-id', 'e2e-today');
  await expect(page.locator('.continue.daily')).toContainText('Daily fox');
  const tile = page.locator('#home [data-id="e2e-week"]:not(.daily)');
  await expect(tile).toBeVisible();
  await expect(tile).toContainText('NEW');
  await expect(page.locator('#home [data-id="e2e-tomorrow"]')).toHaveCount(0);
  expect(hits).toContain('feed');
  // colour two squares of today's picture
  await page.locator('.continue.daily').click();
  await expect(page.locator('#play')).toHaveClass(/on/);
  await page.evaluate(() => { window.__tm.fillCell(0); window.__tm.fillCell(1); window.__tm.afterFill(); });
  await page.waitForTimeout(700);
  // reload with the backend gone: the pictures come from the device, progress intact
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route('**/api/**', (r) => r.abort());
  await page.reload();
  await expect(page.locator('#play')).toHaveClass(/on/);
  expect(await page.evaluate(() => window.__tm.G && window.__tm.G.pic.id)).toBe('e2e-today');
  expect(await page.evaluate(() => window.__tm.G.order.length)).toBeGreaterThanOrEqual(1);
});

test('with no backend the app shows its built-in pictures and no error', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: 'down' }));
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
