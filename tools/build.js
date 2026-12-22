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
const js = [config, R('picture-check.js'), R('raster.js'), R('pictures.js'), R('scenes.js'), R('images.js'), R('feed.js'), R('economy.js'), R('pay.js'), R('app.js')].join('\n;\n');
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
const statics = ['manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'privacy.html'];
// The version is a hash of everything the app ships, so any change makes a new
// sw.js, which is what tells installed copies that an update is waiting.
const swSrc = fs.readFileSync(path.join(__dirname, 'sw.template.js'), 'utf8');
const h = crypto.createHash('sha256').update(html).update(swSrc);
statics.forEach((f) => h.update(fs.readFileSync(path.join(site, f))));
const version = h.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(site, 'index.html'), html.split('__VERSION__').join(version));
const sw = swSrc
  .replace('__VERSION__', version)
  .replace('__ASSETS__', JSON.stringify(['./', ...statics]));
fs.writeFileSync(path.join(site, 'sw.js'), sw);
fs.writeFileSync(path.join(site, '_headers'), [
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
