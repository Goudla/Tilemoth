// Renders the play canvas with a real 2D canvas (napi) inside jsdom, to PNG files.
const { JSDOM } = require('/tmp/jsd/node_modules/jsdom');
const { createCanvas } = require('/tmp/jsd/node_modules/@napi-rs/canvas');
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/../out/index.html', 'utf8');
const [W, H, pic, mode] = [+process.argv[2] || 390, +process.argv[3] || 844, process.argv[4] || 'hot-rock', process.argv[5] || ''];
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://x.test/#' + pic, beforeParse(win) {
  win.matchMedia = () => ({ matches: false });
  win.innerWidth = W; win.innerHeight = H; win.devicePixelRatio = 2;
  win.localStorage.setItem('tm:players', JSON.stringify([{ id: 'a', name: 'Ava', av: 'fox' }])); win.localStorage.setItem('tm:cur', 'a');
  const nap = (el) => { if (!el.__n || el.__n.width !== el.width || el.__n.height !== el.height) { el.__n = createCanvas(Math.max(1, el.width), Math.max(1, el.height)); el.__c = null; } return el.__n; };
  win.HTMLCanvasElement.prototype.getContext = function () {
    const n = nap(this); if (this.__c && this.__cn === n) return this.__c;
    const c = n.getContext('2d'); const el = this;
    const p = new Proxy(c, { get(t, k) { if (k === 'canvas') return el; if (k === 'drawImage') return (img, ...a) => t.drawImage(img.__n ? nap(img) : img, ...a);
      const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; }, set(t, k, v) { t[k] = v; return true; } });
    this.__c = p; this.__cn = n; return p;
  };
  win.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,' + nap(this).toBuffer('image/png').toString('base64'); };
  win.Element.prototype.getBoundingClientRect = function () {
    const dock = W >= 900 && W > H ? 0 : 170, rail = W >= 900 && W > H ? 184 : 0;
    if (this.id === 'stage' || this.id === 'cv') return { left: 0, top: 60, width: W - rail, height: H - 60 - dock };
    return { left: 0, top: 0, width: 100, height: 40 };
  };
  win.Element.prototype.scrollIntoView = function () {};
}});
const win = dom.window;
setTimeout(async () => {
  const T = win.__tm, G = T.G;
  if (mode === 'some') { for (let i = 0; i < G.pic.cells.length; i++) if (G.pic.cells[i] === G.sel && i % 3) T.fillCell(i, false); T.afterFill(); }
  if (mode === 'zoom') { T.findNext(); }
  if (mode === 'brush') {
    T.findNext(); await new Promise((r) => setTimeout(r, 900));
    const v = T.view, P = G.pic, cv0 = win.document.getElementById('cv');
    const ptr = (type, x, y) => { const e = new win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y + 60 }); Object.defineProperty(e, 'pointerId', { value: 1 }); cv0.dispatchEvent(e); };
    const on = (i) => [v.ox + (i % P.w + 0.5) * v.s, v.oy + (((i / P.w) | 0) + 0.5) * v.s];
    const cand = [...P.cells].map((k, i) => i).filter((i) => P.cells[i] === G.sel && !G.filled[i] && on(i)[0] > 40 && on(i)[0] < W - 120 && on(i)[1] > 40 && on(i)[1] < H - 320);
    const a = cand[0], [ax, ay] = on(a);
    ptr('pointerdown', ax, ay); for (let k = 1; k <= 6; k++) ptr('pointermove', ax + k * v.s, ay);
    await new Promise((r) => setTimeout(r, 300));
    fs.writeFileSync(`/tmp/shot-${pic}-${W}x${H}-brush-down.png`, win.document.getElementById('cv').__n.toBuffer('image/png'));
    ptr('pointerup', ax + 6 * v.s, ay); await new Promise((r) => setTimeout(r, 260));
    fs.writeFileSync(`/tmp/shot-${pic}-${W}x${H}-brush-up.png`, win.document.getElementById('cv').__n.toBuffer('image/png'));
    console.log('brush', G.order.length, G.sparks.length, win.document.getElementById('sw').innerHTML.length); process.exit(0);
  }
  if (mode === 'thumbs') { const out = createCanvas(4 * 200, 4 * 200); const x = out.getContext('2d'); x.fillStyle = '#fbf7f0'; x.fillRect(0, 0, 800, 800);
    win.document.querySelectorAll('.card .th canvas').forEach((c, i) => { x.imageSmoothingEnabled = false; const s = Math.floor(180 / Math.max(c.width, c.height)); x.drawImage(c.__n, (i % 4) * 200 + 10, Math.floor(i / 4) * 200 + 10, c.width * s, c.height * s); });
    fs.writeFileSync(`/tmp/shot-thumbs.png`, out.toBuffer('image/png')); console.log('thumbs'); process.exit(0); }
  await new Promise((r) => setTimeout(r, 500));
  const cv = win.document.getElementById('cv');
  fs.writeFileSync(`/tmp/shot-${pic}-${W}x${H}-${mode || 'open'}.png`, cv.__n.toBuffer('image/png'));
  console.log('ok', T.view.s.toFixed(1), win.document.getElementById('pill').textContent);
  process.exit(0);
}, 200);
