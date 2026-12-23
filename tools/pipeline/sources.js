// Where candidate pictures come from. Each source takes an idea and a seed and returns image bytes
// (PNG or JPEG) that tools/convert.js turns into squares.
//   workers  Cloudflare Workers AI through /api/admin/generate (free daily allowance). Needs the
//            run's GitHub OIDC token, so it only works inside the Pictures workflow.
//   retro    Retro Diffusion (pixel-art model, true pixel grid, fixed palette). Needs RD_API_KEY,
//            a paid account that is Doug's to open; off until that secret exists.
//   inbox    image files Doug drops into content/inbox/ (e.g. from ChatGPT), named <idea-id>.png
const fs = require('fs'), path = require('path');
const { ROOT } = require('./lib.js');

// a GitHub Actions OIDC token for the Tilemoth API (permissions: id-token: write)
async function oidcToken() {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL, bearer = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !bearer) throw new Error('no OIDC token here: run this inside the GitHub workflow (id-token: write)');
  const res = await fetch(url + '&audience=tilemoth', { headers: { authorization: 'Bearer ' + bearer } });
  if (!res.ok) throw new Error('OIDC token request failed: ' + res.status);
  return (await res.json()).value;
}

// Quick and Getting good: one subject on a plain background. Big and Masterpiece: a full scene.
const STYLE = 'pixel art, crisp square pixels, flat colours, bold dark outline, no anti-aliasing, no dithering, no gradients, no text, cute, family friendly';
const FRAMING = [
  'one subject, large, filling most of the frame, centred on a plain pale background, simple',
  'one subject with a few details, large, filling most of the frame, centred on a plain pale background',
  'a detailed scene filling the whole image edge to edge, lots of colours, no border',
  'a richly detailed scene filling the whole image edge to edge, many colours, no border',
];

// TM_WORKERS_MODEL picks the model: flux-1-schnell (cheapest), flux-2-klein-4b or flux-2-klein-9b
async function workers(idea, seed, { api, model = process.env.TM_WORKERS_MODEL || 'flux-1-schnell' } = {}) {
  const token = await oidcToken();
  const prompt = `${idea.prompt}, ${FRAMING[idea.tier]}. ${STYLE}`;
  const res = await fetch(api + '/api/admin/generate', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt, model, seed, width: 512, height: 512 }), // 512 is plenty for a 32-80 square grid and costs a quarter of 1024
  });
  if (!res.ok) throw new Error(`generate ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return { bytes: Buffer.from(await res.arrayBuffer()), prompt, nativeGrid: false };
}

async function retro(idea, seed, { style = 'rd_lite__default' } = {}) {
  const key = process.env.RD_API_KEY;
  if (!key) throw new Error('RD_API_KEY is not set (Retro Diffusion is off until Doug opens an account)');
  const headers = { 'X-RD-Token': key, 'content-type': 'application/json', 'Idempotency-Key': `tilemoth-${idea.id}-${seed}` };
  const body = { prompt: idea.prompt, prompt_style: style, width: idea.grid, height: idea.grid, num_images: 1, seed, upscale_output_factor: 1 };
  let res = await fetch('https://api.retrodiffusion.ai/v2/inferences', { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`retro ${res.status}: ${(await res.text()).slice(0, 200)}`);
  let out = await res.json();
  for (let i = 0; out.task_id && i < 90 && !(out.result && out.result.base64_images); i++) {
    await new Promise((r) => setTimeout(r, 2000));
    res = await fetch(`https://api.retrodiffusion.ai/v2/inferences/tasks/${out.task_id}`, { headers: { 'X-RD-Token': key } });
    const t = await res.json();
    if (t.status === 'failed' || t.status === 'error') throw new Error('retro task failed: ' + JSON.stringify(t).slice(0, 200));
    if (t.result) out = t;
  }
  const img = (out.result || out).base64_images && (out.result || out).base64_images[0];
  if (!img) throw new Error('retro: no image came back');
  return { bytes: Buffer.from(img, 'base64'), prompt: idea.prompt, nativeGrid: true };
}

async function inbox(idea) {
  for (const ext of ['png', 'jpg', 'jpeg', 'webp']) {
    const f = path.join(ROOT, 'content', 'inbox', `${idea.id}.${ext}`);
    if (fs.existsSync(f)) return { bytes: fs.readFileSync(f), prompt: 'from content/inbox', nativeGrid: false, file: f };
  }
  throw new Error(`no file for ${idea.id} in content/inbox`);
}

module.exports = { workers, retro, inbox, oidcToken };
