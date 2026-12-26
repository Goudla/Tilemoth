// flow tests for features added after the first build. node test/features.js (after node tools/build.js)
const { make, wait, ptr } = require('./harness');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const tapCell = (win, T, i) => { const G = T.G, v = T.view; const x = v.ox + (i % G.pic.w + 0.5) * v.s, y = v.oy + (((i / G.pic.w) | 0) + 0.5) * v.s; ptr(win, 'pointerdown', x, y); ptr(win, 'pointerup', x, y); };
async function start(storage, W, H) {
  const env = make(storage, W, H); await wait(40);
  const { doc } = env;
  if (doc.getElementById('pname')) { doc.getElementById('pname').value = 'Ava'; doc.getElementById('padd').click(); await wait(20); }
  return env;
}
(async () => {
  // ---- players live in Settings: tap yourself to edit, tap someone else to switch
  let { win, doc, errors } = await start();
  doc.getElementById('who').click(); await wait(10);
  const rows = () => [...doc.querySelectorAll('.set[data-pl]')];
  ok(rows().length === 1 && /Playing now/.test(rows()[0].textContent), 'Settings lists the players, with who is playing now');
  rows()[0].click(); await wait(10);
  ok(!!doc.getElementById('e-nm'), 'tapping yourself opens the edit sheet');
  doc.getElementById('e-nm').value = 'Ava B';
  doc.querySelector('.av[data-av="owl"]').click();
  doc.getElementById('e-save').click(); await wait(10);
  const p = JSON.parse(win.localStorage.getItem('tm:players'))[0];
  ok(p.name === 'Ava B' && p.av === 'owl', 'name and picture saved: ' + p.name + '/' + p.av);
  ok(/Ava B/.test(doc.getElementById('who').getAttribute('aria-label')), 'the avatar button names the new name');
  // add a second player, switch to them, then remove them and their progress
  doc.getElementById('who').click(); await wait(10);
  doc.getElementById('s-add').click(); await wait(10);
  doc.getElementById('pname').value = 'Leo'; doc.getElementById('padd').click(); await wait(10);
  const leo = JSON.parse(win.localStorage.getItem('tm:players')).find((x) => x.name === 'Leo');
  ok(win.localStorage.getItem('tm:cur') === leo.id, 'a new player becomes the one colouring');
  win.localStorage.setItem(`tm:p:${leo.id}:lift-off`, '{"h":"x","o":"","d":0,"t":1}');
  doc.getElementById('who').click(); await wait(10);
  rows().find((r) => r.dataset.pl !== leo.id).click(); await wait(10);
  ok(win.localStorage.getItem('tm:cur') !== leo.id, 'tapping another player switches to them');
  doc.getElementById('who').click(); await wait(10);
  rows().find((r) => r.dataset.pl === leo.id).click(); await wait(10);
  doc.getElementById('who').click(); await wait(10);
  rows().find((r) => r.dataset.pl === leo.id).click(); await wait(10);
  doc.getElementById('e-remove').click(); doc.getElementById('e-remove').click(); await wait(10);
  ok(JSON.parse(win.localStorage.getItem('tm:players')).length === 1 && !win.localStorage.getItem(`tm:p:${leo.id}:lift-off`), 'removing a player removes their progress');
  ok(!!doc.getElementById('mk'), 'Make one from a photo sits at the bottom of the pictures screen');
  ok(!errors.length, 'no errors (players): ' + errors.join(' | '));

  // ---- bucket follows diagonal outlines (8-connected) on the capybara
  ({ win, doc, errors } = await start());
  const T = win.__tm;
  T.go('capybara-pixel'); await wait(60);
  const G = T.G;
  // find the colour with the most diagonal-only links and test the bucket on it
  const W = G.pic.w, cells = G.pic.cells;
  const patches = (k, n8) => { const seen = new Uint8Array(cells.length); let n = 0; for (let i = 0; i < cells.length; i++) { if (seen[i] || cells[i] !== k) continue; n++; const q = [i]; seen[i] = 1; while (q.length) { const c = q.pop(), x = c % W, y = (c / W) | 0; for (const [dx, dy] of n8 ? [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]] : [[1,0],[-1,0],[0,1],[0,-1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= G.pic.h) continue; const j = ny * W + nx; if (!seen[j] && cells[j] === k) { seen[j] = 1; q.push(j); } } } } return n; };
  let worst = 0, wk = 0;
  for (let k = 0; k < G.pic.colors.length; k++) { const d = patches(k, false) - patches(k, true); if (d > worst) { worst = d; wk = k; } }
  console.log(`  ${G.pic.names[wk]}: ${patches(wk, false)} patches side-to-side, ${patches(wk, true)} counting corners`);
  ok(worst > 0, 'capybara has a colour whose bits join only at corners');
  G.sel = wk;
  const before = G.remain[wk];
  const first = [...cells].findIndex((k, i) => k === wk && !G.filled[i]);
  T.centreOn(first % W, (first / W) | 0, 24, false);
  tapCell(win, T, first);
  ok(before - G.remain[wk] > 1, 'one bucket tap follows the corners: filled ' + (before - G.remain[wk]));

  // ---- the bottom-right corner can be pulled into view, and a fitted picture is whole and centred
  T.view.s = 30; T.view.ox = -1e6; T.view.oy = -1e6; T.clampView();
  const br = { x: T.view.ox + G.pic.w * T.view.s, y: T.view.oy + G.pic.h * T.view.s };
  ok(br.x <= T.VW() - 20 && br.y <= T.VH() - 20, `bottom-right corner can be reached (${br.x.toFixed(0)},${br.y.toFixed(0)} in ${T.VW()}x${T.VH()})`);
  T.fitView();
  const fx0 = T.view.ox, fx = T.view.ox + G.pic.w * T.view.s, fy = T.view.oy + G.pic.h * T.view.s;
  ok(fx0 >= 19 && fx <= T.VW() - 19 && fy <= T.VH() - 19 && Math.abs(fx0 - (T.VW() - fx)) < 1, `fitted picture is whole and centred (${fx0.toFixed(0)}..${fx.toFixed(0)})`);
  // with Fill off, press and hold then drag along a diagonal line paints it
  doc.getElementById('bucket').click();
  const diag = [];
  for (let i = 0; i < cells.length && !diag.length; i++) {
    if (G.filled[i]) continue; const k = cells[i], x = i % W, y = (i / W) | 0;
    const j = (y + 1) * W + x + 1;
    if (x + 1 < W && y + 1 < G.pic.h && cells[j] === k && !G.filled[j] && cells[i + 1] !== k && cells[i + W] !== k) diag.push(i, j);
  }
  if (diag.length) {
    G.sel = cells[diag[0]]; T.centreOn(diag[0] % W, (diag[0] / W) | 0, 24, false);
    const v = T.view, pt = (i) => ({ x: v.ox + (i % W + 0.5) * v.s, y: v.oy + (((i / W) | 0) + 0.5) * v.s });
    const a = pt(diag[0]), b = pt(diag[1]);
    // trace slightly off the true diagonal, as a finger does
    ptr(win, 'pointerdown', a.x, a.y); await wait(450); ptr(win, 'pointermove', (a.x + b.x) / 2 + v.s * 0.3, (a.y + b.y) / 2); ptr(win, 'pointermove', b.x, b.y); ptr(win, 'pointerup', b.x, b.y);
    ok(G.filled[diag[0]] && G.filled[diag[1]], 'dragging along a diagonal step paints both squares');
  }
  ok(!errors.length, 'no errors (capybara): ' + errors.join(' | '));

  // ---- iPad landscape: fit and corner
  ({ win, doc, errors } = await start(null, 1180, 820));
  win.__tm.go('lighthouse-bay'); await wait(60);
  ok(win.__tm.G && win.__tm.G.pic.id === 'lighthouse-bay', 'iPad: opens a Masterpiece');
  ok(!errors.length, 'no errors (iPad): ' + errors.join(' | '));


  // ---- daily picture, NEW badges, swatch rings, tap-to-zoom
  ({ win, doc, errors } = await start());
  ok(!!doc.querySelector('.continue.daily'), 'today’s picture card shows');
  ok(!doc.querySelector('.new'), 'a new player sees no NEW badges');
  const pid = JSON.parse(win.localStorage.getItem('tm:players'))[0].id;
  const known = JSON.parse(win.localStorage.getItem('tm:k:' + pid)).filter((id) => id !== 'puff');
  win.localStorage.setItem('tm:k:' + pid, JSON.stringify(known));
  doc.getElementById('tab-pics').click(); await wait(10);
  ok(!!doc.querySelector('[data-id="puff"] .new'), 'a picture the player hasn’t seen gets a NEW badge');
  doc.querySelector('[data-id="puff"]').click(); await wait(40);
  win.__tm.go(''); await wait(30);
  ok(!doc.querySelector('[data-id="puff"] .new'), 'NEW goes away once opened');
  const dailyId = doc.querySelector('.continue.daily').dataset.id;
  doc.querySelector('.continue.daily').click(); await wait(40);
  const T2 = win.__tm;
  ok(T2.G && T2.G.pic.id === dailyId, 'today’s picture opens: ' + dailyId);
  ok(doc.querySelectorAll('#sw .s svg').length > 0, 'colour chips are drawn as squircles');
  T2.go('lighthouse-bay'); await wait(60);
  T2.fitView(); const s0 = T2.view.s;
  const unpainted = [...T2.G.pic.cells].findIndex((k, i) => k >= 0 && k !== T2.G.sel);
  tapCell(win, T2, unpainted); await wait(400);
  ok(Math.abs(T2.view.s - s0) < 0.01, `a tap never zooms by itself (${s0.toFixed(1)} -> ${T2.view.s.toFixed(1)})`);
  ok(!T2.G.filled[unpainted], 'a tap on another colour paints nothing');
  const mine0 = [...T2.G.pic.cells].findIndex((k, i) => k === T2.G.sel && !T2.G.filled[i]);
  tapCell(win, T2, mine0); await wait(60);
  ok(T2.G.filled[mine0] && Math.abs(T2.view.s - s0) < 0.01, `zoomed right out (${s0.toFixed(1)}), a tap paints the square under the finger`);
  const mine = [...T2.G.pic.cells].findIndex((k, i) => k === T2.G.sel && !T2.G.filled[i]);
  T2.centreOn(mine % T2.G.pic.w, (mine / T2.G.pic.w) | 0, 11, false); await wait(20);
  if (mine >= 0) { tapCell(win, T2, mine); await wait(60); }
  ok(mine >= 0 && T2.G.filled[mine] && Math.abs(T2.view.s - 11) < 0.01, 'with squares big enough to hit but no numbers, a tap paints and stays put');
  ok(!errors.length, 'no errors (daily/new): ' + errors.join(' | '));

  // ---- sheets follow iOS: grabber, Done, outside tap, swipe down; the first player sheet can't be closed
  ({ win, doc, errors } = make(null, 390, 844)); await wait(40);
  ok(doc.querySelector('#sheet .sh-top.lock') && !doc.getElementById('sh-done'), 'first player sheet has no way out');
  doc.getElementById('veil').click(); ok(doc.getElementById('veil').classList.contains('on'), 'outside tap leaves the first sheet open');
  doc.getElementById('pskip').click(); await wait(20);
  const sheetOpen = () => doc.getElementById('veil').classList.contains('on');
  for (const [btn, name] of [['who', 'Settings'], ['jar', 'Moondust']]) {
    doc.getElementById(btn).click(); await wait(10);
    ok(sheetOpen() && doc.querySelector('#sheet .grab') && doc.getElementById('sh-done'), name + ' sheet has a grabber and Done');
    doc.getElementById('sh-done').click(); await wait(10);
    ok(!sheetOpen(), name + ' sheet closes with Done');
  }
  doc.getElementById('who').click(); await wait(10);
  doc.getElementById('veil').click(); ok(!sheetOpen(), 'tapping outside closes a sheet');
  doc.getElementById('who').click(); await wait(10);
  const top = doc.querySelector('#sheet .sh-top');
  const P = (t, el, y) => { const e = new win.Event(t, { bubbles: true }); e.pointerType = 'mouse'; e.clientX = 200; e.clientY = y; el.dispatchEvent(e); };
  P('pointerdown', top, 100); P('pointermove', win, 120); P('pointermove', win, 200); P('pointermove', win, 320); P('pointerup', win, 320); await wait(10);
  ok(!sheetOpen(), 'dragging the top bar down closes a sheet');
  doc.getElementById('who').click(); await wait(10);
  P('pointerdown', doc.querySelector('#sheet .sh-top'), 100); P('pointermove', win, 115); P('pointermove', win, 120); P('pointerup', win, 120); await wait(300);
  ok(sheetOpen(), 'a small drag springs back');
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' })); await wait(10);
  ok(!sheetOpen(), 'Escape closes a sheet');
  ok(!errors.length, 'no errors (sheets): ' + errors.join(' | '));

  // ---- the companion moth perches on the card, flies to what Find picks, then goes back
  ({ win, doc, errors } = await start());
  win.__tm.go('lighthouse-bay'); await wait(60);
  const cm = doc.getElementById('comp'), Tm = win.__tm;
  const xy = () => (cm.style.transform.match(/-?[\d.]+/g) || []).map(Number);
  const [px, py] = xy();
  const pr = doc.getElementById('back').getBoundingClientRect(), sr = doc.getElementById('stage').getBoundingClientRect();
  ok(cm.classList.contains('on') && Math.abs(px - (Tm.VW() / 2 - 18)) < 1 && Math.abs(py - (pr.top - sr.top + (pr.height - 30) / 2)) < 1, `moth sits in the top bar, off the picture (${px},${py})`);
  Tm.findNext(); await wait(500);
  const [fx2, fy2] = xy();
  ok(cm.classList.contains('fly') && Math.abs(fx2 + 18 - Tm.VW() / 2) < 2 && fy2 < Tm.VH() / 2, `moth flies to the found square (${fx2},${fy2})`);
  await wait(2300);
  ok(!cm.classList.contains('fly'), 'moth goes back to its perch');
  ok(!errors.length, 'no errors (moth): ' + errors.join(' | '));

  // ---- Find puts the square in the middle of the free area at any zoom, even at the picture's edge
  ({ win, doc, errors } = await start({ 'tm:settings': JSON.stringify({ seenColour: true }) }));
  { const Tf = win.__tm; Tf.go('lighthouse-bay'); await wait(60);
    const Gf = Tf.G, W = Gf.pic.w, cells = Gf.pic.cells; let k = -1; for (let i = cells.length - 1; k < 0; i--) k = cells[i]; Gf.sel = k;
    const mine = [...cells.keys()].filter((i) => cells[i] === k), last = mine[mine.length - 1];
    mine.forEach((i) => { if (i !== last) Tf.fillCell(i, false); }); Tf.afterFill(); Gf.sel = k;
    for (const [s0, corner] of [[0, 0], [20, 1], [48, 2]]) {
      if (s0) Tf.centreOn(corner === 1 ? 0 : W - 1, 0, s0, false); else Tf.fitView();
      Tf.findNext(); await wait(700);
      const v = Tf.view, a = Tf.AREA(), x = v.ox + ((last % W) + 0.5) * v.s, y = v.oy + (((last / W) | 0) + 0.5) * v.s;
      ok(Math.abs(x - (a.x + a.w / 2)) < v.s && Math.abs(y - (a.y + a.h / 2)) < v.s, `Find centres a bottom-edge square from zoom ${s0 || 'fit'} (${x.toFixed(0)},${y.toFixed(0)} vs ${(a.x + a.w / 2).toFixed(0)},${(a.y + a.h / 2).toFixed(0)})`);
    }
  }
  ok(!errors.length, 'no errors (find): ' + errors.join(' | '));

  // ---- leaving: after "Next", closing goes to the pictures, not back to the finished picture
  ({ win, doc, errors } = await start());
  win.__tm.go('lift-off'); await wait(60);
  win.__tm.go('puff', true); await wait(60);
  ok(win.location.hash === '#puff' && win.__tm.G.pic.id === 'puff', 'Next opens the next picture');
  win.__tm.go(''); await wait(80);
  ok(doc.getElementById('home').classList.contains('on') && !win.location.hash, 'closing lands on the pictures screen');
  ok(!errors.length, 'no errors (leaving): ' + errors.join(' | '));

  // ---- colouring screen: zoom out appears when zoomed in, two-finger double tap zooms out, long press paints
  ({ win, doc, errors } = await start({ 'tm:settings': JSON.stringify({ seenColour: true }) }));
  const Tz = win.__tm; Tz.go('lighthouse-bay'); await wait(60);
  const Gz = Tz.G; Tz.fitView(); const sFit = Tz.view.s; win.requestAnimationFrame(() => {}); await wait(40);
  ok(!doc.getElementById('play').classList.contains('zoomed'), 'zoom out button hidden when the whole picture shows');
  const cz = [...Gz.pic.cells].findIndex((k, i) => k === Gz.sel && !Gz.filled[i]);
  Tz.centreOn(cz % Gz.pic.w, (cz / Gz.pic.w) | 0, 30, false); await wait(40);
  ok(doc.getElementById('play').classList.contains('zoomed'), 'and shown once zoomed in');
  const pl = doc.getElementById('pill');
  ok(!pl.classList.contains('on'), 'no label sits over the picture while colouring');
  doc.querySelector(`#sw .s[data-k="${Gz.sel}"]`).click(); await wait(20);
  ok(pl.classList.contains('on') && new RegExp(`^${Gz.sel + 1} · .+$`).test(pl.textContent) && !/left/.test(pl.textContent), 'picking a colour flashes its name: ' + pl.textContent);
  await wait(1300);
  ok(!pl.classList.contains('on'), 'and the name goes again');
  const two = () => { ptr(win, 'pointerdown', 100, 200, 1); ptr(win, 'pointerdown', 200, 200, 2); ptr(win, 'pointerup', 100, 200, 1); ptr(win, 'pointerup', 200, 200, 2); };
  two(); await wait(60); two(); await wait(500);
  ok(Math.abs(Tz.view.s - sFit) < 0.01, `two-finger double tap zooms out to the whole picture (${Tz.view.s.toFixed(1)} vs ${sFit.toFixed(1)})`);
  Tz.centreOn(cz % Gz.pic.w, (cz / Gz.pic.w) | 0, 30, false);
  const v = Tz.view, at = (i) => ({ x: v.ox + (i % Gz.pic.w + 0.5) * v.s, y: v.oy + (((i / Gz.pic.w) | 0) + 0.5) * v.s });
  const p0 = at(cz), r0 = Gz.remain[Gz.sel];
  ptr(win, 'pointerdown', p0.x, p0.y); await wait(450);
  ok(Gz.filled[cz] && r0 - Gz.remain[Gz.sel] === 1, 'with Fill on, a long press paints just the square under the finger');
  ptr(win, 'pointerup', p0.x, p0.y); await wait(10);
  // the power-ups card closes when tapping outside it
  doc.getElementById('more').click(); await wait(5);
  doc.getElementById('pveil').dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
  ok(!doc.getElementById('power').classList.contains('on'), 'tapping outside closes Power-ups');
  ok(!errors.length, 'no errors (colouring screen): ' + errors.join(' | '));

  // ---- the Fill on tip shows for the first three pictures opened, then no more
  ({ win, doc, errors } = await start());
  { const shown = [];
    for (const id of ['lift-off', 'puff', 'snow-day', 'cool-cactus']) { win.__tm.go(id); await wait(40); shown.push(doc.getElementById('tip').classList.contains('on')); win.__tm.go(''); await wait(20); }
    ok(shown.join() === 'true,true,true,false', 'the Fill on tip shows on the first three pictures only: ' + shown.join()); }
  // ---- storage version and errors
  ({ win, doc, errors } = await start());
  ok(win.localStorage.getItem('tm:v') === '4', 'storage version recorded');
  win.__tm.go('lift-off'); await wait(40);
  const T3 = win.__tm; const c = [...T3.G.pic.cells].findIndex((k) => k === T3.G.sel); T3.fillCell(c); T3.afterFill();
  win.dispatchEvent(new win.ErrorEvent('error', { message: 'boom' }));
  await wait(5);
  ok(/Your colouring is saved/.test(doc.getElementById('pill').textContent), 'an error says progress is saved, in the label while colouring');
  ok(JSON.parse(win.localStorage.getItem(Object.keys(win.localStorage).find((k) => /^tm:p:.*:lift-off$/.test(k)))).o.length > 0, 'and the picture really was saved');

  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
