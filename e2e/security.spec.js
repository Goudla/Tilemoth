// The Content Security Policy blocks anything the app didn't ship from running or sending data.
// This walks the main screens and fails if the policy blocked anything the app itself needs.
const { test, expect } = require('@playwright/test');

test('@smoke the security policy blocks nothing the app needs', async ({ page }) => {
  const blocked = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) blocked.push(m.text()); });
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  const res = await page.goto('/');
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
  if (process.env.E2E_URL) expect(res.headers()['x-content-type-options']).toBe('nosniff');

  await page.locator('#pname').fill('Sam');
  await page.locator('#padd').click();
  await expect(page.locator('.tile').first()).toBeVisible();
  await page.evaluate(() => window.__tm.go('lighthouse-bay'));
  await expect(page.locator('#play')).toHaveClass(/on/);
  await page.waitForTimeout(300);

  expect([...blocked, ...(await page.evaluate(() => window.__csp))]).toEqual([]);
});
