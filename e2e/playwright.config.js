// End-to-end tests in real browsers: WebKit as an iPhone (390pt, touch) and an iPad,
// plus Chromium for the offline and update checks. WebKit runs with the service worker blocked, so an
// update banner can't appear in the middle of a journey or a screenshot.
// E2E_URL runs the smoke tests against a deployed site instead of the local copy.
const { defineConfig, devices } = require('@playwright/test');
const live = process.env.E2E_URL;
module.exports = defineConfig({
  testDir: '.',
  timeout: 45000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: '../e2e-report' }]] : 'list',
  outputDir: '../e2e-results',
  snapshotPathTemplate: '{testDir}/snapshots/{projectName}/{arg}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled', caret: 'hide' } },
  use: { baseURL: live || 'http://127.0.0.1:4173' },
  webServer: live ? undefined : { command: 'node tools/build.js site && node e2e/server.js', cwd: '..', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI },
  projects: live
    ? [{ name: 'live-iphone', use: { ...devices['iPhone 13'], browserName: 'webkit' }, grep: /@smoke/ }]
    : [
        { name: 'iphone', use: { ...devices['iPhone 13'], browserName: 'webkit', serviceWorkers: 'block' }, grepInvert: /@sw|@ipad-only/ },
        { name: 'ipad', use: { ...devices['iPad (gen 7)'], browserName: 'webkit', serviceWorkers: 'block' }, grep: /@ipad/ },
        { name: 'chromium', use: { ...devices['Pixel 7'], browserName: 'chromium' }, grep: /@sw/ },
      ],
});
