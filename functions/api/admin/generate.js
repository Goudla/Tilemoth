// POST /api/admin/generate: draws one candidate picture with Workers AI (the free daily
// allowance), for the Pictures workflow. Body: { prompt, model?, width?, height? }.
// Answers with the image itself (PNG or JPEG).
import { json } from '../../../server/content.js';
import { verifyGitHubRun } from '../../../server/github-oidc.js';

const MODELS = {
  'flux-1-schnell': { id: '@cf/black-forest-labs/flux-1-schnell', form: false },
  'flux-2-klein-4b': { id: '@cf/black-forest-labs/flux-2-klein-4b', form: true },
  'flux-2-klein-9b': { id: '@cf/black-forest-labs/flux-2-klein-9b', form: true },
};

export async function onRequestPost({ request, env }) {
  try { await verifyGitHubRun(request, env, { workflows: ['pictures.yml'] }); }
  catch (e) { return json({ error: e.message }, { status: 401 }); }
  if (!env.AI) return json({ error: 'no AI binding' }, { status: 503 });
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'body is not JSON' }, { status: 400 }); }
  const model = MODELS[b.model || 'flux-1-schnell'];
  const prompt = String(b.prompt || '').slice(0, 2000);
  if (!model || !prompt) return json({ error: 'need a prompt and a known model' }, { status: 400 });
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
