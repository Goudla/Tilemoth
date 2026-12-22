// When the app hits an error it sends one anonymous report to api/error (allowed by the
// security policy) holding only the message, the stack and the version.
const { test, expect } = require('@playwright/test');

test('an error in the app sends one anonymous report', async ({ page }) => {
  const reports = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/error')) reports.push(r.postData()); });
  await page.goto('/');
  await page.locator('#pname').fill('Sam');
  await page.locator('#padd').click();
  await expect(page.locator('.tile').first()).toBeVisible();
  await page.evaluate(() => { setTimeout(() => { throw new Error('test boom'); }); setTimeout(() => { throw new Error('test boom'); }); });
  await expect.poll(() => reports.length).toBe(1);
  await page.waitForTimeout(300);
  expect(reports.length).toBe(1);
  const body = JSON.parse(reports[0]);
  expect(Object.keys(body).sort()).toEqual(['m', 's', 'v']);
  expect(body.m).toContain('test boom');
  expect(reports[0]).not.toContain('Sam');
});
