// POST /api/admin/publish: makes the schedule match the repo's content/pictures. Called by the
// Publish workflow after a merge to main (tools/pipeline/publish.js).
// Body: { pictures: [{ id, date, hash, ... }], data: { "<id>": picture }, retire: ["<id>"] }.
// data holds only pictures the server doesn't have under that hash yet.
// Once a picture's date has opened it is fixed: players may have progress on it, which is tied to
// its squares. It can't change, move or vanish; it can only be retired by name, and devices that
// already have it keep it. Fixes go out as a new picture with a new id.
import { json, readManifest, picKey, hashPicture, tmCheckPicture, openDate, DATE_RE } from '../../../server/content.js';
import { verifyGitHubRun } from '../../../server/github-oidc.js';

export async function onRequestPost({ request, env }) {
  try { await verifyGitHubRun(request, env, { workflows: ['publish.yml'] }); }
  catch (e) { return json({ error: e.message }, { status: 401 }); }
  if (!env.CONTENT) return json({ error: 'no CONTENT binding' }, { status: 503 });
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'body is not JSON' }, { status: 400 }); }
  const list = Array.isArray(body.pictures) ? body.pictures : null;
  const data = body.data && typeof body.data === 'object' ? body.data : {};
  const retire = new Set(Array.isArray(body.retire) ? body.retire.map(String) : []);
  if (!list) return json({ error: 'pictures must be a list' }, { status: 400 });

  const old = await readManifest(env, { fresh: true });
  const prevBy = new Map(old.pictures.map((p) => [p.id, p]));
  const opened = (p) => p && p.date <= openDate();
  const ids = new Set(), writes = [], pictures = [];
  try {
    for (const m of list) {
      if (ids.has(m.id)) throw new Error(`${m.id} is listed twice`);
      ids.add(m.id);
      if (!DATE_RE.test(String(m.date))) throw new Error(`${m.id}: date must be YYYY-MM-DD`);
      if (retire.has(m.id)) throw new Error(`${m.id} is both listed and retired`);
      const prev = prevBy.get(m.id), p = data[m.id];
      if (opened(prev) && (prev.hash !== m.hash || prev.date !== m.date)) throw new Error(`${m.id} is already out (${prev.date}); it can't change or move. Publish the fix under a new id and retire this one.`);
      if (p) {
        tmCheckPicture(p);
        if (p.id !== m.id || (await hashPicture(p)) !== m.hash) throw new Error(`${m.id}: hash doesn't match its data`);
        if (!prev || prev.hash !== m.hash) writes.push([picKey(p.id, m.hash), JSON.stringify({ id: p.id, name: p.name, tier: p.tier, w: p.w, h: p.h, pal: p.pal, d: p.d })]);
        pictures.push({ id: p.id, name: p.name, tier: p.tier, date: m.date, hash: m.hash, w: p.w, h: p.h });
      } else if (prev && prev.hash === m.hash) {
        pictures.push({ ...prev, date: m.date });
      } else throw new Error(`${m.id}: no data sent and none stored under that hash`);
    }
    for (const p of old.pictures) {
      if (!ids.has(p.id) && opened(p) && !retire.has(p.id)) throw new Error(`${p.id} is already out (${p.date}); to take it down, retire it by name`);
    }
    for (const id of retire) if (!prevBy.has(id) && !old.retired.includes(id)) throw new Error(`${id} can't be retired: it was never published`);
  } catch (e) { return json({ error: e.message }, { status: 400 }); }

  pictures.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.tier - b.tier));
  const retired = [...new Set([...old.retired, ...retire])].sort();
  // data first, then the manifest that points at it
  for (const [k, v] of writes) await env.CONTENT.put(k, v);
  await env.CONTENT.put('manifest', JSON.stringify({ updated: new Date().toISOString(), pictures, retired }));
  // only data no device can have yet is deleted: pictures replaced or dropped before their date opened
  const keep = new Set(pictures.map((p) => picKey(p.id, p.hash)));
  const dropped = old.pictures.filter((p) => !opened(p) && !keep.has(picKey(p.id, p.hash))).map((p) => picKey(p.id, p.hash));
  for (const k of dropped) await env.CONTENT.delete(k);
  return json({ ok: true, pictures: pictures.length, written: writes.length, dropped: dropped.length, retired: retired.length });
}
