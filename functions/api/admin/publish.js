// POST /api/admin/publish: replaces the schedule with the one in the repo's content/pictures.
// Body: { pictures: [{ id, name, tier, date, hash, w, h }], data: { "<id>": picture } } where
// data holds only pictures the server doesn't have under that hash yet. Called by the Publish
// workflow after a merge to main; see tools/pipeline/publish.js.
import { json, readManifest, picKey, hashPicture, tmCheckPicture, DATE_RE } from '../../../server/content.js';
import { verifyGitHubRun } from '../../../server/github-oidc.js';

export async function onRequestPost({ request, env }) {
  try { await verifyGitHubRun(request, env, { workflows: ['publish.yml'] }); }
  catch (e) { return json({ error: e.message }, { status: 401 }); }
  if (!env.CONTENT) return json({ error: 'no CONTENT binding' }, { status: 503 });
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'body is not JSON' }, { status: 400 }); }
  const list = Array.isArray(body.pictures) ? body.pictures : null;
  const data = body.data && typeof body.data === 'object' ? body.data : {};
  if (!list) return json({ error: 'pictures must be a list' }, { status: 400 });

  const old = await readManifest(env);
  const have = new Set(old.pictures.map((p) => picKey(p.id, p.hash)));
  const ids = new Set(), writes = [];
  const pictures = [];
  try {
    for (const m of list) {
      if (ids.has(m.id)) throw new Error(`${m.id} is listed twice`);
      ids.add(m.id);
      if (!DATE_RE.test(String(m.date))) throw new Error(`${m.id}: date must be YYYY-MM-DD`);
      const key = picKey(m.id, m.hash);
      const p = data[m.id];
      if (p) {
        tmCheckPicture(p);
        if (p.id !== m.id || (await hashPicture(p)) !== m.hash) throw new Error(`${m.id}: hash doesn't match its data`);
        writes.push([key, JSON.stringify({ id: p.id, name: p.name, tier: p.tier, w: p.w, h: p.h, pal: p.pal, d: p.d })]);
      } else if (!have.has(key)) throw new Error(`${m.id}: no data sent and none stored`);
      pictures.push({ id: m.id, name: p ? p.name : m.name, tier: p ? p.tier : m.tier, date: m.date, hash: m.hash, w: p ? p.w : m.w, h: p ? p.h : m.h });
    }
  } catch (e) { return json({ error: e.message }, { status: 400 }); }

  pictures.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.tier - b.tier));
  // data first, then the manifest that points at it, then the keys nothing points at any more
  for (const [k, v] of writes) await env.CONTENT.put(k, v);
  await env.CONTENT.put('manifest', JSON.stringify({ updated: new Date().toISOString(), pictures }));
  const keep = new Set(pictures.map((p) => picKey(p.id, p.hash)));
  const dropped = [...have].filter((k) => !keep.has(k));
  for (const k of dropped) await env.CONTENT.delete(k);
  return json({ ok: true, pictures: pictures.length, written: writes.length, dropped: dropped.length });
}
