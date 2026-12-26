// Checks content/: every scheduled picture passes the quality gate and has its preview, dates are
// one picture of the day (plus a Sunday Masterpiece) per date, ideas are well formed.
// node test/content.js
const fs = require('fs'), path = require('path');
const L = require('../tools/pipeline/lib.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const content = L.loadContent(), retired = L.loadRetired();
const ids = new Set();
for (const p of content) {
  const g = L.gate(p);
  ok(g.ok, `${p.id} passes the gate${g.ok ? '' : ': ' + g.errors.join('; ')}`);
  ok(/^\d{4}-\d{2}-\d{2}$/.test(p.date || ''), `${p.id} has a date`);
  ok(fs.existsSync(path.join(L.PREVIEWS, p.id + '.png')), `${p.id} has a preview for review`);
  ok(!ids.has(p.id) && !retired.includes(p.id), `${p.id} is used once and not retired`);
  ids.add(p.id);
}
// the daily schedule: at most one Quick (the picture of the day) and one bigger picture per date;
// library pictures (museum and photo sets) come in drops and aren't counted
const perDay = {};
content.filter((p) => p.source !== 'library').forEach((p) => { const k = p.date + (p.tier === 0 ? ':q' : ':b'); perDay[k] = (perDay[k] || 0) + 1; });
ok(Object.values(perDay).every((n) => n === 1), 'one Quick and one bigger daily picture per date at most');
ok(content.filter((p) => p.source === 'library').every((p) => p.credit && p.credit.licence && p.credit.objectUrl && p.credit.licenceEvidence), 'every library picture records its source and licence');
const ideas = JSON.parse(fs.readFileSync(L.IDEAS, 'utf8'));
ok(Array.isArray(ideas) && ideas.every((i) => /^[a-z0-9][a-z0-9-]*$/.test(i.id) && !i.id.startsWith('my-') && i.name && i.prompt && [0, 1, 2, 3].includes(i.tier)), `${ideas.length} ideas are well formed`);
ok(new Set(ideas.map((i) => i.id)).size === ideas.length, 'idea ids are unique');
// the gate itself: the hand-checked built-in pixel art passes, noise doesn't
const src = fs.readFileSync(path.join(L.ROOT, 'src', 'images.js'), 'utf8');
const builtIn = JSON.parse(src.slice(src.indexOf('['), src.lastIndexOf(']') + 1));
ok(builtIn.every((p) => L.gate(p).ok), 'the built-in pixel art passes the gate');
const noise = { id: 'noise', name: 'Noise', tier: 1, w: 48, h: 48, pal: Array.from({ length: 12 }, (_, i) => ['#' + (i * 21 + 10).toString(16).padStart(2, '0') + '8844', 'C' + i]) };
noise.d = Array.from({ length: 48 * 48 }, (_, i) => ((i * 7919) % 12).toString(36)).join('');
ok(!L.gate(noise).ok, 'random noise fails the gate');
const flat = { id: 'flat', name: 'Flat', tier: 0, w: 32, h: 32, pal: [['#ffffff', 'White'], ['#000000', 'Black'], ['#ff0000', 'Red'], ['#00ff00', 'Green'], ['#0000ff', 'Blue']] };
flat.d = Array.from({ length: 1024 }, (_, i) => (i < 1000 ? '0' : String(1 + (i % 4)))).join('');
ok(!L.gate(flat).ok, 'a blank picture fails the gate');
const alike = JSON.parse(JSON.stringify(builtIn[0])); alike.pal[1][0] = alike.pal[0][0].replace(/.$/, (c) => (c === 'f' ? 'e' : 'f'));
ok(!L.gate(alike).ok, 'two colours that look the same fail the gate');
// a broken outline (26 Dec ice cream cone, as drawn): a third of the subject's edge has no dark line
const cone = { id: 'cone', name: 'Cone', tier: 0, w: 24, h: 24, pal: [['#fef9e4', 'Cream'], ['#020000', 'Black'], ['#ffb2be', 'Pink'], ['#c37a1e', 'Toffee'], ['#edab3d', 'Biscuit'], ['#f90202', 'Red']] };
const coneCells = (gaps) => { const c = Array(576).fill('0'); for (let y = 3; y < 21; y++) for (let x = 7; x < 17; x++) { const edge = y === 3 || y === 20 || x === 7 || x === 16; c[y * 24 + x] = edge && !(gaps && (x === 7 || y === 20)) ? '1' : y < 6 ? '5' : y < 12 ? '2' : y % 2 ? '3' : '4'; } return c.join(''); };
const closed = { ...cone, d: coneCells(false) }, gappy = { ...cone, d: coneCells(true) };
ok(L.metrics(closed).outline === 1 && !L.gate(closed).errors.some((e) => /outline/.test(e)), 'a subject with a closed outline passes the outline check');
ok(!L.gate(gappy).ok && L.gate(gappy).errors.some((e) => /outline has gaps/.test(e)), 'a subject whose outline has gaps fails the gate');
ok(builtIn.every((p) => L.metrics(p).outline === null), "full scenes aren't judged on an outline");
// attacks from the adversarial review: each must fail
const dragon = builtIn.find((p) => p.id === 'dragon-hatchling');
const edit = (p, f) => { const q = JSON.parse(JSON.stringify(p)); const c = Array.from(q.d); f(c, q); q.d = c.join(''); return q; };
const dithered = edit(dragon, (c, q) => { for (let y = 20; y < 30; y++) for (let x = 20; x < 30; x++) c[y * q.w + x] = (x + y) % 2 ? '1' : '2'; });
ok(!L.gate(dithered).ok, 'a dithered patch fails the gate: ' + L.gate(dithered).errors.join('; '));
const twice = { ...dragon, id: 'twice', w: 128, h: 64, d: Array.from({ length: 64 }, (_, y) => dragon.d.slice(y * 64, y * 64 + 64).repeat(2)).join('') };
ok(!L.gate(twice).ok, 'the same subject drawn twice fails the gate');
const small = { id: 'cut', name: 'Cut', tier: 0, w: 32, h: 32, pal: [['#9fd8ff', 'Sky'], ['#ff8a2a', 'Orange'], ['#2a2433', 'Ink'], ['#ffd23f', 'Yellow'], ['#47bd68', 'Green']] };
small.d = Array.from({ length: 1024 }, (_, i) => { const x = i % 32, y = (i / 32) | 0; return x > 20 ? String(1 + ((x + y) % 4 > 1 ? 1 : 0) + (y % 7 === 0 ? 2 : 0)) : '0'; }).join('');
ok(L.gate(small).errors.some((e) => /cut off/.test(e)), 'a Quick picture running off the edge fails the gate');
const greys = { ...dragon, id: 'greys', pal: dragon.pal.map(([hx, nm], i) => { const v = (20 + i * 9).toString(16).padStart(2, '0'); return ['#' + v + v + v, nm]; }) };
ok(!L.gate(greys).ok, 'an all-grey palette fails the gate');
// clean-up for model drawings: strays go, close colours merge, the result is still a valid picture
const noisy = edit(dragon, (c) => { for (let i = 0; i < c.length; i += 37) c[i] = c[i] === '0' ? '1' : '0'; });
const cleaned = L.clean(noisy, { maxColours: 20 });
ok(L.metrics(cleaned).lone < L.metrics(noisy).lone / 3 && cleaned.pal.length <= 20, `clean-up removes stray squares (${L.metrics(noisy).lone} to ${L.metrics(cleaned).lone}) and caps colours (${cleaned.pal.length})`);
ok((() => { try { require('../src/picture-check.js')(L.picOnly(cleaned)); return true; } catch (e) { return false; } })(), 'a cleaned picture is still valid');
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
