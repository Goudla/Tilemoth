// shared jsdom harness for the flow tests
// jsdom from the repo's own install (npm ci), or a shared copy where there is none
let jsdom; try { jsdom = require('jsdom'); } catch (e) { jsdom = require('/tmp/jsd/node_modules/jsdom'); }
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/../out/index.html', 'utf8');
function make(storage, W = 390, H = 844, page = html, setup = null) {
  const errors = [];
  const dom = new JSDOM(page, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://x.test/', beforeParse(win) {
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
    if (setup) setup(win);
    win.addEventListener('error', (e) => errors.push(e.message));
  }});
  dom.window.console.error = (...a) => errors.push(a.join(' '));
  return { dom, win: dom.window, doc: dom.window.document, errors };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ptr = (win, type, x, y, id = 1) => { const e = new win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y + 60 }); Object.defineProperty(e, 'pointerId', { value: id }); win.document.getElementById('cv').dispatchEvent(e); };
module.exports = { make, wait, ptr };
