// Pictures published after this version of the app was built. The app asks api/feed for the
// list, fetches each picture it doesn't have once, and keeps them in Cache Storage so they open
// offline. Built-in pictures never depend on it. Nothing about the player is sent.
const TM_FEED = (() => {
  // not "tilemoth-…": the service worker deletes those caches on every update
  const CACHE = 'tm-content-1';
  const LIST = 'api/feed';
  const picURL = (m) => `api/pic/${encodeURIComponent(m.id)}?h=${encodeURIComponent(m.hash)}`;
  const REFRESH_MS = 30 * 60 * 1000;
  const ok = () => typeof caches !== 'undefined' && typeof fetch === 'function' && /^https?:$/.test(location.protocol);
  const meta = (m) => m && typeof m.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.date) && typeof m.hash === 'string';
  const limit = (ms) => { if (typeof AbortController === 'undefined') return undefined; const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };

  // the pictures saved on this device, each with its date from the saved list
  async function saved(cache) {
    const res = await cache.match(LIST);
    if (!res) return [];
    const list = ((await res.json()).pictures || []).filter(meta), out = [];
    for (const m of list) {
      const r = await cache.match(picURL(m));
      if (!r) continue;
      try { out.push(Object.assign(tmCheckPicture(await r.json()), { date: m.date, hash: m.hash })); } catch (e) { await cache.delete(picURL(m)); }
    }
    return out;
  }
  async function refresh(cache) {
    const res = await fetch(LIST, { cache: 'no-cache', signal: limit(10000) });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) throw new Error('feed ' + res.status);
    const body = await res.json();
    const retired = new Set(Array.isArray(body.retired) ? body.retired : []);
    const fresh = (body.pictures || []).filter(meta), ids = new Set(fresh.map((m) => m.id));
    // a picture this device already has stays unless it was retired by name, so a bad publish
    // can never empty someone's gallery
    const before = await cache.match(LIST);
    const kept = before ? ((await before.json()).pictures || []).filter((m) => meta(m) && !ids.has(m.id) && !retired.has(m.id)) : [];
    const list = fresh.concat(kept);
    // six at a time, so a big library drop arrives in seconds rather than one picture after another
    const queue = list.slice();
    const worker = async () => {
      for (let m = queue.shift(); m; m = queue.shift()) {
        if (await cache.match(picURL(m))) continue;
        try { const r = await fetch(picURL(m), { signal: limit(15000) }); if (r.ok) await cache.put(picURL(m), r); } catch (e) { /* next time */ }
      }
    };
    await Promise.all([1, 2, 3, 4, 5, 6].map(worker));
    // forget pictures that were retired, and older copies of ones that changed before they opened
    const want = new Set(list.map((m) => new URL(picURL(m), location.href).href));
    for (const req of await cache.keys()) if (!req.url.endsWith('/' + LIST) && !want.has(req.url)) await cache.delete(req);
    await cache.put(LIST, new Response(JSON.stringify({ pictures: list }), { headers: { 'content-type': 'application/json' } }));
    return saved(cache);
  }
  // calls onPictures(list) with the saved pictures straight away, then again whenever the list changes
  function start(onPictures) {
    if (!ok()) return;
    let sig = '', last = 0, busy = false; // '' = nothing yet, so an empty feed changes nothing on screen
    const emit = (list) => { const s = list.map((p) => p.id + ':' + p.hash + ':' + p.date).join(','); if (s !== sig) { sig = s; onPictures(list); } };
    const run = async (cache) => {
      if (busy) return; busy = true; last = Date.now();
      try { emit(await refresh(cache)); } catch (e) { console.warn('[tilemoth] no new pictures:', e && e.message); }
      busy = false;
    };
    caches.open(CACHE).then(async (cache) => {
      try { emit(await saved(cache)); } catch (e) { emit([]); }
      run(cache);
      document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > REFRESH_MS) run(cache); });
    }).catch(() => {});
  }
  return { start, CACHE };
})();
