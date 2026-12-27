let jsdom; try { jsdom = require('jsdom'); } catch (e) { jsdom = require('/tmp/jsd/node_modules/jsdom'); }
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/../out/index.html', 'utf8');
function make(storage, W = 390, H = 844) {
  const errors = [];
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://x.test/', beforeParse(win) {
    win.matchMedia = () => ({ matches: false, addEventListener() {} });
    win.innerWidth = W; win.innerHeight = H;
    const calls = { fillText: 0, drawImage: 0, strokeRect: 0 };
    win.__calls = calls;
    win.HTMLCanvasElement.prototype.getContext = function () {
      const self = this;
      return new Proxy({}, { get(t, k) {
        if (k === 'canvas') return self;
        if (k === 'createImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
        if (k === 'measureText') return () => ({ width: 10 });
        if (k in t) return t[k];
        return (...a) => { if (k in calls) calls[k]++; };
      }, set(t, k, v) { t[k] = v; return true; } });
    };
    win.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA==';
    win.Element.prototype.getBoundingClientRect = function () {
      if (this.id === 'stage' || this.id === 'cv') return { left: 0, top: 60, width: W, height: H - 60 - 170, right: W, bottom: H - 170 };
      // the colouring top bar, laid out as on a phone: Back on the left, Moondust and Settings on the right
      if (this.id === 'back') return { left: 12, top: 20, width: 100, height: 44, right: 112, bottom: 64 };
      if (this.id === 'jar2') return { left: W - 64 - 90, top: 20, width: 90, height: 44, right: W - 64, bottom: 64 };
      if (this.id === 'gear2') return { left: W - 56, top: 20, width: 44, height: 44, right: W - 12, bottom: 64 };
      return { left: 0, top: 0, width: 100, height: 40 };
    };
    win.Element.prototype.scrollIntoView = function () {};
    win.Element.prototype.setPointerCapture = function () {};
    if (storage) Object.keys(storage).forEach((k) => win.localStorage.setItem(k, storage[k]));
    win.addEventListener('error', (e) => errors.push(e.message));
  }});
  dom.window.console.error = (...a) => errors.push(a.join(' '));
  return { dom, win: dom.window, doc: dom.window.document, errors };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ptr = (win, type, x, y, id = 1) => { const e = new win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y + 60 }); Object.defineProperty(e, 'pointerId', { value: id }); win.document.getElementById('cv').dispatchEvent(e); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  // ---- first launch
  let { win, doc, errors } = make();
  await wait(50);
  ok(doc.getElementById('veil').classList.contains('on'), 'first launch shows player sheet');
  doc.getElementById('pname').value = 'Ava';
  doc.getElementById('padd').click();
  await wait(20);
  ok(!doc.getElementById('veil').classList.contains('on'), 'sheet closes after adding player');
  const shown = () => doc.querySelectorAll('.tile[data-id], .card[data-id]').length;
  ok(shown() === 22, '22 pictures on the pictures screen: ' + shown());
  ok(!!doc.getElementById('mk'), 'Make one from a photo shown');
  ok(/Ava/.test(doc.getElementById('who').getAttribute('aria-label')), 'player button names the player');
  // ---- open a picture
  doc.querySelector('.tile[data-id="lift-off"]').click();
  await wait(60);
  const T = win.__tm;
  ok(doc.getElementById('play').classList.contains('on') && T.G && T.G.pic.id === 'lift-off', 'opened lift-off');
  ok(doc.querySelectorAll('#sw .s').length === T.G.pic.colors.length, 'swatches match palette');
  ok(win.__calls.drawImage > 0, 'canvas drew');
  // ---- the Moondust count rolls instead of a floating +N pill, and a screen reader hears one update
  {
    const w = T.eco.wallet(win.localStorage.getItem('tm:cur')), j2 = doc.getElementById('jar2'), shown = () => j2.querySelector('.dn').dataset.v;
    const start = w.dust; T.earnFx(0);
    w.dust += 3; T.earnFx(3); await wait(30); w.dust += 2; T.earnFx(2, 'Weekly goal done!');
    ok(j2.getAttribute('aria-label').startsWith(`${start + 5} Moondust`), 'the button says the new count at once: ' + j2.getAttribute('aria-label'));
    ok(!doc.querySelector('.earn'), 'no floating +N pill');
    ok(doc.getElementById('pill').textContent === 'Weekly goal done!', 'the reason goes on the message line');
    const mid = shown(); await wait(1100);
    ok(shown() === String(start + 5) && j2.querySelectorAll('.dn i').length === String(start + 5).length, 'the count rolls to ' + (start + 5) + ' (on the way: ' + mid + ')');
    ok(doc.getElementById('jar-live').textContent === `5 Moondust earned. ${start + 5} now.`, 'two quick changes are heard as one: ' + doc.getElementById('jar-live').textContent);
    ok(!T.jarRoll.raf && !j2.querySelector('.dn').style.minWidth, 'the roll ends and lets the width go');
    w.dust -= 1; T.earnFx(-1); await wait(1100);
    ok(shown() === String(start + 4) && doc.getElementById('jar-live').textContent === `1 Moondust spent. ${start + 4} now.`, 'spending rolls it down and says so once');
    w.dust = start;
    // with Calm on, the number just changes
    T.settings.calm = true; w.dust += 4; T.earnFx(4); ok(shown() === String(start + 4), 'with Calm on the number changes at once'); T.settings.calm = false; w.dust = start; T.earnFx(0);
  }
  // a jump (no animation) stops a camera move that is still running, so the move can't pull the view back
  { const v0 = { ...T.view }; T.G.cam = { from: v0, to: { s: v0.s * 0.5, ox: v0.ox, oy: v0.oy }, t: win.performance.now(), dur: 1e6 };
    T.centreOn(3, 3, 24, false); T.requestDraw(); await wait(40);
    ok(!T.G.cam && Math.abs(T.view.s - 24) < 0.01, 'a jump during a camera move lands where it was sent (scale ' + T.view.s.toFixed(1) + ')');
    T.fitView(); T.requestDraw(); await wait(20); }
  // tap a matching cell
  const G = T.G, v = T.view;
  const target = [...G.pic.cells].findIndex((k) => k === G.sel);
  const cx = v.ox + (target % G.pic.w + 0.5) * v.s, cy = v.oy + (((target / G.pic.w) | 0) + 0.5) * v.s;
  ptr(win, 'pointerdown', cx, cy); ptr(win, 'pointerup', cx, cy);
  ok(G.filled[target] === 1, 'tap fills matching cell (scale ' + v.s.toFixed(1) + ')');
  doc.getElementById('bucket').click(); // Fill off: a tap paints one square, a drag pans, press and hold then drag paints
  // wrong tap
  const wrong = [...G.pic.cells].findIndex((k, i) => k >= 0 && k !== G.sel && !G.filled[i]);
  const wx = v.ox + (wrong % G.pic.w + 0.5) * v.s, wy = v.oy + (((wrong / G.pic.w) | 0) + 0.5) * v.s;
  const before = G.order.length;
  ptr(win, 'pointerdown', wx, wy); ptr(win, 'pointerup', wx, wy);
  ok(!G.filled[wrong] && (G.order.length === before || G.order.length === before + 1), 'wrong tap does not fill that cell (snap may fill a neighbour)');
  // ---- tapping a moth makes it take a little flight and land back, a different move each time
  {
    const logo = doc.getElementById('logo'), c = doc.getElementById('comp'), img = c.querySelector('img'), M = T.mothTaps;
    const moves = (el) => [...el.classList].filter((x) => x.startsWith('mt-'));
    logo.click(); const first = moves(logo);
    logo.click(); logo.click(); logo.click(); // quick repeat taps: one waits for the landing, the rest are dropped
    ok(first.length === 1 && moves(logo)[0] === first[0] && M.logo.queued, 'a tap flies the logo moth (' + first + '); repeat taps wait for it to land');
    await wait(1250);
    const second = moves(logo);
    ok(second.length === 1 && second[0] !== first[0], 'after landing it flies once more, with another move (' + second + ')');
    await wait(1250);
    ok(!logo.classList.contains('mt') && !M.logo.on && !M.logo.queued, 'then it lands and stays put: never stuck mid-flight');
    T.settings.calm = true; logo.click(); ok(!logo.classList.contains('mt'), 'with Calm on, a tap leaves the moth still'); T.settings.calm = false;
    // the companion in the top bar answers taps while it sits in its place
    c.classList.add('on'); c.click();
    ok(img.classList.contains('mt'), 'a tap flies the companion moth');
    T.compFly(100, 300, 0);
    ok(!img.classList.contains('mt') && !M.comp.on, 'a Find takes it straight off its tap flight to fly to the square');
    c.click(); ok(!img.classList.contains('mt'), 'a tap while it flies for a Find is ignored');
    await wait(1400); c.classList.add('on'); c.click(); ok(img.classList.contains('mt'), 'once it is back in place, a tap flies it again');
    await wait(1250); ok(!img.classList.contains('mt'), 'and it lands');
    ok(c.getAttribute('aria-hidden') === 'true' && logo.getAttribute('alt') === '', 'both moths stay decorative for screen readers');
  }
  // ---- drag painting. Zoomed in (squares big enough to aim at), a drag that starts on an unpainted
  // square of the chosen colour paints straight away; anywhere else a drag moves the picture.
  const W = G.pic.w, at = (i) => ({ x: v.ox + (i % W + 0.5) * v.s, y: v.oy + (((i / W) | 0) + 0.5) * v.s });
  // an unpainted square of the chosen colour with another to its right, put in view at scale sc
  const runAt = (sc) => { const i = [...G.pic.cells].findIndex((k, j) => k === G.sel && !G.filled[j] && j % W < W - 1 && G.pic.cells[j + 1] === G.sel && !G.filled[j + 1]); if (i >= 0) { T.centreOn(i % W, (i / W) | 0, sc, false); } return i; };
  const drag = async (a, b, steps, pause) => { ptr(win, 'pointerdown', a.x, a.y); for (let k = 1; k <= steps; k++) { ptr(win, 'pointermove', a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps); if (pause && k === 1) await wait(pause); } ptr(win, 'pointerup', b.x, b.y); };
  const newSince = (n) => G.order.slice(n);
  let n0, ox0;
  {
    const i = runAt(24); const a = at(i), b = { x: a.x + v.s * 3, y: a.y };
    n0 = G.order.length; ox0 = v.ox; await wait(20);
    ptr(win, 'pointerdown', a.x, a.y); await wait(220);
    ok(!G.hold, 'no hold ring on a square of the chosen colour: painting needs no hold there');
    ptr(win, 'pointermove', a.x + 4, a.y); ptr(win, 'pointermove', a.x + 10, a.y);
    for (let k = 1; k <= 6; k++) ptr(win, 'pointermove', a.x + (b.x - a.x) * k / 6, a.y);
    ptr(win, 'pointerup', b.x, b.y);
    ok(G.order.length >= n0 + 2 && v.ox === ox0, 'a drag from a square of the chosen colour paints straight away and does not move the picture: +' + (G.order.length - n0));
    ok(newSince(n0).every((k) => G.pic.cells[k] === G.sel), 'drag painting paints only the chosen colour');
  }
  {
    // a quick swipe, lifted before the pinch wait is up, still paints
    const i = runAt(24); const a = at(i), b = { x: a.x + v.s * 2, y: a.y };
    n0 = G.order.length; ox0 = v.ox; await wait(20);
    await drag(a, b, 5, 0);
    ok(G.order.length >= n0 + 2 && v.ox === ox0, 'a quick swipe across the chosen colour paints: +' + (G.order.length - n0));
  }
  {
    // a drag across the whole row only paints squares of the chosen colour, and stays clear of other colours
    const i = runAt(24); const a = at(i);
    n0 = G.order.length; await wait(20);
    await drag(a, { x: a.x - v.s * 8, y: a.y }, 16, 180);
    ok(newSince(n0).every((k) => G.pic.cells[k] === G.sel), 'a long drag over other colours paints only the chosen colour (+' + (G.order.length - n0) + ')');
  }
  {
    // a drag from another colour, or from a square already painted, moves the picture and paints nothing
    const wi = [...G.pic.cells].findIndex((k, j) => k >= 0 && k !== G.sel && !G.filled[j]); T.centreOn(wi % W, (wi / W) | 0, 24, false); await wait(20);
    const a = at(wi); n0 = G.order.length; ox0 = v.ox;
    await drag(a, { x: a.x + 40, y: a.y }, 6, 0);
    ok(G.order.length === n0 && v.ox !== ox0, 'a drag from another colour moves the picture and paints nothing');
    const pi = G.order[0]; T.centreOn(pi % W, (pi / W) | 0, 24, false); await wait(20);
    const c = at(pi); n0 = G.order.length; ox0 = v.ox;
    await drag(c, { x: c.x + 40, y: c.y }, 6, 0);
    ok(G.order.length === n0 && v.ox !== ox0, 'a drag from a painted square moves the picture and paints nothing');
  }
  {
    // the first finger of a pinch, landing on the chosen colour and moving a little, leaves no paint
    const i = runAt(24); const a = at(i); n0 = G.order.length; const s1 = v.s; await wait(20);
    ptr(win, 'pointerdown', a.x, a.y, 1); ptr(win, 'pointermove', a.x + 12, a.y, 1); ptr(win, 'pointermove', a.x + 20, a.y, 1);
    await wait(40); ptr(win, 'pointerdown', a.x + 120, a.y + 60, 2);
    ptr(win, 'pointermove', a.x + 160, a.y + 80, 2); ptr(win, 'pointermove', a.x - 10, a.y, 1); await wait(200);
    ptr(win, 'pointerup', a.x + 160, a.y + 80, 2); ptr(win, 'pointerup', a.x - 10, a.y, 1);
    ok(G.order.length === n0 && v.s !== s1, 'a pinch that starts on the chosen colour zooms and leaves no paint');
    // two fingers moving together move the picture, wherever they start
    const b = at(runAt(24)); n0 = G.order.length; ox0 = v.ox; const oy0 = v.oy; await wait(20);
    ptr(win, 'pointerdown', b.x, b.y, 1); ptr(win, 'pointerdown', b.x + 60, b.y, 2);
    for (let k = 1; k <= 5; k++) { ptr(win, 'pointermove', b.x + k * 8, b.y + k * 8, 1); ptr(win, 'pointermove', b.x + 60 + k * 8, b.y + k * 8, 2); }
    ptr(win, 'pointerup', b.x + 100, b.y + 40, 2); ptr(win, 'pointerup', b.x + 40, b.y + 40, 1); await wait(20);
    ok(G.order.length === n0 && (v.ox !== ox0 || v.oy !== oy0), 'two fingers move the picture and paint nothing');
  }
  {
    // press and hold still starts painting from anywhere else, like another colour
    const i = runAt(24); const wi = i - W >= 0 && G.pic.cells[i - W] !== G.sel ? i - W : [...G.pic.cells].findIndex((k, j) => k >= 0 && k !== G.sel);
    const a = at(wi), b = at(i); n0 = G.order.length; await wait(20);
    ptr(win, 'pointerdown', a.x, a.y); await wait(460);
    ok(G.brush && !G.brush.up, 'holding on another colour starts drag painting');
    for (let k = 1; k <= 6; k++) ptr(win, 'pointermove', a.x + (b.x - a.x) * k / 6, a.y + (b.y - a.y) * k / 6);
    ptr(win, 'pointermove', b.x + v.s, b.y); ptr(win, 'pointerup', b.x + v.s, b.y);
    ok(G.order.length > n0, 'hold then drag onto the chosen colour paints it: +' + (G.order.length - n0));
  }
  {
    // one rule for aiming: wherever the numbers can be read (8px squares and up), a drag from your colour paints
    const i = runAt(9); const a = at(i), b = { x: a.x + v.s * 2, y: a.y };
    n0 = G.order.length; ox0 = v.ox; await wait(20);
    await drag(a, b, 6, 180);
    ok(T.numAlpha(v.s) === 1 && G.order.length >= n0 + 1 && v.ox === ox0, 'at 9px squares the numbers show in full and a drag from your colour paints: +' + (G.order.length - n0));
  }
  // numbers fade out gradually below 8px a square, and are gone by about 4.5px
  {
    const f = [9, 8, 7, 6, 5, 4.5, 4].map((sc) => T.numAlpha(sc));
    ok(f[0] === 1 && f[1] === 1 && f[2] > f[3] && f[3] > f[4] && f[4] > 0 && f[5] === 0 && f[6] === 0, 'numbers fade out gradually below 8px: ' + f.map((x) => x.toFixed(2)).join(' '));
    T.settings.big = true; const bigF = T.numAlpha(9); T.settings.big = false;
    ok(bigF < 1 && T.numAlpha(9) === 1, 'Big numbers need bigger squares before they show in full (' + bigF.toFixed(2) + ' at 9px)');
    ok(T.numPx(5, 8) >= 4.4, 'at 8px a square a number is drawn ' + T.numPx(5, 8) + 'px tall');
  }
  // ---- zoomed right out, below where numbers can be read, a finger can't aim at a square, so a drag moves the picture and a hold starts painting
  {
    const i = runAt(6); const a = at(i), cx2 = a.x, cy2 = a.y;
    n0 = G.order.length; ox0 = v.ox;
    ptr(win, 'pointerdown', cx2, cy2); for (let k = 1; k <= 6; k++) ptr(win, 'pointermove', cx2 + k * 6, cy2); ptr(win, 'pointerup', cx2 + 36, cy2);
    ok(G.order.length === n0 && v.ox !== ox0, 'zoomed out, a quick drag moves the picture and paints nothing (squares ' + v.s.toFixed(0) + 'px)');
  }
  {
    const i = runAt(6); const { y: cy2 } = at(i);
    n0 = G.order.length;
    ptr(win, 'pointerdown', at(i).x, cy2); await wait(460);
    ok(G.brush && !G.brush.up, 'zoomed out, holding starts drag painting');
    for (let x = 0; x < W; x++) ptr(win, 'pointermove', v.ox + (x + 0.5) * v.s, cy2);
    ok(Math.abs(G.brush.x - (v.ox + (W - 0.5) * v.s)) < 1, 'brush ring follows the finger while painting');
    ptr(win, 'pointerup', v.ox + (W - 0.5) * v.s, cy2);
    ok(G.order.length > n0 + 1, 'hold then drag paints more cells: +' + (G.order.length - n0));
    ok(G.brush && G.brush.up > 0 && G.sparks.length > 0, 'ring fades out and sparkles appear after a stroke');
  }
  // holding without moving paints just the square under the finger (it never fills a patch for free)
  const t2 = runAt(6);
  if (t2 >= 0) {
    const { x: hx, y: hy } = at(t2);
    n0 = G.order.length; ptr(win, 'pointerdown', hx, hy); await wait(520); ptr(win, 'pointerup', hx, hy);
    ok(G.order.length - n0 === 1, 'hold paints one square: +' + (G.order.length - n0));
  }
  // a busy phone can run the hold timer late: once the finger has been down long enough, a drag paints, not pans
  const t4 = runAt(6);
  if (t4 >= 0) {
    const { x: lx, y: ly } = at(t4), real = win.performance.now.bind(win.performance), ox1 = v.ox;
    n0 = G.order.length; ptr(win, 'pointerdown', lx, ly);
    win.performance.now = () => real() + 600; // the timer hasn't run yet, but 0.6s have passed
    for (let k = 1; k <= 4; k++) ptr(win, 'pointermove', lx + k * 6, ly);
    ptr(win, 'pointerup', lx + 24, ly); win.performance.now = real; await wait(450);
    ok(G.order.length > n0 && v.ox === ox1, 'a hold whose timer runs late still paints when the drag starts: +' + (G.order.length - n0));
  }
  // a tap that lasts longer than 0.1s (the hold ring shows) but lifts before the hold leaves no ring behind
  const t5 = runAt(6);
  if (t5 >= 0) {
    const { x: rx, y: ry } = at(t5);
    ptr(win, 'pointerdown', rx, ry); await wait(220);
    const showing = !!(G.hold && G.hold.show);
    ptr(win, 'pointerup', rx, ry); const gone = !G.hold; await wait(300);
    ok(showing && gone && !G.hold, 'the hold ring shows during a slow tap and goes when the finger lifts (showing ' + showing + ', after ' + !G.hold + ')');
  }
  T.fitView(); T.requestDraw(); await wait(20);
  // bucket fills a whole patch in one tap
  doc.getElementById('bucket').click();
  const t3 = runAt(24);
  if (t3 >= 0) {
    const { x: bx, y: by } = at(t3);
    n0 = G.order.length; ptr(win, 'pointerdown', bx, by); ptr(win, 'pointerup', bx, by);
    ok(G.order.length - n0 > 1, 'bucket fills patch: +' + (G.order.length - n0));
  }
  doc.getElementById('bucket').click();
  // pinch zoom
  const s0 = v.s;
  ptr(win, 'pointerdown', 100, 200, 1); ptr(win, 'pointerdown', 200, 200, 2); ptr(win, 'pointermove', 300, 200, 2); ptr(win, 'pointerup', 300, 200, 2); ptr(win, 'pointerup', 100, 200, 1);
  ok(v.s > s0 * 1.5, 'pinch zooms ' + s0.toFixed(1) + ' -> ' + v.s.toFixed(1));
  // find
  T.findNext(); await wait(400);
  ok(v.s >= 28, 'find zooms in to >= 28');
  // save
  await wait(600);
  const key = Object.keys(win.localStorage).find((k) => k.startsWith('tm:p:'));
  ok(key && JSON.parse(win.localStorage.getItem(key)).o.length > 0, 'progress saved to ' + key);
  const saved = {}; for (let i = 0; i < win.localStorage.length; i++) { const k = win.localStorage.key(i); saved[k] = win.localStorage.getItem(k); }
  const filledCount = G.order.length;
  // finish the picture via test hook
  for (let k = 0; k < G.pic.colors.length; k++) { G.sel = k; for (let i = 0; i < G.pic.cells.length; i++) if (G.pic.cells[i] === k) T.fillCell(i, false); }
  T.afterFill();
  ok(G.done && G.left === 0, 'picture completes');
  ok(doc.getElementById('play').classList.contains('finished'), 'the tools and empty colour bar fade out at once');
  ok([...doc.querySelectorAll('#sw .s')].every((b) => b.classList.contains('gone')), 'finished colours leave the palette');
  await wait(1500);
  ok(doc.getElementById('done').classList.contains('on') && /FINISHED/.test(doc.getElementById('done').textContent), 'the finished screen shows');
  ok(!!doc.getElementById('d-next'), 'next picture button present');
  ok(/Replaying/.test(doc.getElementById('d-replay').textContent), 'it replays the picture by itself');
  await wait(3300);
  ok(/Watch replay/.test(doc.getElementById('d-replay').textContent), 'and the replay finishes');
  doc.getElementById('d-x').click(); await wait(80);
  ok(doc.getElementById('home').classList.contains('on'), 'back to pictures');
  ok(doc.querySelector('.tile[data-id="lift-off"] .ok'), 'finished tick on the picture');
  doc.getElementById('tab-gal').click(); await wait(10);
  ok(doc.querySelector('.gt[data-view="lift-off"]'), 'it is in the gallery');
  doc.querySelector('.gt[data-view="lift-off"]').click(); await wait(10);
  ok(doc.getElementById('view').classList.contains('on') && /Lift-off/.test(doc.getElementById('view').textContent), 'the gallery opens it in the viewer');
  doc.getElementById('v-x').click(); doc.getElementById('tab-pics').click(); await wait(10);
  ok(errors.length === 0, 'no errors: ' + errors.join(' | '));
  win.close();
  // ---- reopen with saved progress (before completion)
  ({ win, doc, errors } = make(saved, 1024, 1366));
  await wait(60);
  ok(!doc.getElementById('veil').classList.contains('on'), 'returning player: no sheet');
  ok(doc.querySelector('.continue[data-id="lift-off"]'), 'continue card shows lift-off');
  doc.querySelector('.continue').click(); await wait(60);
  ok(win.__tm.G.order.length === filledCount, 'progress restored: ' + win.__tm.G.order.length + '/' + filledCount);
  // big picture opens at working zoom on phone?
  doc.getElementById('back').click(); await wait(60);
  ok(doc.getElementById('home').classList.contains('on'), 'back button returns home');
  win.location.hash = 'hot-rock'; await wait(80);
  ok(win.__tm.G.pic.id === 'hot-rock' && win.__tm.view.s >= 16, 'iPad opens big picture with cells >= 16px: ' + win.__tm.view.s.toFixed(1));
  // settings sheet + backup + restore
  doc.getElementById('gear2').click(); await wait(20);
  doc.getElementById('s-big').click(); ok(win.__tm.settings.big === true, 'big numbers toggles');
  doc.getElementById('s-backup').click(); const code = doc.getElementById('s-code').value;
  ok(code.length > 20, 'backup code made');
  doc.getElementById('sh-done').click();
  ok(errors.length === 0, 'no errors (iPad run): ' + errors.join(' | '));
  win.close();
  ({ win, doc, errors } = make(null, 390, 844)); await wait(40);
  doc.getElementById('pskip').click(); await wait(20);
  doc.getElementById('who').click(); doc.getElementById('s-restore').click();
  doc.getElementById('s-in').value = code; doc.getElementById('s-go').click(); await wait(60);
  ok(/Ava/.test(doc.getElementById('who').getAttribute('aria-label')), 'restore brings back player Ava');
  ok(doc.querySelector('.continue[data-id="lift-off"]'), 'restore brings back progress');
  win.location.hash = 'neon-nights'; await wait(80);
  { const v = win.__tm.view, P = win.__tm.G.pic; ok(v.ox >= 19 && v.ox + P.w * v.s <= win.__tm.VW() - 19, 'phone opens big picture whole, fitted to the width: ' + v.s.toFixed(1)); }
  ok(errors.length === 0, 'no errors (restore run): ' + errors.join(' | '));
  win.close();
  // ---- picture from a photo (synthetic pixels)
  ({ win, doc, errors } = make(saved, 390, 844)); await wait(40);
  const w = 30, h = 20, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const sky = y < 12; data.set(sky ? [90 + x, 160, 230, 255] : (x - 15) ** 2 + (y - 15) ** 2 < 16 ? [240, 60, 60, 255] : [60, 170 + y, 80, 255], i); }
  const mp = win.__tm.makeFromPixels(data, w, h, 8, 'Photo 1');
  ok(mp && mp.colors.length >= 3 && mp.colors.length <= 8, 'photo quantised to ' + (mp && mp.colors.length) + ' colours: ' + (mp && mp.names.join(', ')));
  win.__tm.saveUserPic(mp); win.__tm.go(mp.id); await wait(80);
  ok(win.__tm.G && win.__tm.G.pic.id === mp.id, 'photo picture opens');
  win.__tm.go(''); await wait(80);
  ok(doc.querySelector('.tile[data-id="' + mp.id + '"]'), 'photo picture in Your pictures, in its row');
  win.location.hash = mp.id; await wait(80);
  doc.getElementById('gear2').click(); const dp = doc.getElementById('s-delpic'); dp.click(); dp.click(); await wait(80);
  ok(!doc.querySelector('[data-id="' + mp.id + '"]') && doc.getElementById('home').classList.contains('on'), 'photo picture deleted');
  // a player keeps up to 24 photo pictures; a 25th is refused and the oldest is never dropped
  {
    const T = win.__tm, ids = [];
    let all = true;
    for (let i = 0; i < 24; i++) { const p = T.makeFromPixels(data, w, h, 6, 'Photo ' + (i + 1)); ids.push(p.id); all = T.saveUserPic(p) && all; }
    ok(all, '24 photo pictures save');
    const extra = T.makeFromPixels(data, w, h, 6, 'Photo 25');
    const list = () => JSON.parse(win.localStorage.getItem(Object.keys(win.localStorage).find((k) => k.startsWith('tm:u:'))) || '[]');
    ok(T.saveUserPic(extra) === false && list().length === 24 && list()[0].id === ids[0], 'a 25th photo picture is refused and the first one is still there');
    T.go(''); await wait(60); doc.getElementById('mk').click(); await wait(20);
    ok(doc.getElementById('veil').classList.contains('on') && /No room for a new photo/.test(doc.getElementById('sheet').textContent), 'the photo button says there is no room, rather than dropping a picture');
    doc.getElementById('pf-ok').click(); await wait(20);
    win.localStorage.removeItem(Object.keys(win.localStorage).find((k) => k.startsWith('tm:u:')));
  }
  // photo quality: a photo-like image (sky, a dark furry animal on noisy grass) keeps its colours closely
  {
    const synth = (w, h) => { const d = new Uint8ClampedArray(w * h * 4); let sd = 7; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const n = (r() - 0.5) * 50;
        let c = y < h * 0.35 ? [120 + y * 2, 170 + y, 235] : [70 + n, 120 + n * 1.4 + (y - h * 0.35) * 0.6, 50 + n * 0.5];
        if (((x - w * 0.5) / (w * 0.28)) ** 2 + ((y - h * 0.6) / (h * 0.22)) ** 2 < 1) c = [40 + n * 0.6, 34 + n * 0.5, 30 + n * 0.4];
        d.set([...c.map((v) => Math.max(0, Math.min(255, Math.round(v)))), 255], (y * w + x) * 4); }
      return d; };
    const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const okl = (r, g, b) => { r = lin(r); g = lin(g); b = lin(b); const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), q = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * q, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * q, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * q]; };
    const err = (p, d) => { const C = p.colors.map((c) => okl(...[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)))); let t = 0; for (let i = 0; i < p.cells.length; i++) { const a = okl(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]), c = C[p.cells[i]]; t += Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]); } return (t / p.cells.length) * 100; };
    const d = synth(96, 64), a = win.__tm.makeFromPixels(d, 96, 64, 20, 'Q'), b = win.__tm.makeFromPixels(d, 96, 64, 20, 'Q');
    const e = err(a, d);
    ok(e < 1.5, 'a photo-like picture keeps its colours closely (mean colour error ' + e.toFixed(2) + ', was about 4 before the OKLab colour picking)');
    ok(a.colors.join() === b.colors.join() && a.cells.join() === b.cells.join(), 'the same photo always makes the same picture');
    // the biggest picture: 128 x 128 squares, 30 colours; it saves, opens, fills, finds and saves progress
    const big = win.__tm.makeFromPixels(synth(128, 128), 128, 128, 30, 'Big');
    ok(big.w * big.h === 16384 && big.colors.length <= 30 && big.colors.length >= 20, 'a 128 x 128 photo picture with ' + big.colors.length + ' colours');
    // a dark dog on noisy grass: its fur used to split into six near-identical blacks, a speckle of numbers
    // that all paint the same colour (Doug's kid's photo)
    {
      const W = 128, dog = new Uint8ClampedArray(W * W * 4); let sd2 = 11; const r2 = () => ((sd2 = (sd2 * 16807) % 2147483647) / 2147483647);
      const inFur = (x, y) => ((x - W * 0.5) / (W * 0.3)) ** 2 + ((y - W * 0.6) / (W * 0.25)) ** 2 < 1;
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const n = (r2() - 0.5) * 60, f = (r2() - 0.5) * 10;
        const c = inFur(x, y) ? [34 + f, 30 + f, 28 + f] : [80 + n * 0.8, 130 + n, 55 + n * 0.5];
        dog.set([...c.map((v) => Math.max(0, Math.min(255, Math.round(v)))), 255], (y * W + x) * 4); }
      const pd = win.__tm.makeFromPixels(dog, W, W, 30, 'Dog'), Ck = pd.colors.map((c) => okl(...[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))));
      let near = 9; for (let a2 = 0; a2 < Ck.length; a2++) for (let b2 = a2 + 1; b2 < Ck.length; b2++) near = Math.min(near, Math.hypot(Ck[a2][0] - Ck[b2][0], Ck[a2][1] - Ck[b2][1], Ck[a2][2] - Ck[b2][2]));
      ok(near > 0.015, 'no two colours of a photo picture look the same (closest pair ' + near.toFixed(3) + ' apart)');
      const fur = new Set(); for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (inFur(x, y)) fur.add(pd.cells[y * W + x]);
      ok(fur.size === 1, 'the dark fur is one colour, not a speckle of near-identical blacks (' + fur.size + ')');
      let lone = 0, furN = 0; for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) if (inFur(x, y)) { furN++; const v = pd.cells[y * W + x]; if (![1, -1, W, -W].some((o) => pd.cells[y * W + x + o] === v)) lone++; }
      ok(lone / furN < 0.03, 'and it is not a speckle: ' + ((lone / furN) * 100).toFixed(1) + '% of the fur is lone squares');
    }
    ok(win.__tm.saveUserPic(big), 'it saves');
    win.__tm.go(big.id); await wait(80);
    const G2 = win.__tm.G; ok(G2 && G2.pic.id === big.id, 'it opens');
    const i0 = [...G2.pic.cells].findIndex((k) => k === G2.sel); const t0 = Date.now(); win.__tm.fillCell(i0); win.__tm.afterFill(); win.__tm.findNext();
    ok(G2.order.length >= 1 && Date.now() - t0 < 2000, 'painting and Find work on it');
    win.__tm.go(''); await wait(80);
    const pk = Object.keys(win.localStorage).find((k2) => k2.endsWith(':' + big.id));
    ok(pk && JSON.parse(win.localStorage.getItem(pk)).o.length > 0, 'and its progress is saved');
  }
  ok(errors.length === 0, 'no errors (photo run): ' + errors.join(' | '));
  win.close();
  // ---- masterpieces on a phone
  ({ win, doc, errors } = make(saved, 390, 844)); await wait(40);
  ok(doc.querySelectorAll('.card[data-id], .tile[data-id]').length >= 20, 'pictures listed');
  for (const id of ['dragon-hatchling', 'capybara-pixel', 'lighthouse-bay', 'mountain-lake', 'coral-reef', 'balloon-festival', 'snowy-cottage', 'autumn-fox']) {
    win.location.hash = id; await wait(80);
    const T2 = win.__tm, G2 = T2.G, v2 = T2.view, P = G2.pic;
    const nsw = doc.querySelectorAll('#sw [data-k], #sw button').length;
    ok(G2.pic.id === id && v2.ox >= 19 && v2.ox + P.w * v2.s <= T2.VW() - 19 && v2.oy >= 19, id + ': opens whole at ' + v2.s.toFixed(1) + ', ' + P.w + 'x' + P.h + ', ' + P.colors.length + ' colours, ' + nsw + ' swatches');
    if (doc.getElementById('bucket').getAttribute('aria-pressed') !== 'true') doc.getElementById('bucket').click();
    // find a square of the colour on screen, then Fill it
    T2.findNext(); await wait(400);
    const tc = [...P.cells].findIndex((k, i) => k === G2.sel && !G2.filled[i] && v2.ox + (i % P.w + 0.5) * v2.s > 0 && v2.ox + (i % P.w + 0.5) * v2.s < 390 && v2.oy + (((i / P.w) | 0) + 0.5) * v2.s > 0 && v2.oy + (((i / P.w) | 0) + 0.5) * v2.s < 600);
    let m0 = G2.order.length;
    if (tc >= 0) { const bx = v2.ox + (tc % P.w + 0.5) * v2.s, by = v2.oy + (((tc / P.w) | 0) + 0.5) * v2.s; ptr(win, 'pointerdown', bx, by); ptr(win, 'pointerup', bx, by); }
    ok(G2.order.length - m0 > 1, id + ': Fill paints a patch +' + (G2.order.length - m0));
    // fill everything, time it, check completion
    const t0 = Date.now();
    for (let i = 0; i < P.cells.length; i++) if (P.cells[i] >= 0 && !G2.filled[i]) { G2.sel = P.cells[i]; T2.fillCell(i); }
    T2.afterFill(); await wait(1200);
    ok(G2.done || doc.getElementById('done').classList.contains('on'), id + ': completes (' + (Date.now() - t0) + 'ms incl. wait)');
    const sv = Object.keys(win.localStorage).filter((k) => k.endsWith(':' + id)).map((k) => win.localStorage.getItem(k).length)[0];
    ok(sv > 0 && sv < 5 * P.w * P.h, id + ': save size ' + sv + ' chars');
    win.__tm.go(''); await wait(60);
  }
  ok(errors.length === 0, 'no errors (masterpieces): ' + errors.join(' | '));
  win.close();
  // ---- storage blocked
  ({ win, doc, errors } = make()); 
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
