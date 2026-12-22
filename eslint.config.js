// Lint catches real mistakes (undefined names, unused or unreachable code), not style.
// The app is plain scripts that tools/build.js joins into one page: each src file defines one
// top-level name that the others use, listed in `shared`.
const js = require('@eslint/js');
const globals = require('globals');

const unused = { args: 'none', caughtErrors: 'none' };
const shared = Object.fromEntries(
  ['TM_CONFIG', 'TM_IMAGES', 'TM_SCENES', 'TM_PICTURES', 'TM_ECO', 'TM_PAY', 'TM_FEED', 'tmRaster', 'tmCheckPicture', 'TM_REPORT'].map((n) => [n, 'readonly'])
);

module.exports = [
  { ignores: ['site/', 'out/', 'node_modules/', 'e2e-report/', 'e2e-results/'] },
  js.configs.recommended,
  { rules: { 'no-empty': ['error', { allowEmptyCatch: true }], 'no-unused-vars': ['error', unused] } },
  {
    files: ['src/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: { ...globals.browser, ...shared, module: 'readonly' } },
    rules: {
      // each file defines its shared name at the top level, and only app.js uses them all
      'no-redeclare': ['error', { builtinGlobals: false }],
      'no-unused-vars': ['error', { ...unused, vars: 'local' }],
    },
  },
  { files: ['src/app.js'], rules: { 'no-unused-vars': ['error', unused] } },
  { files: ['tools/sw.template.js'], languageOptions: { sourceType: 'script', globals: { ...globals.serviceworker, __ASSETS__: 'readonly' } } },
  // Cloudflare Pages Functions and the code they share run as modules in a worker
  { files: ['functions/**/*.js', 'server/**/*.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.serviceworker } } },
  // end-to-end specs run code in the page too
  { files: ['e2e/**/*.js'], languageOptions: { globals: { ...globals.browser } } },
  {
    files: ['tools/**/*.js', 'test/**/*.js', 'e2e/**/*.js', '*.js'],
    ignores: ['tools/sw.template.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
  },
  { files: ['test/**/*.mjs'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node } } },
];
