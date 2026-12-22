// GET /api/feed: the pictures published so far, in date order, and the ids of any retired since,
// which devices delete. The app fetches each picture it doesn't have from /api/pic/<id>?h=<hash>.
import { json, readManifest, visible, edgeCached } from '../../server/content.js';

export function onRequestGet({ request, env, waitUntil }) {
  return edgeCached(request, waitUntil, async () => {
    const m = await readManifest(env);
    const pictures = visible(m).map(({ id, name, tier, date, hash, w, h }) => ({ id, name, tier, date, hash, w, h }));
    return json({ v: 1, pictures, retired: m.retired }, { maxAge: 300 });
  });
}
