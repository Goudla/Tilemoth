// Tilemoth service worker. tools/build.js fills in VERSION and ASSETS.
// It caches the app so it opens offline, and waits to take over until the
// page asks (the "Update" button), so a new version never swaps in mid-picture.
// Progress lives in localStorage, which updates never touch.
const VERSION = 'a110c7dc9a';
const CACHE = 'tilemoth-' + VERSION;
const ASSETS = ["./","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","privacy.html"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tilemoth-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.endsWith('/sw.js')) return;
  // Pages turns /index.html into /, so the app shell is cached once, as './'. Other pages, like the
  // privacy page, are their own files.
  const scope = new URL(self.registration.scope).pathname;
  const shell = req.mode === 'navigate' && (url.pathname === scope || url.pathname === scope + 'index.html');
  const key = shell ? new URL('./', self.registration.scope).href : req;
  e.respondWith(
    caches.open(CACHE)
      .then((c) => c.match(key, { ignoreSearch: true }))
      .then((hit) => (hit ? clean(hit) : fetch(req)))
  );
});

// Pages answers /privacy.html with a redirect to /privacy, so the cached copy is a redirected
// response, and browsers refuse to show one of those for a page. A fresh copy of it is fine.
function clean(res) {
  if (!res.redirected) return res;
  return res.blob().then((b) => new Response(b, { status: res.status, statusText: res.statusText, headers: res.headers }));
}
