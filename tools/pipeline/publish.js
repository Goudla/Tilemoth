// Makes the live schedule match content/pictures/: sends every picture's date and hash, the data
// of any picture the server doesn't have yet, and content/retired.json. Run by the Publish workflow
// after a merge to main; the server refuses changes to pictures that are already out.
//   node tools/pipeline/publish.js --api https://tilemoth-2vd.pages.dev [--dry]
const L = require('./lib.js');
const tmCheckPicture = require('../../src/picture-check.js');
const { oidcToken } = require('./sources.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const API = arg('api', process.env.TM_API || 'https://tilemoth-2vd.pages.dev');
const DRY = process.argv.includes('--dry');

(async () => {
  const content = L.loadContent(), retire = L.loadRetired();
  const lines = content.map((p) => {
    tmCheckPicture(L.picOnly(p));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) throw new Error(`${p.id}: needs a date`);
    return { id: p.id, name: p.name, tier: p.tier, date: p.date, hash: L.hashPicture(p), w: p.w, h: p.h };
  });
  if (DRY) { console.log(`${lines.length} pictures, ${retire.length} retired (dry run, nothing sent)`); return; }
  const token = await oidcToken(), auth = { authorization: 'Bearer ' + token };
  const cur = await fetch(API + '/api/admin/manifest', { headers: auth });
  if (!cur.ok) throw new Error(`manifest ${cur.status}: ${await cur.text()}`);
  const have = new Set(((await cur.json()).pictures || []).map((p) => p.id + ':' + p.hash));
  const data = {};
  for (const p of content) if (!have.has(p.id + ':' + L.hashPicture(p))) data[p.id] = L.picOnly(p);
  const res = await fetch(API + '/api/admin/publish', {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ pictures: lines, data, retire }),
  });
  const out = await res.text();
  if (!res.ok) throw new Error(`publish ${res.status}: ${out}`);
  console.log('published:', out);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
