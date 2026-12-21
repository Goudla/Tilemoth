// GET /api/pic/<id>?h=<hash>: one published picture. A picture's data never changes under the
// same hash, so the response can be cached for good.
import { json, notFound, readManifest, visible, picKey } from '../../../server/content.js';

export async function onRequestGet({ env, params }) {
  const id = String(params.id || '');
  const meta = visible(await readManifest(env)).find((p) => p.id === id);
  if (!meta) return notFound();
  const body = await env.CONTENT.get(picKey(meta.id, meta.hash), { cacheTtl: 86400 });
  if (!body) return notFound();
  return new Response(body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}
export const onRequest = () => json({ error: 'method not allowed' }, { status: 405 });
