// Shared by the Pages Functions in functions/api: the picture feed kept in KV (binding CONTENT).
// Keys: "manifest" holds { pictures: [{ id, name, tier, date, hash, w, h }] } in date order, and
// "pic:<id>:<hash>" holds one picture's data. The pipeline writes both through /api/admin/publish.
import tmCheckPicture from '../src/picture-check.js';

export { tmCheckPicture };

// A picture opens once its date has begun somewhere on Earth (UTC+14), so every player gets
// it by their own morning; the app holds it back until the player's local date reaches it.
export const AHEAD_MS = 14 * 3600e3;
export const openDate = (now = Date.now()) => new Date(now + AHEAD_MS).toISOString().slice(0, 10);

export function json(body, { status = 200, maxAge = 0 } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
export const notFound = () => json({ error: 'not found' }, { status: 404 });

// fresh: true for the publish step, which must not act on a copy KV cached at the edge
export async function readManifest(env, { fresh = false } = {}) {
  if (!env.CONTENT) return { pictures: [], retired: [] };
  const m = await env.CONTENT.get('manifest', fresh ? { type: 'json' } : { type: 'json', cacheTtl: 60 });
  return m && Array.isArray(m.pictures) ? { retired: [], ...m } : { pictures: [], retired: [] };
}
// Serve a GET from Cloudflare's edge cache when it can, so repeat requests skip the Function's KV
// reads (the free plan allows 100k Function runs and KV reads a day). Where the cache isn't
// available, it just runs the handler.
export async function edgeCached(request, waitUntil, handler) {
  const cache = typeof caches !== 'undefined' && caches.default;
  if (cache) { try { const hit = await cache.match(request); if (hit) return hit; } catch (e) {} }
  const res = await handler();
  if (cache && res.ok && /max-age=\d/.test(res.headers.get('cache-control') || '')) {
    try { const put = cache.put(request, res.clone()); waitUntil ? waitUntil(put) : await put; } catch (e) {}
  }
  return res;
}
export const visible = (manifest, now = Date.now()) => manifest.pictures.filter((p) => p.date <= openDate(now));
export const picKey = (id, hash) => `pic:${id}:${hash}`;

// the manifest line for a picture; the hash is over the data the app paints, so any change gets a new key
export async function hashPicture(p) {
  const body = JSON.stringify([p.id, p.name, p.tier, p.w, p.h, p.pal, p.d]);
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return [...new Uint8Array(buf)].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
