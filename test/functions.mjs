// The Pages Functions in functions/api, run in Node with a fake KV and a fake GitHub signing key.
// node test/functions.mjs
import { onRequestGet as feed } from '../functions/api/feed.js';
import { onRequestGet as getPic } from '../functions/api/pic/[id].js';
import { onRequestPost as publish } from '../functions/api/admin/publish.js';
import { onRequestGet as adminManifest } from '../functions/api/admin/manifest.js';
import { onRequestPost as generate, budgetKey } from '../functions/api/admin/generate.js';
import { hashPicture, openDate } from '../server/content.js';
import { resetKeyCache, REPO_ID } from '../server/github-oidc.js';

let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// ---- a signing key standing in for GitHub's
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const pub = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1', use: 'sig' };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u) => (String(u).endsWith('/.well-known/jwks') ? new Response(JSON.stringify({ keys: [pub] })) : realFetch(u));
const b64u = (b) => Buffer.from(b).toString('base64url');
async function token(claims = {}, head = {}) {
  const now = Math.floor(Date.now() / 1000);
  const c = { iss: 'https://token.actions.githubusercontent.com', aud: 'tilemoth', exp: now + 300, nbf: now - 5, repository_id: REPO_ID, repository: 'Goudla/Tilemoth', ref: 'refs/heads/main', event_name: 'push', workflow_ref: 'Goudla/Tilemoth/.github/workflows/publish.yml@refs/heads/main', ...claims };
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...head })), p = b64u(JSON.stringify(c));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(h + '.' + p));
  return h + '.' + p + '.' + b64u(new Uint8Array(sig));
}
// ---- fake KV
function kv() {
  const m = new Map();
  return { m, async get(k, o) { const v = m.get(k); if (v == null) return null; return (o === 'json' || (o && o.type === 'json')) ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } };
}
const req = (url, { method = 'GET', auth, body } = {}) => new Request('https://t.test' + url, { method, headers: auth ? { authorization: 'Bearer ' + auth } : {}, body: body ? JSON.stringify(body) : undefined });
const pic = (id, tier = 0) => ({ id, name: 'Pic ' + id, tier, w: 10, h: 10, pal: [['#112233', 'Ink'], ['#ffeedd', 'Paper']], d: Array.from({ length: 100 }, (_, i) => String(i % 2)).join('') });
const line = async (p, date) => ({ id: p.id, name: p.name, tier: p.tier, date, hash: await hashPicture(p), w: p.w, h: p.h });
const day = (o) => new Date(Date.now() + o * 864e5).toISOString().slice(0, 10);

const env = { CONTENT: kv(), TM_ENV: 'production' };
const a = pic('a'), b = pic('b', 1), fut = pic('future');
const sched = [await line(a, day(-2)), await line(b, day(-1)), await line(fut, day(5))];

// ---- who may publish
const t = await token();
let r = await publish({ request: req('/api/admin/publish', { method: 'POST', body: { pictures: sched, data: { a, b, future: fut } } }), env });
ok(r.status === 401, 'publishing with no token is refused');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: await token({ ref: 'refs/heads/claude/x' }), body: { pictures: sched, data: { a, b, future: fut } } }), env });
ok(r.status === 401, 'production refuses a run from another branch');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: await token({ workflow_ref: 'Goudla/Tilemoth/.github/workflows/evil.yml@refs/heads/main' }), body: { pictures: sched, data: { a, b, future: fut } } }), env });
ok(r.status === 401, 'production refuses a workflow other than Publish');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: await token({ repository_id: '999' }), body: { pictures: sched, data: {} } }), env });
ok(r.status === 401, 'another repository is refused');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: await token({ event_name: 'pull_request_target' }), body: { pictures: sched, data: { a, b, future: fut } } }), env });
ok(r.status === 401, 'a pull_request_target run is refused even on main');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: await token({ exp: Math.floor(Date.now() / 1000) - 10 }), body: { pictures: sched, data: {} } }), env });
ok(r.status === 401, 'an expired token is refused');
const forged = (await token()).split('.'); forged[1] = b64u(JSON.stringify({ ...JSON.parse(Buffer.from(forged[1], 'base64url')), repository_id: REPO_ID, ref: 'refs/heads/main', aud: 'tilemoth' , extra: 1 }));
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: forged.join('.'), body: { pictures: sched, data: {} } }), env });
ok(r.status === 401, 'a token whose claims were changed after signing is refused');
ok(env.CONTENT.m.size === 0, 'nothing was written by refused calls');

// ---- validation
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: [sched[0]], data: { a: { ...a, d: 'x' } } } }), env });
ok(r.status === 400, 'broken picture data is refused');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: [{ ...sched[0], hash: 'ffffffffffff' }], data: { a } } }), env });
ok(r.status === 400, 'data that does not match its hash is refused');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: [sched[0]], data: {} } }), env });
ok(r.status === 400, 'a picture with no data anywhere is refused');
ok(env.CONTENT.m.size === 0, 'a refused publish writes nothing');

// ---- publish and read
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: sched, data: { a, b, future: fut } } }), env });
const res = await r.json();
ok(r.status === 200 && res.written === 3, 'a good publish stores the pictures: ' + JSON.stringify(res));
r = await feed({ request: req('/api/feed'), env });
const list = (await r.json()).pictures;
ok(list.map((p) => p.id).join() === 'a,b', 'the feed lists published pictures in date order, not future ones');
ok(/max-age=300/.test(r.headers.get('cache-control')), 'the feed can be cached for 5 minutes');
const picReq = (p, hash) => ({ request: req(`/api/pic/${p}?h=${hash}`), env, params: { id: p } });
r = await getPic(picReq('a', sched[0].hash));
ok(r.status === 200 && (await r.json()).d === a.d && /immutable/.test(r.headers.get('cache-control')), 'a published picture is served and cached for good');
r = await getPic(picReq('a', 'ffffffffffff'));
ok(r.status === 404, 'a picture is only served under its own hash');
r = await getPic(picReq('future', 'nothex'));
ok(r.status === 404, 'a malformed hash gets nothing');
ok(openDate(Date.UTC(2026, 0, 1, 10, 0)) === '2026-01-02', 'a date opens when it begins in UTC+14');
r = await adminManifest({ request: req('/api/admin/manifest', { auth: t }), env });
ok(r.status === 200 && (await r.json()).pictures.length === 3, 'the publish step can read the whole schedule, future included');

// ---- once out, a picture is fixed: no changes, moves or silent drops
const a2 = { ...a, name: 'Pic a, fixed' };
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: [await line(a2, day(-2)), sched[1], sched[2]], data: { a: a2 } } }), env });
ok(r.status === 400, 'a picture that is already out cannot change');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: [{ ...sched[0], date: day(3) }, sched[1], sched[2]] } }), env });
ok(r.status === 400, 'a picture that is already out cannot move');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: [] } }), env });
ok(r.status === 400, 'an empty schedule cannot take everything down');
// retire b by name, fix the future picture before it opens; a is unchanged and needs no data
const fut2 = { ...fut, name: 'Future, fixed' };
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: [sched[0], await line(fut2, day(5))], data: { future: fut2 }, retire: ['b'] } }), env });
const res2 = await r.json();
ok(r.status === 200 && res2.written === 1 && res2.dropped === 1 && res2.retired === 1, 'retire one, fix a future one: ' + JSON.stringify(res2));
ok([...env.CONTENT.m.keys()].some((k) => k.startsWith('pic:b:')), "a retired picture's data stays, for devices that have it");
ok(![...env.CONTENT.m.keys()].some((k) => k === 'pic:future:' + sched[2].hash), "the replaced future picture's old data is deleted");
r = await feed({ request: req('/api/feed'), env });
const f2 = await r.json();
ok(f2.retired.includes('b') && !f2.pictures.some((p) => p.id === 'b'), 'the feed names the retired picture so devices drop it');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: [sched[0]], retire: ['nope'] } }), env });
ok(r.status === 400, 'only a published picture can be retired');
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: t, body: { pictures: [await line(pic('my-photo'), day(-1))], data: { 'my-photo': pic('my-photo') } } }), env });
ok(r.status === 400, "ids starting my- are kept for players' own photo pictures");

// ---- previews take any branch of this repository, but still only this repository
const penv = { CONTENT: kv(), TM_ENV: 'preview' };
r = await publish({ request: req('/api/admin/publish', { method: 'POST', auth: await token({ ref: 'refs/heads/claude/x', workflow_ref: 'Goudla/Tilemoth/.github/workflows/test.yml@refs/heads/claude/x' }), body: { pictures: [sched[0]], data: { a } } }), env: penv });
ok(r.status === 200, 'a preview deploy accepts a run from a branch');

// ---- generate: its own workflow only, and needs the AI binding
r = await generate({ request: req('/api/admin/generate', { method: 'POST', auth: t, body: { prompt: 'x' } }), env: { TM_ENV: 'production', AI: {} } });
ok(r.status === 401, 'generate refuses the Publish workflow');
const gt = await token({ workflow_ref: 'Goudla/Tilemoth/.github/workflows/pictures.yml@refs/heads/main' });
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
let asked = null;
const genv = { TM_ENV: 'production', CONTENT: kv(), AI: { run: async (m, i) => { asked = [m, i]; return { image: png.toString('base64') }; } } };
r = await generate({ request: req('/api/admin/generate', { method: 'POST', auth: gt, body: { prompt: 'a fox' } }), env: genv });
ok(r.status === 200 && r.headers.get('content-type') === 'image/png' && asked[0].includes('flux-1-schnell') && asked[1].prompt === 'a fox', 'generate runs the model and returns the image');
r = await generate({ request: req('/api/admin/generate', { method: 'POST', auth: gt, body: { prompt: 'a fox', model: 'other' } }), env: { TM_ENV: 'production', CONTENT: kv(), AI: { run: async () => ({}) } } });
ok(r.status === 400, 'generate only runs the listed models');
// the daily budget: 4 drawings in production (the first above counted), then refused until the next UTC day
for (let i = 0; i < 3; i++) await generate({ request: req('/api/admin/generate', { method: 'POST', auth: gt, body: { prompt: 'a fox' } }), env: genv });
asked = null;
r = await generate({ request: req('/api/admin/generate', { method: 'POST', auth: gt, body: { prompt: 'a fox' } }), env: genv });
ok(r.status === 429 && asked === null && /daily drawing budget/.test((await r.json()).error), 'generate stops at the daily budget without calling the model');
r = await generate({ request: req('/api/admin/generate', { method: 'POST', auth: gt, body: { prompt: 'a fox' } }), env: genv, now: Date.now() + 86400000 });
ok(r.status === 200, 'the budget starts again the next UTC day');
ok(genv.CONTENT.m.get(budgetKey()) === '4', 'the budget is counted in KV by UTC date');
const thrower = { TM_ENV: 'preview', CONTENT: kv(), AI: { run: async () => { throw new Error('busy'); } } };
r = await generate({ request: req('/api/admin/generate', { method: 'POST', auth: gt, body: { prompt: 'a fox' } }), env: thrower });
r = await generate({ request: req('/api/admin/generate', { method: 'POST', auth: gt, body: { prompt: 'a fox' } }), env: thrower });
ok(r.status === 429, 'a preview gets one drawing a day, and a failed drawing still counts');
r = await generate({ request: req('/api/admin/generate', { method: 'POST', auth: gt, body: { prompt: 'a fox' } }), env: { ...thrower, CONTENT: kv(), TM_AI_IMAGES_PER_DAY: '0' } });
ok(r.status === 429, 'TM_AI_IMAGES_PER_DAY overrides the budget');

resetKeyCache();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
