// When the app hits an error it sends one anonymous report to api/error (allowed by the
// security policy) holding only the message, the stack and the version.
const { test, expect } = require('@playwright/test');

test('an error in the app sends one anonymous report', async ({ page }) => {
  const requests = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/error')) requests.push(r.url()); });
  // keep a copy of what the app hands to sendBeacon (WebKit doesn't show beacon bodies to Playwright)
  await page.addInitScript(() => {
    window.__beacons = [];
    const send = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => { data.text().then((t) => window.__beacons.push(t)); return send(url, data); };
  });
  await page.goto('/');
  await page.locator('#pname').fill('Sam');
  await page.locator('#padd').click();
  await expect(page.locator('.tile').first()).toBeVisible();
  await page.evaluate(() => { setTimeout(() => { throw new Error('test boom'); }); setTimeout(() => { throw new Error('test boom'); }); });
  await expect.poll(() => requests.length).toBe(1);
  await page.waitForTimeout(300);
  expect(requests.length).toBe(1);
  const sent = await page.evaluate(() => window.__beacons);
  expect(sent.length).toBe(1);
  const body = JSON.parse(sent[0]);
  expect(Object.keys(body).sort()).toEqual(['m', 's', 'v']);
  expect(body.m).toContain('test boom');
  expect(sent[0]).not.toContain('Sam');
});
