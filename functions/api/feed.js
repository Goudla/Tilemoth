// GET /api/feed: the pictures published so far, newest last. The app fetches each one it
// doesn't have yet from /api/pic/<id>?h=<hash>.
import { json, readManifest, visible } from '../../server/content.js';

export async function onRequestGet({ env }) {
  const pictures = visible(await readManifest(env)).map(({ id, name, tier, date, hash, w, h }) => ({ id, name, tier, date, hash, w, h }));
  return json({ v: 1, pictures }, { maxAge: 300 });
}
