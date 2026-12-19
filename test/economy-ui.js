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
(async () => {
  let { win, doc, errors } = await start();
  const T = win.__tm;
  ok(doc.querySelector('#jar span').textContent === '0', 'jar starts at 0');
  ok(!doc.querySelector('.plus-tag') && !doc.querySelector('.card.locked'), 'payments off: no Plus locks anywhere');
  T.go('lighthouse-bay'); await wait(60);
  const G = T.G;
  ok(doc.getElementById('findn').textContent === '5', 'Find shows 5 free');
  // bucket-fill the biggest colour: earns dust and charges a Find
  const big = G.pic.counts.indexOf(Math.max(...G.pic.counts));
  G.sel = big; T.updateSwatches(false);
  doc.getElementById('bucket').click();
  const c0 = [...G.pic.cells].findIndex((k) => k === big);
  T.centreOn(c0 % G.pic.w, (c0 / G.pic.w) | 0, 20, false);
  const v = T.view; const px = v.ox + (c0 % G.pic.w + 0.5) * v.s, py = v.oy + (((c0 / G.pic.w) | 0) + 0.5) * v.s;
  ptr(win, 'pointerdown', px, py); ptr(win, 'pointerup', px, py); await wait(10);
  const painted = G.order.length, w1 = wallet(win);
  const bonus = G.remain[big] === 0 && G.pic.counts[big] >= 150 ? 2 : 0;
  ok(w1.dust === Math.floor(painted / 50) + bonus, `dust = squares/50 (+2 for a finished colour): ${painted} squares -> ${w1.dust}`);
  ok(+doc.querySelector('#jar2 span').textContent.replace(/,/g, '') === w1.dust, 'jar in the top bar shows it');
  ok(w1.charged === 1 && doc.getElementById('findn').textContent === '6', 'painting charged a Find (6 shown)');
  doc.getElementById('bucket').click();
  // spend all Finds, then dust
  G.sel = G.remain.findIndex((r) => r > ER().lastFree + 2);
  for (let i = 0; i < 6; i++) T.findNext();
  ok(wallet(win).finds === 0 && wallet(win).charged === 0, 'six Finds used the charged one and the five free');
  ok(doc.getElementById('findn').classList.contains('cost'), 'Find now shows its price');
  const d0 = wallet(win).dust; T.findNext();
  ok(wallet(win).dust === d0 - 1, 'next Find cost 1 dust');
  // Lantern and Wand
  doc.getElementById('tools').click(); await wait(5);
  ok(doc.getElementById('toolpop').classList.contains('on'), 'tools menu opens');
  const d1 = wallet(win).dust; doc.getElementById('t-lantern').click();
  ok(wallet(win).dust === d1 - 3 && T.G.lantern, 'Lantern costs 3 and lights up');
  T.fitView(); const d2 = wallet(win).dust;
  doc.getElementById('t-wand').click();
  ok(wallet(win).dust === d2, 'Wand refuses (and costs nothing) when zoomed out');
  const sel = G.sel, first = [...G.pic.cells].findIndex((k, i) => k === sel && !G.filled[i]);
  T.centreOn(first % G.pic.w, (first / G.pic.w) | 0, 24, false);
  const before = G.remain[sel]; doc.getElementById('t-wand').click();
  const did = before - G.remain[sel];
  ok(did > 0 && did <= 60 && wallet(win).dust >= d2 - 6, `Wand painted ${did} squares (max 60) for 6`);
  // hidden moth
  const mc = G.moth; ok(mc >= 0, 'picture has a hidden moth square');
  G.sel = G.pic.cells[mc]; T.fillCell(mc); T.afterFill();
  ok(wallet(win).cards.includes('lighthouse-bay'), 'painting it adds a Mothbook card');
  // finish a small picture: finish bonus
  T.go('lift-off'); await wait(60);
  const G2 = T.G, dBefore = wallet(win).dust;
  for (let k = 0; k < G2.pic.colors.length; k++) { G2.sel = k; for (let i = 0; i < G2.pic.cells.length; i++) if (G2.pic.cells[i] === k) T.fillCell(i, false); T.afterFill(); }
  await wait(20);
  ok(G2.done && wallet(win).finish !== 0, 'picture finished');
  const gained = wallet(win).dust - dBefore;
  ok(gained >= 3, 'finishing a Warm-up paid out: +' + gained);
  // shop: buy a moth
  win.__tm.go(''); await wait(30);
  const st = JSON.parse(win.localStorage.getItem('tm:w:' + JSON.parse(win.localStorage.getItem('tm:players'))[0].id));
  st.dust = 100; win.localStorage.setItem('tm:w:' + JSON.parse(win.localStorage.getItem('tm:players'))[0].id, JSON.stringify(st));
  T.eco.forget(JSON.parse(win.localStorage.getItem('tm:players'))[0].id);
  doc.getElementById('jar').click(); await wait(10);
  ok(doc.querySelectorAll('.mo').length === 7, 'shop lists 7 moths');
  doc.querySelector('[data-m="rosy"]').click(); await wait(10);
  ok(wallet(win).comp === 'rosy' && wallet(win).dust === 40, 'bought Rosy maple for 60');
  ok(!errors.length, 'no errors (economy): ' + errors.join(' | '));

  // ---- payments switched on (test build only)
  execSync('node tools/build.js', { cwd: __dirname + '/..', env: { ...process.env, TM_PAYMENTS: 'web', TM_OUT: 'plus.html' } });
  const page = fs.readFileSync(__dirname + '/../out/plus.html', 'utf8');
  ({ win, doc, errors } = await start(null, 390, 844, page));
  const locked = doc.querySelectorAll('.card.locked').length;
  ok(locked > 0 && !doc.querySelector('.card[data-id="lift-off"].locked'), `payments on: ${locked} pictures marked Plus, Warm-ups open`);
  doc.querySelector('.card.locked').click(); await wait(30);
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
function ER() { return { lastFree: 3 }; }
