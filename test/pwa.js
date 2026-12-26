// Dependency-free checks of the service worker and the update banner logic.
// node test/pwa.js   (run node tools/build.js site first)
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log('ok', m); };

// ---------- service worker
function makeSW(src) {
  const stores = new Map(), handlers = {};
  const mkCache = (name) => { if (!stores.has(name)) stores.set(name, new Map()); const m = stores.get(name); return {
    addAll: async (reqs) => reqs.forEach((r) => m.set(new URL(r.url || r, 'https://t.example/').href, { body: 'cached ' + (r.url || r) })),
    match: async (k, o) => { let u = new URL(typeof k === 'string' ? k : k.url, 'https://t.example/'); if (o && o.ignoreSearch) u.search = ''; return m.get(u.href); },
  }; };
  const self = {
    location: new URL('https://t.example/sw.js'), registration: { scope: 'https://t.example/' },
    skipped: false, claimed: false,
    addEventListener: (t, f) => (handlers[t] = f), skipWaiting() { this.skipped = true; },
    clients: { claim: async () => { self.claimed = true; } },
  };
  const caches = { open: async (n) => mkCache(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) };
  class Request { constructor(u) { this.url = new URL(u, 'https://t.example/').href; } }
  class Response { constructor(b, o) { this.body = b; this.status = o.status; this.redirected = false; } }
  const fetch = async (r) => ({ body: 'network ' + (r.url || r) });
  vm.runInNewContext(src, { self, caches, Request, Response, fetch, URL, Promise });
  const fire = async (t, ev = {}) => { let p = null; await handlers[t]({ ...ev, waitUntil: (x) => (p = x), respondWith: (x) => (p = x) }); return p && (await p); };
  return { self, stores, fire, handlers };
}
const sw = fs.readFileSync(path.join(ROOT, 'site', 'sw.js'), 'utf8');
const ver = sw.match(/VERSION = '(\w+)'/)[1];
const html = fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8');
// ---------- headers: the camera is allowed for this site only (the photo camera), everything else stays off
{
  const hd = fs.readFileSync(path.join(ROOT, 'site', '_headers'), 'utf8'), pp = (hd.match(/Permissions-Policy: (.*)/) || [])[1] || '';
  ok(/camera=\(self\)/.test(pp), 'Permissions-Policy lets this site, and only this site, use the camera');
  ok(['microphone', 'geolocation', 'usb', 'bluetooth', 'serial', 'hid'].every((f) => pp.includes(`${f}=()`)), 'microphone, location and the rest stay off');
}
ok(html.includes(`TM_VERSION = "${ver}"`), 'page and service worker carry the same version');
ok(!html.includes('__VERSION__') && !sw.includes('__'), 'no unfilled placeholders');
(async () => {
  const S = makeSW(sw);
  S.stores.set('tilemoth-old', new Map()); S.stores.set('other-app', new Map());
  await S.fire('install');
  const c = S.stores.get('tilemoth-' + ver);
  ok(c && c.has('https://t.example/') && c.has('https://t.example/icon-512.png') && c.has('https://t.example/manifest.webmanifest') && c.has('https://t.example/privacy.html'), 'install caches the app shell, manifest, icons and privacy page');
  ok(!S.self.skipped, 'new version waits instead of taking over by itself');
  await S.fire('activate');
  ok(!S.stores.has('tilemoth-old') && S.stores.has('other-app') && S.self.claimed, 'activate drops old Tilemoth caches only');
  let r = await S.fire('fetch', { request: { method: 'GET', mode: 'navigate', url: 'https://t.example/?x=1#pic' } });
  ok(r && r.body.startsWith('cached'), 'opening the app offline serves the cached page');
  r = await S.fire('fetch', { request: { method: 'GET', mode: 'navigate', url: 'https://t.example/privacy.html' } });
  ok(r && r.body.includes('privacy'), 'the privacy page opens as itself, not as the app');
  // Pages redirects privacy.html to /privacy, so the cached copy says it was redirected.
  c.set('https://t.example/privacy.html', { body: 'cached privacy', status: 200, redirected: true, blob: async () => 'cached privacy' });
  r = await S.fire('fetch', { request: { method: 'GET', mode: 'navigate', url: 'https://t.example/privacy.html' } });
  ok(r && r.redirected === false && r.body === 'cached privacy', 'a redirected cached page is served as a fresh copy browsers will show');
  r = await S.fire('fetch', { request: { method: 'GET', mode: 'navigate', url: 'https://t.example/other.html' } });
  ok(r && r.body.startsWith('network'), 'other pages go to the network');
  r = await S.fire('fetch', { request: { method: 'GET', mode: 'no-cors', url: 'https://t.example/icon-192.png' } });
  ok(r.body.startsWith('cached'), 'icons come from the cache');
  r = await S.fire('fetch', { request: { method: 'GET', mode: 'no-cors', url: 'https://t.example/other.png' } });
  ok(r.body.startsWith('network'), 'unknown files go to the network');
  r = await S.fire('fetch', { request: { method: 'GET', mode: 'no-cors', url: 'https://t.example/sw.js' } });
  ok(r === null, 'sw.js itself is never served from the cache');
  r = await S.fire('fetch', { request: { method: 'GET', mode: 'cors', url: 'https://elsewhere.example/a' } });
  ok(r === null, 'other sites are left alone');
  await S.fire('message', { data: { type: 'SKIP_WAITING' } });
  ok(S.self.skipped, 'Update button message lets the new version take over');

  // ---------- update banner logic, pulled from src/app.js
  const app = fs.readFileSync(path.join(ROOT, 'src', 'app.js'), 'utf8');
  const block = app.slice(app.indexOf('function standalone()'), app.indexOf('// ============================================================ boot'));
  const el = (on) => { const s = new Set(on ? ['on'] : []); const l = {}; return { setAttribute() {}, classList: { contains: (c) => s.has(c), toggle: (c, v) => (v ? s.add(c) : s.delete(c)) }, addEventListener: (t, f) => (l[t] = f), l }; };
  const els = { upd: el(), 'upd-go': el(), home: el(true), veil: el() };
  const swl = {}; let reloads = 0, saved = 0, posted = null, intervals = 0;
  const waiting = { postMessage: (m) => (posted = m) };
  const reg = { waiting: null, installing: null, l: {}, addEventListener(t, f) { this.l[t] = f; }, update: async () => {} };
  const ctx = {
    $: (id) => els[id], G: null, flushSave: () => saved++, matchMedia: () => ({ matches: false }),
    location: { reload: () => reloads++ }, setTimeout: (f) => f(), setInterval: () => intervals++, addEventListener() {}, store: { get: () => null, set() {} }, toast() {}, console,
    document: { hidden: false, addEventListener() {} }, window: { TM_SW: 'sw.js' },
    navigator: { serviceWorker: { controller: {}, register: async () => reg, addEventListener: (t, f) => (swl[t] = f) } },
  };
  vm.runInNewContext(block + '\n;this.pwaInit = pwaInit; this.updShow = updShow; this.upd = upd;', ctx);
  ctx.pwaInit(); await new Promise((r) => setImmediate(r));
  ok(!els.upd.classList.contains('on') && intervals === 1, 'no banner until there is an update; checks every 2 minutes');
  const w = { state: 'installing', l: {}, addEventListener(t, f) { this.l[t] = f; } };
  reg.installing = w; reg.l.updatefound(); w.state = 'installed'; reg.waiting = Object.assign(w, waiting); w.l.statechange();
  ok(els.upd.classList.contains('on'), 'banner shows on the pictures screen when a new version is ready');
  els.home.classList.toggle('on', false); ctx.updShow();
  ok(!els.upd.classList.contains('on'), 'banner hides while a picture is being coloured');
  els.home.classList.toggle('on', true); ctx.updShow();
  ok(els.upd.classList.contains('on'), 'banner comes back on the pictures screen');
  ctx.G = {}; els['upd-go'].l.click();
  ok(saved === 1, 'progress is saved before updating');
  ok(posted && posted.type === 'SKIP_WAITING', 'Update tells the waiting version to take over');
  ok(reloads >= 1, 'page reloads into the new version');
  console.log('ALL PASSED', pass);
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
