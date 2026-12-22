// Published pictures (src/feed.js and its hooks in app.js), with a fake server and Cache Storage.
// node test/feed.js (after node tools/build.js)
const { make, wait } = require('./harness');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const day = (offset) => { const d = new Date(Date.now() + offset * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// a small valid picture: a 12x12 checker of three colours
const pic = (id, tier = 0, name = 'Test ' + id) => ({ id, name, tier, w: 12, h: 12, pal: [['#ff8a2a', 'Orange'], ['#26306b', 'Night'], ['#f6f3ec', 'White']], d: Array.from({ length: 144 }, (_, i) => String((i + (i / 12 | 0)) % 3)).join('') });

function server(list) {
  const state = { list, requests: [], up: true, retired: [] };
  state.fetch = async (url) => {
    const u = String(url); state.requests.push(u);
    if (!state.up) throw new TypeError('offline');
    if (u.endsWith('api/feed')) return new Response(JSON.stringify({ v: 1, pictures: state.list.map(({ p, date }) => ({ id: p.id, name: p.name, tier: p.tier, date, hash: 'h' + p.id, w: p.w, h: p.h })), retired: state.retired }), { headers: { 'content-type': 'application/json' } });
    const m = u.match(/api\/pic\/([^?]+)\?h=(.+)$/);
    const hit = m && state.list.find(({ p }) => p.id === decodeURIComponent(m[1]) && 'h' + p.id === m[2]);
    return hit ? new Response(JSON.stringify(hit.p), { headers: { 'content-type': 'application/json' } }) : new Response('{"error":"not found"}', { status: 404, headers: { 'content-type': 'application/json' } });
  };
  return state;
}
// Cache Storage that survives "reloads" within one test, like the real one
function cacheStorage() {
  const stores = new Map();
  const key = (r) => new URL(typeof r === 'string' ? r : r.url, 'https://x.test/').href;
  return { stores, open: async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async (r) => { const v = m.get(key(r)); return v ? new Response(v.body, { headers: v.headers }) : undefined; },
      put: async (r, res) => { m.set(key(r), { body: await res.text(), headers: { 'content-type': 'application/json' } }); },
      delete: async (r) => m.delete(key(r)),
      keys: async () => [...m.keys()].map((url) => ({ url })),
    };
  } };
}
async function start(srv, caches, storage) {
  const env = make(storage, 390, 844, undefined, (win) => { win.fetch = srv.fetch; win.caches = caches; win.Response = Response; win.AbortController = AbortController; });
  await wait(60);
  const { doc } = env;
  if (doc.getElementById('pname')) { doc.getElementById('pname').value = 'Ava'; doc.getElementById('padd').click(); }
  await wait(120);
  return env;
}
const names = (doc) => [...doc.querySelectorAll('#home [data-id]')].map((b) => b.dataset.id);

(async () => {
  const caches = cacheStorage();
  const srv = server([
    { p: pic('feed-old', 1), date: day(-30) },
    { p: pic('feed-week', 2), date: day(-3) },
    { p: pic('feed-today', 0), date: day(0) },
    { p: pic('feed-tomorrow', 0), date: day(1) },
    { p: Object.assign(pic('feed-broken'), { d: 'zz' }), date: day(-1) },
  ]);
  let { win, doc, errors } = await start(srv, caches);
  const T = win.__tm;
  const ids = T.PICS.map((p) => p.id);
  ok(ids.includes('feed-old') && ids.includes('feed-week') && ids.includes('feed-today'), 'published pictures join the pictures list');
  ok(!ids.includes('feed-tomorrow'), "a picture dated tomorrow waits for the player's own date");
  ok(!ids.includes('feed-broken'), 'a picture with broken data is left out');
  ok(ids.includes('dragon-hatchling'), 'built-in pictures are still there');
  ok(T.dailyPicture(JSON.parse(win.localStorage.getItem('tm:players'))[0].id).id === 'feed-today', "today's published picture is the picture of the day");
  const daily = doc.querySelector('.continue.daily');
  ok(daily && daily.dataset.id === 'feed-today', "the home screen's Today card shows it");
  const tile = (id) => doc.querySelector(`#home [data-id="${id}"]:not(.daily)`);
  ok(tile('feed-week') && /NEW/.test(tile('feed-week').textContent), 'a picture from this week is marked NEW');
  ok(tile('feed-old') && !/NEW/.test(tile('feed-old').textContent), 'a month-old picture is not marked NEW for a new player');
  const sec = names(doc).filter((id) => !doc.querySelector(`#home [data-id="${id}"]`).classList.contains('daily'));
  ok(sec.indexOf('feed-week') >= 0 && sec.indexOf('feed-week') < sec.indexOf('dragon-hatchling'), 'published pictures lead the list, ahead of built-in ones');
  ok(errors.length === 0, 'no errors: ' + errors.join(' | '));

  // colour a published picture, then reload with no network: it opens from the device, progress intact
  T.openPicture('feed-today'); await wait(30);
  T.fillCell(0); T.fillCell(1); T.afterFill && T.afterFill(); await wait(10);
  win.dispatchEvent(new win.Event('pagehide')); await wait(10);
  const saved = {}; for (let i = 0; i < win.localStorage.length; i++) { const k = win.localStorage.key(i); saved[k] = win.localStorage.getItem(k); }
  srv.up = false;
  ({ win, doc, errors } = await start(srv, caches, saved));
  const T2 = win.__tm;
  ok(T2.PICS.some((p) => p.id === 'feed-today'), 'offline, published pictures load from the device');
  const prog = Object.keys(saved).find((k) => k.endsWith(':feed-today'));
  ok(prog && JSON.parse(saved[prog]).o.length > 0, 'progress on a published picture is saved');
  win.location.hash = 'feed-today'; await wait(40);
  ok(T2.G && T2.G.pic.id === 'feed-today' && T2.G.order.length >= 1, 'it reopens with the squares already painted');
  ok(errors.length === 0, 'no errors offline: ' + errors.join(' | '));

  // a picture missing from the list (a bad publish) stays on the device; a retired one goes
  srv.up = true; srv.list = srv.list.filter(({ p }) => p.id !== 'feed-old' && p.id !== 'feed-week');
  srv.retired = ['feed-old'];
  ({ win, doc, errors } = await start(srv, caches, saved));
  await wait(100);
  ok(win.__tm.PICS.some((p) => p.id === 'feed-week'), 'a picture missing from the list stays on the device');
  ok(!win.__tm.PICS.some((p) => p.id === 'feed-old'), 'a retired picture is removed from the device');
  ok(![...caches.stores.keys()].some((k) => k.startsWith('tilemoth-')), "its cache isn't one the service worker clears on update");

  // no backend at all (the e2e server, file://, a broken deploy): the app works as before
  const none = { fetch: async () => new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } }) };
  ({ win, doc, errors } = await start(none, cacheStorage()));
  ok(win.__tm.PICS.length > 5 && !win.__tm.PICS.some((p) => p.feed), 'with no backend, the built-in pictures still show');
  ok(errors.length === 0, 'no errors with no backend: ' + errors.join(' | '));
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
