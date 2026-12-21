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

export async function readManifest(env) {
  if (!env.CONTENT) return { pictures: [] };
  const m = await env.CONTENT.get('manifest', { type: 'json', cacheTtl: 60 });
  return m && Array.isArray(m.pictures) ? m : { pictures: [] };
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
