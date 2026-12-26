// node tools/build.js        -> out/index.html (single file, used for the Claude artifact)
// node tools/build.js site   -> site/index.html, site/sw.js, site/_headers (Cloudflare Pages)
// site/manifest.webmanifest and site/icon-*.png are kept as committed files.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
const SITE = process.argv[2] === 'site';
const css = R('app.css');
// payments stay off unless the build is told otherwise (TM_PAYMENTS=web for a Paddle checkout, native for the store apps)
const PAY = process.env.TM_PAYMENTS || '';
const config = `window.TM_CONFIG = ${JSON.stringify({ payments: !!PAY, provider: PAY || 'none' })};`;
const js = [config, R('report.js'), R('picture-check.js'), R('raster.js'), R('pictures.js'), R('scenes.js'), R('images.js'), R('feed.js'), R('economy.js'), R('pay.js'), R('app.js')].join('\n;\n');
if (js.includes('</script')) throw new Error('script close tag in js');
const head = SITE ? [
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="apple-touch-icon" href="icon-180.png">',
  '<link rel="icon" href="icon-192.png">',
  '<script>window.TM_SW = "sw.js"; window.TM_VERSION = "__VERSION__";</script>',
].join('\n') : '';
let html = R('index.template.html');
html = html.replace('<!--HEADLINKS-->', head).split('/*CSS*/').join(css).replace('/*JS*/', () => js);

if (!SITE) {
  const out = path.join(ROOT, 'out');
  fs.mkdirSync(out, { recursive: true });
  const name = process.env.TM_OUT || 'index.html';
  fs.writeFileSync(path.join(out, name), html);
  console.log('wrote', path.join(out, name), html.length);
  return;
}

const site = path.join(ROOT, 'site');
// Content Security Policy: the page may only run its own inline scripts (by hash) and load from
// its own origin, so nothing injected into it can run or send data anywhere. It goes in a meta tag
// so the end-to-end tests run under it too. Styles stay 'unsafe-inline' because the app sets
// style attributes in markup it builds; that can't run code. Turning on web payments (TM_PAYMENTS=web)
// will need the checkout's script and frame origins added here.
const CSP_RULES = [
  "default-src 'self'",
  "script-src __SCRIPTS__",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "font-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
];
const csp = (page) => {
  const hashes = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
  return CSP_RULES.join('; ').replace('__SCRIPTS__', hashes.join(' '));
};
const statics = ['manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'privacy.html'];
// The version is a hash of everything the app ships, so any change makes a new
// sw.js, which is what tells installed copies that an update is waiting.
const swSrc = fs.readFileSync(path.join(__dirname, 'sw.template.js'), 'utf8');
const h = crypto.createHash('sha256').update(html).update(swSrc);
statics.forEach((f) => h.update(fs.readFileSync(path.join(site, f))));
h.update(CSP_RULES.join(';'));
const version = h.digest('hex').slice(0, 10);
const page = html.split('__VERSION__').join(version);
fs.writeFileSync(path.join(site, 'index.html'), page.replace('<meta charset="utf-8">', (m) => `${m}\n<meta http-equiv="Content-Security-Policy" content="${csp(page)}">`));
const sw = swSrc
  .replace('__VERSION__', version)
  .replace('__ASSETS__', JSON.stringify(['./', ...statics]));
fs.writeFileSync(path.join(site, 'sw.js'), sw);
fs.writeFileSync(path.join(site, '_headers'), [
  '/*',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: no-referrer',
  '  X-Frame-Options: DENY',
  "  Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  '  Permissions-Policy: camera=(self), microphone=(), geolocation=(), usb=(), bluetooth=(), serial=(), hid=()',
  '  Cross-Origin-Opener-Policy: same-origin',
  '/',
  '  Cache-Control: no-cache',
  '/index.html',
  '  Cache-Control: no-cache',
  '/sw.js',
  '  Cache-Control: no-cache',
  '/manifest.webmanifest',
  '  Cache-Control: no-cache',
  '',
].join('\n'));
console.log('wrote site/ version', version, html.length);
