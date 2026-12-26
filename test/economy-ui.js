// Moondust, Finds, tools and moths in the app, plus the Plus screens with payments switched on (test build only)
const { make, wait, ptr } = require('./harness');
const { execSync } = require('child_process');
const fs = require('fs');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
async function start(storage, W, H, page) {
  const env = make(storage, W, H, page); await wait(40);
  const { doc } = env;
  if (doc.getElementById('pname')) { doc.getElementById('pname').value = 'Ava'; doc.getElementById('padd').click(); await wait(20); }
  return env;
}
const wallet = (win) => { const id = JSON.parse(win.localStorage.getItem('tm:players'))[0].id; return JSON.parse(win.localStorage.getItem('tm:w:' + id) || '{}'); };
const tap = (win, T, i) => { const G = T.G, v = T.view; const x = v.ox + (i % G.pic.w + 0.5) * v.s, y = v.oy + (((i / G.pic.w) | 0) + 0.5) * v.s; ptr(win, 'pointerdown', x, y); ptr(win, 'pointerup', x, y); };
const helped = (G) => G.helped.reduce((a, b) => a + b, 0);
(async () => {
  let { win, doc, errors } = await start();
  const T = win.__tm;
  ok(doc.querySelector('#jar span').textContent === '0', 'jar starts at 0');
  ok(!doc.querySelector('.plus-tag') && !doc.querySelector('.locked'), 'payments off: no Plus locks anywhere');
  // the Moondust sheet shows what's free (Fills and Finds), not a second copy of the home week card
  doc.getElementById('jar').click(); await wait(5);
  const sh = doc.getElementById('sheet');
  ok(!sh.querySelector('.week') && /Free Finds\s*3\s*left/.test(sh.textContent) && /Free Fills\s*10\s*left/.test(sh.textContent), 'the Moondust sheet shows free Finds and Fills, and no week card');
  ok(/Resets (Monday|tonight)/.test(doc.getElementById('ev-week').textContent), 'the week card says when it resets, not a countdown');
  doc.getElementById('veil').click(); await wait(5);
  T.go('lighthouse-bay'); await wait(60);
  const G = T.G;
  ok(doc.getElementById('findn').textContent === '3', 'Find shows 3 free');
  ok(doc.getElementById('bucket').getAttribute('aria-pressed') === 'true', 'Fill is on to start');
  // with Fill on, one tap paints a whole patch and counts as one tap of effort
  const big = G.pic.counts.indexOf(Math.max(...G.pic.counts));
  G.sel = big; T.updateSwatches(false);
  const c0 = [...G.pic.cells].findIndex((k) => k === big);
  T.centreOn(c0 % G.pic.w, (c0 / G.pic.w) | 0, 20, false);
  const r0 = G.remain[big]; tap(win, T, c0); await wait(10);
  ok(r0 - G.remain[big] > 1, `a tap with Fill paints the patch (${r0 - G.remain[big]} squares)`);
  ok(wallet(win).pics['lighthouse-bay'].e === 1, 'one Fill tap is one tap of effort, however big the patch');
  ok(+doc.querySelector('#jar2 span').textContent.replace(/,/g, '') === wallet(win).dust, 'the Moondust pill on the colouring screen shows the wallet');
  // Fill uses free Fills: a new player has 10; that tap used one
  const pidF = JSON.parse(win.localStorage.getItem('tm:players'))[0].id, wf = T.eco.wallet(pidF);
  ok(wallet(win).fills === 9 && doc.getElementById('filln').textContent === '9', 'the Fill tap used one of 10 free Fills, and the badge says 9');
  // with no free Fills, the badge shows the price, and a Fill tap costs 1 Moondust, shown leaving the pill
  wf.fills = 0; wf.dust = 2;
  const W = G.pic.w, pair = () => [...G.pic.cells].findIndex((k, i) => k >= 0 && !G.filled[i] && (i % W) + 1 < W && G.pic.cells[i + 1] === k && !G.filled[i + 1]);
  doc.getElementById('bucket').click(); doc.getElementById('bucket').click(); await wait(5); // refresh the badge
  ok(doc.getElementById('filln').classList.contains('cost') && /1$/.test(doc.getElementById('filln').textContent), 'with no free Fills the badge shows the price: 1 Moondust');
  let c1 = pair(), k1 = G.pic.cells[c1]; G.sel = k1; T.updateSwatches(false); T.centreOn(c1 % W, (c1 / W) | 0, 20, false);
  let r1 = G.remain[k1]; tap(win, T, c1); await wait(10);
  ok(r1 - G.remain[k1] > 1 && wf.dust === 1 && doc.getElementById('bucket').getAttribute('aria-pressed') === 'true', 'a Fill tap with no free Fills paints the patch for 1 Moondust');
  ok(+doc.querySelector('#jar2 span').textContent.replace(/,/g, '') === 1, 'and the Moondust pill drops to match');
  // with no Moondust either, a Fill tap paints just the square under the finger and Fill turns itself off
  wf.dust = 0; c1 = pair(); k1 = G.pic.cells[c1]; G.sel = k1; T.updateSwatches(false); T.centreOn(c1 % W, (c1 / W) | 0, 20, false);
  r1 = G.remain[k1]; tap(win, T, c1); await wait(10);
  ok(c1 >= 0 && r1 - G.remain[k1] === 1 && doc.getElementById('bucket').getAttribute('aria-pressed') === 'false', 'with no Moondust: the tap paints one square and Fill turns off');
  ok(G.msg && /Out of Moondust for Fill/.test(G.msg.text), 'and says so: ' + (G.msg && G.msg.text));
  // tapping Fill then spends nothing and keeps it off, saying free Fills come tomorrow
  doc.getElementById('bucket').click(); await wait(5);
  ok(wf.dust === 0 && doc.getElementById('bucket').getAttribute('aria-pressed') === 'false' && G.msg && /free Fills come tomorrow/.test(G.msg.text), 'with no Moondust, tapping Fill keeps it off: ' + (G.msg && G.msg.text));
  // with Moondust, tapping Fill turns it on: that is the agreement to spend 1 a patch
  wf.dust = 12; doc.getElementById('bucket').click(); await wait(5);
  ok(wf.dust === 12 && doc.getElementById('bucket').getAttribute('aria-pressed') === 'true', 'with Moondust, tapping Fill turns it on without spending');
  wf.dust = 0; wf.fills = 9;
  // Find: 3 free, then 5 Moondust; the patch it shows earns nothing; the same square again is free
  const sel = G.remain.findIndex((r, k) => r > 40 && k !== big); G.sel = sel; T.updateSwatches(false);
  T.findNext();
  const shown = G.lastFind, h1 = helped(G);
  ok(wallet(win).finds === 2 && h1 > 0 && G.helped[shown], `Find used a free one and marked its patch (${h1} squares)`);
  T.findNext(); ok(wallet(win).finds === 2 && G.lastFind === shown, 'pressing Find again shows the same square for free');
  const e0 = wallet(win).pics['lighthouse-bay'].e; tap(win, T, shown); await wait(5);
  ok(G.filled[shown] && wallet(win).pics['lighthouse-bay'].e === e0, 'painting the found patch earns nothing');
  T.findNext(); tap(win, T, G.lastFind); await wait(5); T.findNext(); ok(wallet(win).finds === 0, 'free Finds used up');
  ok(doc.getElementById('findn').classList.contains('cost') && /5/.test(doc.getElementById('findn').textContent), 'Find now shows its price, 5');
  const live = T.eco.wallet(JSON.parse(win.localStorage.getItem('tm:players'))[0].id); live.dust = 200;
  tap(win, T, G.lastFind); await wait(5); T.findNext();
  ok(live.dust === 195, 'the next Find costs 5 Moondust');
  // power-ups: the + on Find opens Find, Brush, Bomb, Lantern and Wand with prices
  doc.getElementById('more').click(); await wait(5);
  ok(doc.getElementById('power').classList.contains('on') && [...doc.querySelectorAll('#power .pw')].map((b) => b.dataset.pw).join() === 'find,brush,bomb,lantern,wand', 'the + opens Power-ups: Find, Brush, Bomb, Lantern, Wand');
  ok(/Paints all the \d+s left/.test(doc.getElementById('power').textContent), 'the Wand says what it paints');
  const d1 = live.dust; doc.querySelector('[data-pw=lantern]').click(); await wait(5);
  ok(live.dust === d1 - 10 && G.lantern && [...G.pic.cells].every((k, i) => k !== G.sel || G.filled[i] || G.helped[i]), 'Lantern costs 10, lights every square left and marks them');
  // Wand: paints every square left in the colour for 5 + 1 per patch
  const wsel = G.remain.findIndex((r, k) => r > 0 && k !== G.sel && k !== big); G.sel = wsel; T.updateSwatches(false);
  let patches = 0; { const seen = new Set(); [...G.pic.cells].forEach((k, i) => { if (k !== wsel || G.filled[i] || seen.has(i)) return; patches++; const q = [i]; seen.add(i); while (q.length) { const c = q.pop(), x = c % G.pic.w, y = (c / G.pic.w) | 0; for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]) { const nx = x + dx, ny = y + dy, j = ny * G.pic.w + nx; if (nx < 0 || ny < 0 || nx >= G.pic.w || ny >= G.pic.h || seen.has(j) || G.pic.cells[j] !== wsel || G.filled[j]) continue; seen.add(j); q.push(j); } } }); }
  const cost = Math.max(10, Math.min(60, 5 + patches)), d2 = live.dust;
  doc.getElementById('more').click(); await wait(5);
  ok(new RegExp(`${cost}\\s*$`).test(doc.querySelector('[data-pw=wand]').textContent.trim()), `Wand shows its price before use (${cost} for ${patches} patches)`);
  doc.querySelector('[data-pw=wand]').click(); await wait(10);
  ok(G.remain[wsel] === 0 && live.dust === d2 - cost, `Wand painted every square of the colour for ${cost}`);
  // Bomb: armed from Power-ups, it waits for a tap, then paints every colour within 4 squares for 8. Nothing it paints earns.
  const unpainted = () => G.pic.cells.reduce((n, k, i) => n + (k >= 0 && !G.filled[i] ? 1 : 0), 0);
  const centre = (() => { let best = -1, bn = -1; for (let i = 0; i < G.pic.cells.length; i++) { if (G.filled[i] || G.pic.cells[i] < 0) continue; const x = i % G.pic.w, y = (i / G.pic.w) | 0; let n = 0; for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const j = (y + dy) * G.pic.w + x + dx; if (x + dx >= 0 && x + dx < G.pic.w && y + dy >= 0 && y + dy < G.pic.h && !G.filled[j] && G.pic.cells[j] >= 0) n++; } if (n > bn) { bn = n; best = i; } } return best; })();
  T.centreOn(centre % G.pic.w, (centre / G.pic.w) | 0, 16, false); await wait(5);
  doc.getElementById('more').click(); await wait(5); doc.querySelector('[data-pw=bomb]').click(); await wait(5);
  ok(G.armed === 'bomb' && doc.getElementById('more').classList.contains('armed') && /Tap where the bomb/.test(doc.getElementById('pill').textContent), 'arming the Bomb says to tap where it lands');
  ok(live.dust === d2 - cost, 'arming costs nothing yet');
  const u0 = unpainted(), e1 = wallet(win).pics['lighthouse-bay'].e, colours0 = new Set(); tap(win, T, centre); await wait(10);
  for (let i = 0; i < G.pic.cells.length; i++) if (G.filled[i] && G.helped[i] && !G.order.slice(0, G.order.length - (u0 - unpainted())).includes(i)) colours0.add(G.pic.cells[i]);
  ok(u0 - unpainted() >= 20 && colours0.size >= 2, `the Bomb painted ${u0 - unpainted()} squares in ${colours0.size} colours`);
  ok(live.dust === d2 - cost - 8 && !G.armed && wallet(win).pics['lighthouse-bay'].e === e1, 'the Bomb cost 8, put itself away and earned nothing');
  // putting an armed power-up away costs nothing
  doc.getElementById('more').click(); await wait(5); doc.querySelector('[data-pw=bomb]').click(); await wait(5);
  doc.getElementById('more').click(); await wait(5);
  ok(!G.armed && live.dust === d2 - cost - 8 && !doc.getElementById('power').classList.contains('on'), 'tapping the armed button puts the Bomb away for free');
  // Brush: one swipe paints every colour under it, up to 40 squares, for 6
  doc.getElementById('more').click(); await wait(5); doc.querySelector('[data-pw=brush]').click(); await wait(5);
  const u1 = unpainted(), v = T.view, row = (centre / G.pic.w) | 0;
  let y0 = -1; for (let dy = 0; dy < G.pic.h && y0 < 0; dy++) for (const yy of [row + dy, row - dy]) { if (yy < 0 || yy >= G.pic.h) continue; let n = 0; for (let x = 0; x < G.pic.w; x++) if (!G.filled[yy * G.pic.w + x] && G.pic.cells[yy * G.pic.w + x] >= 0) n++; if (n > 8) { y0 = yy; break; } }
  const py = v.oy + (y0 + 0.5) * v.s;
  ptr(win, 'pointerdown', v.ox + 0.5 * v.s, py); for (let x = 1; x < G.pic.w; x++) ptr(win, 'pointermove', v.ox + (x + 0.5) * v.s, py); ptr(win, 'pointerup', v.ox + (G.pic.w - 0.5) * v.s, py); await wait(10);
  ok(u1 - unpainted() > 0 && u1 - unpainted() <= 40, `one Brush swipe painted ${u1 - unpainted()} squares (40 at most)`);
  ok(live.dust === d2 - cost - 14 && !G.armed, 'the Brush cost 6 and put itself away after one swipe');
  // a row you can't afford reads as unavailable before you tap it
  const keep = live.dust; live.dust = 7;
  doc.getElementById('more').click(); await wait(5);
  const pr = (k) => doc.querySelector(`[data-pw=${k}]`);
  ok(!pr('brush').classList.contains('short') && pr('bomb').classList.contains('short') && /^Need/.test(pr('bomb').querySelector('em').textContent.trim()) && !/Need/.test(pr('brush').querySelector('em').textContent), 'with 7 Moondust the Bomb row says Need 8 and the Brush row shows its price');
  ok(pr('bomb').getAttribute('aria-label') === 'Bomb, costs 8 Moondust, you have 7', 'the row tells a screen reader the price and what you have');
  ok(/All colours, 4 squares out/.test(pr('bomb').textContent), 'the Bomb says how far it reaches');
  doc.getElementById('more').click(); await wait(5); live.dust = keep;
  // hidden moth: found with help pays nothing, but still goes in the Mothbook
  const mc = G.moth; ok(mc >= 0, 'picture has a hidden moth square');
  G.helped[mc] = 1; const d3 = live.dust; G.sel = G.pic.cells[mc]; T.fillCell(mc); T.afterFill();
  ok(wallet(win).cards.includes('lighthouse-bay') && live.dust - d3 < 10, 'a moth a power-up showed goes in the Mothbook without the 10');
  // help is saved with the picture and comes back after leaving
  T.go(''); await wait(30); T.go('lighthouse-bay'); await wait(60);
  ok(helped(T.G) >= h1, 'squares a power-up helped with are remembered');
  // finish a small picture by hand: the full bonus
  T.go('lift-off'); await wait(60);
  const G2 = T.G, dBefore = live.dust;
  for (let k = 0; k < G2.pic.colors.length; k++) { G2.sel = k; for (let i = 0; i < G2.pic.cells.length; i++) if (G2.pic.cells[i] === k) T.fillCell(i, false); T.afterFill(); }
  await wait(1500);
  ok(G2.done && live.dust - dBefore >= 3, 'finishing a quick one by hand pays out: +' + (live.dust - dBefore));
  ok(doc.getElementById('done').classList.contains('on') && /FINISHED/.test(doc.getElementById('done').textContent), 'the finished screen shows');
  // finish one with power-ups only: no bonus, and the screen says why
  T.go('snow-day'); await wait(60);
  const G3 = T.G, dB = live.dust; G3.helped.fill(1);
  for (let k = 0; k < G3.pic.colors.length; k++) { G3.sel = k; for (let i = 0; i < G3.pic.cells.length; i++) if (G3.pic.cells[i] === k) T.fillCell(i, false); T.afterFill(); }
  await wait(1500);
  ok(live.dust === dB, 'a picture painted with power-ups pays nothing');
  ok(/no Moondust this time/.test(doc.getElementById('done').textContent), 'and the finished screen says why');
  // shop: buy a moth
  win.__tm.go(''); await wait(30);
  const pid0 = JSON.parse(win.localStorage.getItem('tm:players'))[0].id, st = JSON.parse(win.localStorage.getItem('tm:w:' + pid0));
  st.dust = 100; win.localStorage.setItem('tm:w:' + pid0, JSON.stringify(st));
  T.eco.forget(pid0);
  doc.getElementById('jar').click(); await wait(10);
  ok(doc.querySelectorAll('.mo').length === 7, 'shop lists 7 moths');
  { const card = [...doc.querySelectorAll('.dcard')].map((d) => d.textContent).join(' | ');
    ok(/Free Fills/.test(card) && /5 more a day/.test(card) && /Then 1 Moondust a Fill/.test(card), 'the Moondust sheet says free Fills left, 5 more a day, then 1 Moondust a Fill: ' + card); }
  doc.querySelector('[data-m="rosy"]').click(); await wait(10);
  ok(wallet(win).comp === 'rosy' && wallet(win).dust === 40, 'bought Rosy maple for 60');
  ok(!errors.length, 'no errors (economy): ' + errors.join(' | '));

  // ---- an old save (before this version) opens and keeps what matters
  const oldPid = 'old1', lh = 'lift-off';
  ({ win, doc, errors } = await start({
    'tm:v': '2', 'tm:players': JSON.stringify([{ id: oldPid, name: 'Sam', av: 'owl' }]), 'tm:cur': oldPid,
    ['tm:w:' + oldPid]: JSON.stringify({ v: 1, dust: 137, finds: 14, day: '2000-01-01', dn: 10957, charge: 10, charged: 1, pics: {}, moths: ['classic', 'rosy'], comp: 'rosy', cards: ['puff'], tiles: {}, week: { n: 0, days: [] }, weekPaid: -1, dailyPaid: '', mothDay: { d: '', n: 0 }, earned: 200 }),
  }));
  const To = win.__tm; const pic = To.PICS.find((x) => x.id === lh);
  win.localStorage.setItem(`tm:p:${oldPid}:${lh}`, JSON.stringify({ h: pic.hash, o: [0, 1, 2, 3].filter((i) => pic.cells[i] >= 0).map((n) => n.toString(36)).join('.'), d: 0, t: Date.now() }));
  To.go(''); await wait(20); To.go(lh); await wait(60);
  const wo = JSON.parse(win.localStorage.getItem('tm:w:' + oldPid));
  ok(wo.v === 5 && wo.fills === 10 && wo.dust === 137 && wo.comp === 'rosy' && wo.finds === 9 && !('charged' in wo), `old wallet kept its Moondust, moth and Mothbook (finds ${wo.finds})`);
  ok(To.G && To.G.order.length > 0 && To.G.helped.every((x) => !x), 'old picture progress opens, with nothing marked as helped');
  ok(!errors.length, 'no errors (old save): ' + errors.join(' | '));

  // ---- payments switched on (test build only)
  execSync('node tools/build.js', { cwd: __dirname + '/..', env: { ...process.env, TM_PAYMENTS: 'web', TM_OUT: 'plus.html' } });
  const page = fs.readFileSync(__dirname + '/../out/plus.html', 'utf8');
  ({ win, doc, errors } = await start(null, 390, 844, page));
  const locked = doc.querySelectorAll('.locked').length;
  ok(locked > 0 && !doc.querySelector('[data-id="lift-off"].locked'), `payments on: ${locked} pictures marked Plus, Warm-ups open`);
  doc.querySelector('.locked').click(); await wait(30);
  ok(doc.getElementById('veil').classList.contains('on') && /Tilemoth Plus/.test(doc.getElementById('sheet').textContent), 'opening a Plus picture shows the Plus screen');
  ok(/A\$54\.99/.test(doc.getElementById('sheet').textContent) && /A\$9\.99/.test(doc.getElementById('sheet').textContent), 'prices shown up front');
  ok(/never sold/.test(doc.getElementById('sheet').textContent), 'says Moondust and Finds are never sold');
  ok(doc.querySelector('[data-plan]').disabled, 'with no checkout set up, buy buttons are off');
  // pretend checkout
  win.TM_WEB_CHECKOUT = { open: () => Promise.resolve({ plus: true, until: Date.now() + 864e5, source: 'web' }) };
  doc.getElementById('sh-done').click(); await wait(250);
  ok(!errors.length, 'no errors (plus): ' + errors.join(' | '));
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
