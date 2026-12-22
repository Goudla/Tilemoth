// GET /api/pic/<id>?h=<hash>: one published picture. The data under a hash never changes, so the
// answer can be cached for good. A hash is only learned from the feed, which lists a picture once
// its date opens, so future pictures stay out of reach.
import { json, notFound, picKey, edgeCached } from '../../../server/content.js';

export function onRequestGet({ request, env, params, waitUntil }) {
  const id = String(params.id || ''), hash = new URL(request.url).searchParams.get('h') || '';
  if (!/^[a-z0-9-]{1,63}$/.test(id) || !/^[0-9a-f]{12}$/.test(hash) || !env.CONTENT) return notFound();
  return edgeCached(request, waitUntil, async () => {
    const body = await env.CONTENT.get(picKey(id, hash), { cacheTtl: 86400 });
    if (!body) return notFound();
    return new Response(body, {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  });
}
export const onRequest = () => json({ error: 'method not allowed' }, { status: 405 });
