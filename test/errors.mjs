// Error reports: the app side (src/report.js) and the server side (functions/api/error.js,
// functions/api/admin/errors.js), with D1 played by Node's built-in SQLite.
// node test/errors.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost as report } from '../functions/api/error.js';
import { onRequestGet as list } from '../functions/api/admin/errors.js';
import { DAILY_NEW, family } from '../server/errors.js';
import { resetKeyCache, REPO_ID } from '../server/github-oidc.js';

let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// ---- D1 on SQLite: just the calls server/errors.js makes
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../tools/errors-schema.sql', import.meta.url), 'utf8'));
  return {
    db,
    prepare(sql) {
      const st = db.prepare(sql); let args = [];
      const q = { bind: (...a) => { args = a; return q; },
        run: async () => ({ meta: { changes: Number(st.run(...args).changes) } }),
        first: async () => st.get(...args) ?? null,
        all: async () => ({ results: st.all(...args) }) };
      return q;
    },
  };
}
const post = (body, ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1') =>
  new Request('https://t.test/api/error', { method: 'POST', headers: { 'user-agent': ua }, body: typeof body === 'string' ? body : JSON.stringify(body) });

// ---- a signing key standing in for GitHub's
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const pub = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1', use: 'sig' };
globalThis.fetch = async (u) => (String(u).endsWith('/.well-known/jwks') ? new Response(JSON.stringify({ keys: [pub] })) : new Response('', { status: 404 }));
resetKeyCache();
const b64u = (b) => Buffer.from(b).toString('base64url');
async function token(claims = {}) {
  const now = Math.floor(Date.now() / 1000);
  const c = { iss: 'https://token.actions.githubusercontent.com', aud: 'tilemoth', exp: now + 300, nbf: now - 5, repository_id: REPO_ID, repository: 'Goudla/Tilemoth', ref: 'refs/heads/main', event_name: 'schedule', workflow_ref: 'Goudla/Tilemoth/.github/workflows/release.yml@refs/heads/main', ...claims };
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })), p = b64u(JSON.stringify(c));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(h + '.' + p));
  return h + '.' + p + '.' + b64u(new Uint8Array(sig));
}
const get = async (auth, days = 1) => list({ request: new Request('https://t.test/api/admin/errors?days=' + days, { headers: auth ? { authorization: 'Bearer ' + auth } : {} }), env });

const env = { ERRORS: d1(), TM_ENV: 'production' };
const rows = () => env.ERRORS.db.prepare('SELECT * FROM errors').all();

// ---- storing reports
let r = await report({ request: post({ m: 'boom', s: 'TypeError: boom\n at draw (index.html:10:5)', v: 'abc123' }), env });
ok(r.status === 204, 'a report is accepted');
await report({ request: post({ m: 'boom', s: 'TypeError: boom\n at draw (index.html:10:5)', v: 'abc123' }), env });
ok(rows().length === 1 && rows()[0].count === 2, 'the same error twice is one row with a count of 2');
ok(rows()[0].browser === 'iOS Safari', 'only the browser family is kept, not the user agent');
await report({ request: post({ m: 'boom', s: 'TypeError: boom\n at draw (index.html:10:5)', v: 'def456' }), env });
ok(rows().length === 2, 'a new app version counts as a new error');
r = await report({ request: post('not json'), env }); ok(r.status === 400, 'a body that is not JSON is refused');
r = await report({ request: post({ s: 'x' }), env }); ok(r.status === 400, 'a report with no message is refused');
r = await report({ request: post({ m: 'x'.repeat(5000) }), env }); ok(r.status === 413, 'an oversized report is refused');
await report({ request: post({ m: 'line\u0000break\nhere', s: 'a\nb\u0007c' }), env });
const odd = rows().find((x) => x.message.startsWith('line'));
ok(odd && !/[\u0000-\u001f]/.test(odd.message) && odd.stack === 'a\nb c', 'control characters are stripped; the stack keeps its lines'); // eslint-disable-line no-control-regex
const before = rows().length;
for (let i = 0; i < DAILY_NEW + 20; i++) await report({ request: post({ m: 'junk ' + i }), env });
ok(rows().length === DAILY_NEW, `at most ${DAILY_NEW} distinct errors are stored a day (had ${before})`);
r = await report({ request: post({ m: 'boom' }), env: {} }); ok(r.status === 204, 'with no database bound, reports are quietly dropped');
ok(family('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36') === 'Android Chrome', 'Android Chrome is named as such');

// ---- reading them back
r = await get(); ok(r.status === 401, 'reading errors needs a token');
r = await get(await token({ workflow_ref: 'Goudla/Tilemoth/.github/workflows/pictures.yml@refs/heads/main' })); ok(r.status === 401, 'only the Release workflow may read errors');
r = await get(await token());
const body = await r.json();
ok(r.status === 200 && body.errors.length === 50 && body.errors[0].message === 'boom' && body.errors[0].count === 2, 'the Release workflow reads the 50 most frequent, the commonest first');
env.ERRORS.db.prepare("UPDATE errors SET last_at = ? WHERE message = 'boom'").run(Date.now() - 40 * 864e5);
await get(await token());
ok(!rows().some((x) => x.message === 'boom'), 'errors older than 30 days are deleted');

// ---- the app side
const require = createRequire(import.meta.url);
const beacons = [];
globalThis.window = { TM_SW: 'sw.js', TM_VERSION: 'v1' };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { sendBeacon: (url, blob) => { beacons.push({ url, blob }); return true; } } });
const R = require('../src/report.js');
R.send('a', 'Error: a\n at x'); R.send('a', 'Error: a\n at x'); R.send('b'); R.send('c'); R.send('d');
ok(beacons.length === 3 && beacons[0].url === 'api/error', 'the app sends at most 3 reports a session, never the same one twice');
const sentBody = JSON.parse(await beacons[0].blob.text());
ok(Object.keys(sentBody).sort().join() === 'm,s,v' && sentBody.v === 'v1', 'a report carries only the message, the stack and the version');

console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
