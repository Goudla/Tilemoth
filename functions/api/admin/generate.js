// POST /api/admin/generate: draws one candidate picture with Workers AI (the free daily
// allowance), for the Pictures workflow. Body: { prompt, model?, width?, height? }.
// Answers with the image itself (PNG or JPEG).
//
// A daily budget keeps every run inside the free allowance. Going over it is not just a refused
// call: usage is counted late, so calls already in flight overshoot, and on 22 Dec 2026 that kept
// the account blocked for more than a day. FLUX.2 klein 9B at 512 px is about 1,550 neurons a
// drawing, so 4 a day in production plus 1 for a pull request's trial stays near 7,700 of 10,000.
// TM_AI_IMAGES_PER_DAY overrides it (for example after moving to Workers Paid).
import { json } from '../../../server/content.js';
import { verifyGitHubRun } from '../../../server/github-oidc.js';

export const BUDGET = { production: 4, preview: 1 };
export const budgetKey = (now = Date.now()) => 'budget:' + new Date(now).toISOString().slice(0, 10);

// counts the drawing before it is made, so a call that fails half way still counts
async function spend(env, now) {
  const set = parseInt(env.TM_AI_IMAGES_PER_DAY, 10);
  const limit = set >= 0 ? set : BUDGET[env.TM_ENV === 'production' ? 'production' : 'preview'];
  const key = budgetKey(now);
  const used = +(await env.CONTENT.get(key)) || 0;
  if (used >= limit) return false;
  await env.CONTENT.put(key, String(used + 1), { expirationTtl: 3 * 86400 });
  return true;
}

const MODELS = {
  'flux-1-schnell': { id: '@cf/black-forest-labs/flux-1-schnell', form: false },
  'flux-2-klein-4b': { id: '@cf/black-forest-labs/flux-2-klein-4b', form: true },
  'flux-2-klein-9b': { id: '@cf/black-forest-labs/flux-2-klein-9b', form: true },
};

export async function onRequestPost({ request, env, now }) {
  try { await verifyGitHubRun(request, env, { workflows: ['pictures.yml'] }); }
  catch (e) { return json({ error: e.message }, { status: 401 }); }
  if (!env.AI) return json({ error: 'no AI binding' }, { status: 503 });
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'body is not JSON' }, { status: 400 }); }
  const model = MODELS[b.model || 'flux-1-schnell'];
  const prompt = String(b.prompt || '').slice(0, 2000);
  if (!model || !prompt) return json({ error: 'need a prompt and a known model' }, { status: 400 });
  if (!(await spend(env, now))) return json({ error: 'daily drawing budget used; the next run carries on' }, { status: 429 });
  const size = (v) => Math.max(256, Math.min(1024, Math.round((+v || 1024) / 16) * 16));
  try {
    let out;
    if (model.form) {
      const form = new FormData();
      form.append('prompt', prompt);
      form.append('width', String(size(b.width)));
      form.append('height', String(size(b.height)));
      const r = new Response(form);
      out = await env.AI.run(model.id, { multipart: { body: r.body, contentType: r.headers.get('content-type') } });
    } else {
      // FLUX schnell on Workers AI takes no seed; every call draws a new picture
      out = await env.AI.run(model.id, { prompt, steps: 8 });
    }
    // schnell answers { image: base64 }; the FLUX.2 models may answer with the image bytes as a stream
    let bytes;
    if (out && typeof out.image === 'string') bytes = Uint8Array.from(atob(out.image), (c) => c.charCodeAt(0));
    else if (out && typeof out.getReader === 'function') bytes = new Uint8Array(await new Response(out).arrayBuffer());
    else return json({ error: 'model gave no image', got: Object.keys(out || {}) }, { status: 502 });
    const type = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
    return new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'no-store' } });
  } catch (e) {
    return json({ error: 'model failed: ' + (e && e.message ? e.message : e) }, { status: 502 });
  }
}
