// Turns reference images (flat vector art, e.g. from ChatGPT) into built-in Tilemoth pictures.
// Pictures are listed in tools/images.json; source files live in images/.
// Output: src/images.js (TM_IMAGES), same shape as TM_SCENES plus a tier.
// Run: node tools/convert.js [--sheet] [--only id] [--list other.json]
// Two modes: smooth illustrations (default) and "mode": "pixel" for pixel art, where the real
// pixel grid is found and each pixel becomes one tile ("grid": 64 forces the size).
//
// Steps for each picture:
// 1. Pixels darker than the outline threshold become one "Outline" colour.
// 2. The rest are grouped into k colours (k-means in Lab), and near-duplicate colours are merged.
// 3. Each tile takes the colour most of its pixels have (crisp edges, no blended in-between colours).
//    A tile becomes Outline when enough of it is dark line.
// 4. Small patches (fur strokes, specks) are merged into the neighbour they share most edge with,
//    and colours left with only a handful of tiles are folded into their nearest colour.
// 5. Colours are named (auto names, overridable in images.json) and numbered by size.
// @napi-rs/canvas from the repo's own install (npm ci), or a shared copy where there is none
let canvasLib; try { canvasLib = require('@napi-rs/canvas'); } catch (e) { canvasLib = require('/tmp/jsd/node_modules/@napi-rs/canvas'); }
const { createCanvas, loadImage } = canvasLib;
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');

// ---------- colour maths
const s2l = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const LIN = new Float64Array(256).map((_, i) => s2l(i));
function lab(r, g, b) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function lab2rgb([L, A, Bb]) {
  let y = (L + 16) / 116, x = A / 500 + y, z = y - Bb / 200;
  const fi = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  x = fi(x) * 0.95047; y = fi(y); z = fi(z) * 1.08883;
  const lin = [x * 3.2406 + y * -1.5372 + z * -0.4986, x * -0.9689 + y * 1.8758 + z * 0.0415, x * 0.0557 + y * -0.204 + z * 1.057];
  return lin.map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))));
}
const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

function autoName(rgbc) {
  const [r, g, b] = rgbc.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let hue = 0;
  if (d) hue = (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  if (sat < 0.12 || d < 0.05) return l > 0.88 ? 'White' : l > 0.62 ? 'Light grey' : l > 0.32 ? 'Grey' : l > 0.13 ? 'Dark grey' : 'Black';
  let n = hue < 14 || hue >= 345 ? 'Red' : hue < 40 ? 'Orange' : hue < 66 ? 'Yellow' : hue < 165 ? 'Green' : hue < 195 ? 'Teal' : hue < 252 ? 'Blue' : hue < 290 ? 'Purple' : 'Pink';
  if ((n === 'Orange' || n === 'Red' || n === 'Yellow') && l < 0.42 && sat < 0.8) n = 'Brown';
  if (n === 'Orange' && l > 0.72) n = 'Peach';
  return l > 0.68 ? 'Light ' + n.toLowerCase() : l < 0.3 ? 'Dark ' + n.toLowerCase() : n;
}

// ---------- k-means (Lab), k-means++ style farthest-point seeding so small distinct colours survive
function kmeans(pts, k, iters = 18) {
  const n = pts.length / 3, P = (i) => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
  const C = [P(0)]; const md = new Float64Array(n).fill(Infinity);
  // start from the mean
  C[0] = [0, 1, 2].map((ch) => { let s = 0; for (let i = 0; i < n; i++) s += pts[i * 3 + ch]; return s / n; });
  while (C.length < k) {
    let best = 0, bd = -1; const c = C[C.length - 1];
    for (let i = 0; i < n; i++) { const v = d2(P(i), c); if (v < md[i]) md[i] = v; if (md[i] > bd) { bd = md[i]; best = i; } }
    if (bd < 25) break;
    C.push(P(best));
  }
  const lab_ = new Int16Array(n);
  for (let it = 0; it < iters; it++) {
    const sum = C.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let b = 0, bd = Infinity; const p = P(i);
      for (let j = 0; j < C.length; j++) { const v = d2(p, C[j]); if (v < bd) { bd = v; b = j; } }
      lab_[i] = b; const s = sum[b]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    sum.forEach((s, j) => { if (s[3]) C[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const size = C.map(() => 0); for (let i = 0; i < n; i++) size[lab_[i]]++;
  return { C, size };
}

async function convert(def) {
  const img = await loadImage(def.buffer || path.resolve(ROOT, 'images', def.src));
  const cv = createCanvas(img.width, img.height), x = cv.getContext('2d');
  x.drawImage(img, 0, 0);
  // optional crop [x0, y0, x1, y1] as fractions, to give the subject more tiles in smaller versions
  const [cx0, cy0, cx1, cy1] = def.crop || [0, 0, 1, 1];
  const ox = Math.round(cx0 * img.width), oy = Math.round(cy0 * img.height);
  const W = Math.round((cx1 - cx0) * img.width), H = Math.round((cy1 - cy0) * img.height);
  const px = x.getImageData(ox, oy, W, H).data;
  // def.w sets the width; def.side instead sets the longer side, whichever way round the image is
  const w = def.side ? (W >= H ? def.side : Math.round((def.side * W) / H)) : def.w;
  const h = def.side ? (W >= H ? Math.round((def.side * H) / W) : def.side) : Math.round((def.w * H) / W);
  const darkL = def.outlineL ?? 24;            // L* below this is outline ink
  const outFrac = def.outlineFrac ?? 0.3;      // share of a tile that must be ink to become Outline
  const minPatch = def.minPatch ?? 3;          // patches smaller than this (in tiles) get merged
  const minColour = def.minColour ?? Math.max(8, Math.round((w * h) / 600)); // colours with fewer tiles get folded
  const mergeDE = def.mergeDE ?? 9;            // colours closer than this (Lab distance) count as lookalikes

  // 1. per-pixel Lab, outline mask
  const N = W * H, L = new Float32Array(N * 3), ink = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const c = lab(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    // chroma > 1 brightens faded colours (old prints on yellowed paper)
    L[i * 3] = c[0]; L[i * 3 + 1] = c[1] * (def.chroma || 1); L[i * 3 + 2] = c[2] * (def.chroma || 1);
    if (c[0] < darkL) ink[i] = 1;
  }
  // 2. palette from a sample of non-ink pixels
  const step = Math.max(1, Math.floor(Math.sqrt(N / 60000)));
  const samp = [];
  for (let yy = 0; yy < H; yy += step) for (let xx = 0; xx < W; xx += step) { const i = yy * W + xx; if (!ink[i]) samp.push(L[i * 3], L[i * 3 + 1], L[i * 3 + 2]); }
  let { C } = kmeans(Float32Array.from(samp), def.k + 4);
  // 3. label each pixel, then each tile by majority
  const cellOf = (xx, yy) => Math.min(h - 1, Math.floor((yy * h) / H)) * w + Math.min(w - 1, Math.floor((xx * w) / W));
  const OUT = -1;
  function tiles(C) {
    const hist = new Map(); const inkCnt = new Float32Array(w * h), tot = new Float32Array(w * h);
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      const i = yy * W + xx, t = cellOf(xx, yy); tot[t]++;
      if (ink[i]) { inkCnt[t]++; continue; }
      const p = [L[i * 3], L[i * 3 + 1], L[i * 3 + 2]];
      let b = 0, bd = Infinity; for (let j = 0; j < C.length; j++) { const v = d2(p, C[j]); if (v < bd) { bd = v; b = j; } }
      const key = t * 64 + b; hist.set(key, (hist.get(key) || 0) + 1);
    }
    const best = new Int32Array(w * h).fill(-2), bc = new Float32Array(w * h);
    for (const [key, cnt] of hist) { const t = Math.floor(key / 64), b = key % 64; if (cnt > bc[t]) { bc[t] = cnt; best[t] = b; } }
    const cells = new Int32Array(w * h);
    for (let t = 0; t < w * h; t++) cells[t] = inkCnt[t] / tot[t] >= outFrac || best[t] < 0 ? OUT : best[t];
    return cells;
  }
  // merge lookalike centres first (antialias blends and near-duplicates)
  function mergeClose(C, lim) {
    let changed = true; const grp = C.map((c) => ({ c, n: 1 }));
    while (changed) {
      changed = false;
      for (let a = 0; a < grp.length && !changed; a++) for (let b = a + 1; b < grp.length; b++) {
        if (d2(grp[a].c, grp[b].c) < lim * lim) { const A = grp[a], B = grp[b], n = A.n + B.n; A.c = A.c.map((v, i) => (v * A.n + B.c[i] * B.n) / n); A.n = n; grp.splice(b, 1); changed = true; break; }
      }
    }
    return grp.map((g) => g.c);
  }
  C = mergeClose(C, mergeDE);
  // colours that must survive (small but important: a fruit, an eye, the sun)
  const hexLab = (hx) => lab(...[1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16)));
  const keep = new Set();
  for (const hx of def.keep || []) {
    const k = hexLab(hx); let j = C.findIndex((c) => d2(c, k) < 36);
    if (j < 0) { C.push(k); j = C.length - 1; }
    keep.add(j);
  }
  let cells = tiles(C);

  const nb4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  // 4a. merge small patches into the neighbour sharing the most edge
  function cleanPatches() {
    let any = true, rounds = 0;
    while (any && rounds++ < 12) {
      any = false;
      const seen = new Uint8Array(w * h);
      for (let s = 0; s < w * h; s++) {
        if (seen[s]) continue;
        const v = cells[s], comp = [s]; seen[s] = 1;
        for (let q = 0; q < comp.length; q++) {
          const t = comp[q], tx = t % w, ty = (t - tx) / w;
          for (const [dx, dy] of nb4) { const nx = tx + dx, ny = ty + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const u = ny * w + nx; if (!seen[u] && cells[u] === v) { seen[u] = 1; comp.push(u); } }
        }
        const lim = v === OUT ? (def.minOutline ?? 2) : minPatch;
        if (comp.length >= lim) continue;
        const edge = new Map();
        for (const t of comp) { const tx = t % w, ty = (t - tx) / w; for (const [dx, dy] of nb4) { const nx = tx + dx, ny = ty + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const u = cells[ny * w + nx]; if (u !== v) edge.set(u, (edge.get(u) || 0) + (u === OUT ? 0.5 : 1)); } }
        if (!edge.size) continue;
        const to = [...edge].sort((a, b) => b[1] - a[1])[0][0];
        for (const t of comp) cells[t] = to; any = true;
      }
    }
  }
  cleanPatches();
  // 4b. fold colours with too few tiles into their nearest colour, then re-tidy
  for (let r = 0; r < 6; r++) {
    const cnt = new Map(); cells.forEach((v) => cnt.set(v, (cnt.get(v) || 0) + 1));
    const live = [...cnt.keys()].filter((v) => v !== OUT);
    // too many colours for the target: fold the smallest
    const small = live.filter((v) => cnt.get(v) < minColour && !keep.has(v)).sort((a, b) => cnt.get(a) - cnt.get(b));
    let victim = small[0];
    // two colours that look alike: fold the smaller (a kept colour always wins)
    if (victim === undefined) {
      const minDE = def.minDE ?? 10; let bp = null;
      for (const a of live) for (const b of live) if (a < b && d2(C[a], C[b]) < minDE * minDE) {
        const sm = keep.has(a) ? b : keep.has(b) ? a : cnt.get(a) < cnt.get(b) ? a : b;
        if (!keep.has(sm) && (!bp || cnt.get(sm) < cnt.get(bp))) bp = sm;
      }
      if (bp !== null) victim = bp;
    }
    if (victim === undefined && live.length > def.k) victim = live.filter((v) => !keep.has(v)).sort((a, b) => cnt.get(a) - cnt.get(b))[0];
    if (victim === undefined) break;
    let to = -1, bd = Infinity; for (const u of live) if (u !== victim) { const v = d2(C[victim], C[u]); if (v < bd) { bd = v; to = u; } }
    cells.forEach((v, i) => { if (v === victim) cells[i] = to; });
    r = -1; // keep going until stable
    cleanPatches();
  }
  // 5. palette, names, numbering by size
  const cnt = new Map(); cells.forEach((v) => cnt.set(v, (cnt.get(v) || 0) + 1));
  const order = [...cnt.keys()].sort((a, b) => cnt.get(b) - cnt.get(a));
  // outline colour: average of ink pixels
  let ir = 0, ig = 0, ib = 0, ic = 0;
  for (let i = 0; i < N; i += 7) if (ink[i]) { ir += px[i * 4]; ig += px[i * 4 + 1]; ib += px[i * 4 + 2]; ic++; }
  const outRGB = ic ? [ir / ic, ig / ic, ib / ic].map(Math.round) : [40, 30, 30];
  const seen = {};
  const pal = order.map((v) => {
    const c = v === OUT ? outRGB : lab2rgb(C[v]), hx = hex(c);
    let n = v === OUT ? 'Outline' : autoName(c);
    if (v !== OUT && def.names) { let bd = 15 * 15; for (const [nh, nm] of Object.entries(def.names)) { const e = d2(C[v], hexLab(nh)); if (e < bd) { bd = e; n = nm; } } }
    seen[n] = (seen[n] || 0) + 1; if (seen[n] > 1) n += ' ' + seen[n];
    return [hx, n];
  });
  const remap = new Map(order.map((v, k) => [v, k]));
  if (pal.length > 36) throw new Error(def.id + ': more than 36 colours');
  const d = Array.from(cells, (v) => remap.get(v).toString(36)).join('');
  return { id: def.id, name: def.name, tier: def.tier, w, h, pal, d, counts: order.map((v) => cnt.get(v)) };
}


// ---------- pixel art mode
// Image generators draw "pixel art" with uneven, upscaled and slightly blurred pixels.
// Find the real grid from where colour changes line up, read each cell from its centre,
// then snap near-duplicate colours together. One cell becomes one tile.
function edgeProfile(Lp, W, H, horiz) {
  // strength of colour change between column x and x+1 (or row y and y+1), summed along the image
  const n = horiz ? W - 1 : H - 1, prof = new Float64Array(n);
  const step = 2;
  for (let a = 0; a < n; a++) {
    let s = 0;
    for (let b = 0; b < (horiz ? H : W); b += step) {
      const i = horiz ? b * W + a : a * W + b, j = horiz ? i + 1 : i + W;
      const e = Math.sqrt((Lp[i * 3] - Lp[j * 3]) ** 2 + (Lp[i * 3 + 1] - Lp[j * 3 + 1]) ** 2 + (Lp[i * 3 + 2] - Lp[j * 3 + 2]) ** 2);
      s += Math.min(e, 40); // cap so one huge edge can't dominate
    }
    prof[a] = s;
  }
  return prof;
}
// snap each expected boundary to the strongest nearby edge (handles uneven pixel sizes)
function refineBounds(prof, len, N) {
  const p = len / N, b = [0];
  for (let k = 1; k < N; k++) {
    const e = k * p, r = Math.max(1, Math.floor(p / 3));
    let bi = Math.round(e), bv = -1;
    for (let x = Math.round(e - r); x <= Math.round(e + r); x++) { const v = prof[x - 1] ?? 0; if (v > bv * 1.15) { bv = v; bi = x; } }
    b.push(Math.max(b[b.length - 1] + 1, bi));
  }
  b.push(len);
  return b;
}

// Robust grid: find edge peaks, estimate pixel size from gaps between them, then walk
// outwards from the middle, snapping to peaks and letting the pixel size drift slowly.
function walkBounds(prof, len) {
  // remove the noise floor, then keep clear local maxima (non-max suppression over +-2 px, so a blurred edge counts once)
  const sorted = Array.from(prof).sort((a, b) => a - b), med = sorted[Math.floor(sorted.length * 0.5)], hiV = sorted[Math.floor(sorted.length * 0.97)];
  const thr = med + (hiV - med) * 0.12, peaks = [];
  for (let i = 0; i < prof.length; i++) {
    if (prof[i] <= thr) continue;
    let isMax = true; for (let k = -2; k <= 2 && isMax; k++) { const j = i + k; if (k && j >= 0 && j < prof.length && (prof[j] > prof[i] || (prof[j] === prof[i] && k < 0))) isMax = false; }
    if (isMax) peaks.push(i + 1); // boundary sits after pixel i
  }
  if (peaks.length < 6) return null;
  // pixel size from the middle third of the image (drift is small there): a comb of boundaries
  // should land on edges and the cell middles should not. p/2 and 2p both score near zero.
  const lo = Math.floor(len / 4), hi = Math.floor((3 * len) / 4);
  const at = (x) => { const i = Math.round(x) - 1; return i >= 0 && i < prof.length ? prof[i] : 0; };
  const pk = (x) => Math.max(at(x - 1), at(x), at(x + 1));
  let best = -Infinity, bestP = 0;
  for (let p = Math.max(3, len / 200); p <= (hi - lo) / 8; p += 0.05) {
    for (let ph = 0; ph < p; ph += 0.5) {
      let bs = 0, ms = 0, n = 0;
      for (let x = lo + ph; x < hi; x += p) { bs += pk(x); ms += at(x + p / 2); n++; }
      const sc = (bs - ms) / Math.sqrt(n); // mean contrast x sqrt(samples): luck with few samples can't win
      if (sc > best) { best = sc; bestP = p; }
    }
  }
  if (!bestP) return null;
  if (process.env.PXDEBUG) console.error('peaks', peaks.length, 'pixel size', bestP.toFixed(2), 'score', best.toFixed(0));
  // nearest strong edge to where the next boundary should be: strength, discounted by distance
  const snap = (e, p) => { const r = 0.4 * p; let bi = -1, bv = 0; for (const q of peaks) { const dd = Math.abs(q - e); if (dd <= r) { const v = (prof[q - 1] - med) * (1 - (dd / r) ** 2); if (v > bv) { bv = v; bi = q; } } } return bi; };
  // start at the strongest peak near the middle
  let start = -1, sv = 0; for (const q of peaks) if (Math.abs(q - len / 2) < len / 4 && prof[q - 1] > sv) { sv = prof[q - 1]; start = q; }
  if (start < 0) start = peaks[Math.floor(peaks.length / 2)];
  const out = [start];
  for (const dir of [1, -1]) {
    let cur = start, p = bestP;
    for (;;) {
      const e = cur + dir * p;
      if (dir > 0 ? e > len - 0.5 * p : e < 0.5 * p) break;
      const s = snap(e, p), nxt = s > 0 ? s : Math.round(e);
      if (s > 0) p = p * 0.85 + Math.abs(nxt - cur) * 0.15; // follow slow drift
      p = Math.min(bestP * 1.1, Math.max(bestP * 0.9, p));
      cur = nxt; dir > 0 ? out.push(cur) : out.unshift(cur);
    }
  }
  return [0, ...out, len];
}

function pixelArt(def, px, W, H) {
  const N0 = W * H, Lp = new Float32Array(N0 * 3);
  for (let i = 0; i < N0; i++) { const c = lab(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]); Lp[i * 3] = c[0]; Lp[i * 3 + 1] = c[1]; Lp[i * 3 + 2] = c[2]; }
  const px_ = edgeProfile(Lp, W, H, true), py_ = edgeProfile(Lp, W, H, false);
  let bx, by;
  if (def.grid) {
    const nx = def.grid, ny = def.gridH || Math.round((def.grid * H) / W);
    bx = refineBounds(px_, W, nx); by = refineBounds(py_, H, ny);
  } else {
    bx = walkBounds(px_, W); by = walkBounds(py_, H);
    if (!bx || !by) throw new Error(def.id + ': could not find a pixel grid; set "grid" in images.json');
  }
  const nx = bx.length - 1, ny = by.length - 1;
  if (process.env.PXDEBUG) { const g = (b) => b.slice(1).map((v, i) => v - b[i]); console.error('col widths', g(bx).join(' ')); console.error('row heights', g(by).join(' ')); }
  // read each cell from its middle half: the most common colour there, as Lab
  const cellsLab = [];
  for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
    const x0 = bx[tx], x1 = bx[tx + 1], y0 = by[ty], y1 = by[ty + 1];
    const mx0 = x0 + Math.floor((x1 - x0) / 4), mx1 = Math.max(mx0 + 1, x1 - Math.floor((x1 - x0) / 4));
    const my0 = y0 + Math.floor((y1 - y0) / 4), my1 = Math.max(my0 + 1, y1 - Math.floor((y1 - y0) / 4));
    const pts = [];
    for (let y = my0; y < my1; y++) for (let x = mx0; x < mx1; x++) { const i = y * W + x; pts.push([Lp[i * 3], Lp[i * 3 + 1], Lp[i * 3 + 2]]); }
    // medoid-ish: the point with most neighbours within dE 6, then average those neighbours
    let bestP = pts[0], bestN = -1;
    for (let a = 0; a < pts.length; a += Math.max(1, Math.floor(pts.length / 24))) {
      let n = 0; for (const q of pts) if (d2(pts[a], q) < 36) n++;
      if (n > bestN) { bestN = n; bestP = pts[a]; }
    }
    const near = pts.filter((q) => d2(bestP, q) < 36);
    cellsLab.push([0, 1, 2].map((ch) => near.reduce((s, q) => s + q[ch], 0) / near.length));
  }
  if (process.env.PXDEBUG) { // share of all pixels (whole cell) within dE 12 of their cell's colour
    let good = 0, tot = 0;
    for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) { const c = cellsLab[ty * nx + tx]; for (let y = by[ty]; y < by[ty + 1]; y += 2) for (let x = bx[tx]; x < bx[tx + 1]; x += 2) { const i = y * W + x; tot++; if (d2([Lp[i * 3], Lp[i * 3 + 1], Lp[i * 3 + 2]], c) < 144) good++; } }
    console.error('purity', (100 * good / tot).toFixed(1) + '%');
  }
  return { nx, ny, cellsLab, bounds: { bx, by } };
}

// def.buffer (image bytes, used by tools/pipeline) or def.src (a file in images/)
async function convertPixel(def) {
  const img = await loadImage(def.buffer || path.resolve(ROOT, 'images', def.src));
  const cv = createCanvas(img.width, img.height), x = cv.getContext('2d');
  x.drawImage(img, 0, 0);
  const [cx0, cy0, cx1, cy1] = def.crop || [0, 0, 1, 1];
  const ox = Math.round(cx0 * img.width), oy = Math.round(cy0 * img.height);
  const W = Math.round((cx1 - cx0) * img.width), H = Math.round((cy1 - cy0) * img.height);
  const px = x.getImageData(ox, oy, W, H).data;
  let { nx: w, ny: h, cellsLab } = pixelArt(def, px, W, H);
  // a plain frame (generator margin) shows up as outer rows/columns all one colour, the same on all four sides: trim it
  if (def.trim !== false) {
    const same = (a, b) => d2(a, b) < 64;
    const ref = cellsLab[0];
    const rowSame = (y) => { for (let x = 0; x < w; x++) if (!same(cellsLab[y * w + x], ref)) return false; return true; };
    const colSame = (x) => { for (let y = 0; y < h; y++) if (!same(cellsLab[y * w + x], ref)) return false; return true; };
    if (rowSame(0) && rowSame(h - 1) && colSame(0) && colSame(w - 1)) {
      let t = 0, b = h - 1, l = 0, r = w - 1;
      while (t < b && rowSame(t)) t++; while (b > t && rowSame(b)) b--; while (l < r && colSame(l)) l++; while (r > l && colSame(r)) r--;
      const nw = r - l + 1, nh = b - t + 1, nc = [];
      for (let y = t; y <= b; y++) for (let x = l; x <= r; x++) nc.push(cellsLab[y * w + x]);
      cellsLab = nc; w = nw; h = nh;
    }
  }
  const n = w * h, mergeDE = def.mergeDE ?? 7, minDE = def.minDE ?? 8;
  // group cell colours: most common first, each new colour joins an existing one within mergeDE
  const order = cellsLab.map((_, i) => i);
  let C = [], cnt = [];
  const cells = new Int32Array(n);
  for (const i of order) {
    let b = -1, bd = mergeDE * mergeDE;
    for (let j = 0; j < C.length; j++) { const v = d2(cellsLab[i], C[j]); if (v < bd) { bd = v; b = j; } }
    if (b < 0) { C.push(cellsLab[i].slice()); cnt.push(0); b = C.length - 1; }
    // running average keeps the group's colour honest
    C[b] = C[b].map((v, ch) => (v * cnt[b] + cellsLab[i][ch]) / (cnt[b] + 1)); cnt[b]++;
    cells[i] = b;
  }
  const keepHex = new Set((def.keep || []).map((hx) => hx.toLowerCase()));
  const nb4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const count = () => { const c = new Map(); cells.forEach((v) => c.set(v, (c.get(v) || 0) + 1)); return c; };
  const minColour = def.minColour ?? 3;
  // fold: anti-aliased in-between colours (few cells) go to the neighbouring colour they're closest to;
  // then lookalike pairs merge; then cap the count at k
  for (let guard = 0; guard < 400; guard++) {
    const c = count(), live = [...c.keys()];
    const isKept = (v) => keepHex.has(hex(lab2rgb(C[v])));
    let victim = live.filter((v) => c.get(v) < minColour && !isKept(v)).sort((a, b) => c.get(a) - c.get(b))[0];
    if (victim === undefined) {
      let bp = null;
      for (const a of live) for (const b of live) if (a < b && d2(C[a], C[b]) < minDE * minDE) { const sm = c.get(a) < c.get(b) ? a : b; if (!bp || c.get(sm) < c.get(bp)) bp = sm; }
      victim = bp ?? undefined;
    }
    if (victim === undefined && live.length > (def.k || 30)) victim = live.filter((v) => !isKept(v)).sort((a, b) => c.get(a) - c.get(b))[0];
    if (victim === undefined) break;
    // each cell of the victim goes to its most similar neighbour colour, else the nearest colour overall
    let nearest = -1, nd = Infinity; for (const u of live) if (u !== victim) { const v = d2(C[victim], C[u]); if (v < nd) { nd = v; nearest = u; } }
    for (let i = 0; i < n; i++) if (cells[i] === victim) {
      const tx = i % w, ty = (i - tx) / w; let to = nearest, td = Infinity;
      for (const [dx, dy] of nb4) { const xx = tx + dx, yy = ty + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const u = cells[yy * w + xx]; if (u === victim) continue; const v = d2(cellsLab[i], C[u]); if (v < td && v < 20 * 20) { td = v; to = u; } }
      cells[i] = to;
    }
  }
  // optional: transparent-looking plain border (generator margins) is left as is; crop in images.json if needed
  const c = count(), ord = [...c.keys()].sort((a, b) => c.get(b) - c.get(a));
  const seen = {};
  const pal = ord.map((v) => {
    const rgb = lab2rgb(C[v]); let nm = autoName(rgb);
    if (def.names) { let bd = 15 * 15; for (const [nh, name] of Object.entries(def.names)) { const e = d2(C[v], lab(...[1, 3, 5].map((i) => parseInt(nh.slice(i, i + 2), 16)))); if (e < bd) { bd = e; nm = name; } } }
    seen[nm] = (seen[nm] || 0) + 1; if (seen[nm] > 1) nm += ' ' + seen[nm];
    return [hex(rgb), nm];
  });
  if (pal.length > 36) throw new Error(def.id + `: ${pal.length} colours, more than 36. Set k lower or mergeDE higher.`);
  const remap = new Map(ord.map((v, k) => [v, k]));
  return { id: def.id, name: def.name, tier: def.tier, w, h, pal, d: Array.from(cells, (v) => remap.get(v).toString(36)).join(''), counts: ord.map((v) => c.get(v)) };
}

function sheet(list, file, T = 6) {
  const pad = 20, cw = list.reduce((a, p) => a + p.w * T + pad, pad), ch = Math.max(...list.map((p) => p.h * T)) + pad * 2;
  const c = createCanvas(cw, ch), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cw, ch);
  let ox = pad;
  for (const p of list) { for (let i = 0; i < p.w * p.h; i++) { x.fillStyle = p.pal[parseInt(p.d[i], 36)][0]; x.fillRect(ox + (i % p.w) * T, pad + Math.floor(i / p.w) * T, T, T); } ox += p.w * T + pad; }
  fs.writeFileSync(file, c.toBuffer('image/png'));
}

module.exports = { convert, convertPixel, lab, d2, hex, sheet };
if (require.main === module) (async () => {
  const listFile = process.argv.includes('--list') ? process.argv[process.argv.indexOf('--list') + 1] : path.join(__dirname, 'images.json');
  const defs = JSON.parse(fs.readFileSync(listFile, 'utf8'));
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
  const out = [];
  for (const def of defs) {
    if (only && def.id !== only) continue;
    const p = def.mode === 'pixel' ? await convertPixel(def) : await convert(def); out.push(p);
    const lone = (() => { let n = 0; for (let i = 0; i < p.w * p.h; i++) { const tx = i % p.w, ty = (i - tx) / p.w; if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const nx = tx + dx, ny = ty + dy; return nx >= 0 && ny >= 0 && nx < p.w && ny < p.h && p.d[ny * p.w + nx] === p.d[i]; })) n++; } return n; })();
    const labs = p.pal.map(([hx]) => lab(...[1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16))));
    let close = [Infinity, '']; labs.forEach((a, i) => labs.forEach((b, j) => { if (i < j) { const e = Math.sqrt(d2(a, b)); if (e < close[0]) close = [e, p.pal[i][1] + ' / ' + p.pal[j][1]]; } }));
    const dup = p.pal.filter((c, i) => p.pal.findIndex((o) => o[1].replace(/ \d+$/, '') === c[1].replace(/ \d+$/, '')) !== i).map((c) => c[1]);
    console.log(`${p.id}: ${p.w}x${p.h}, ${p.w * p.h} tiles, ${p.pal.length} colours, ${lone} lone tiles, closest pair ${close[0].toFixed(1)} (${close[1]})${dup.length ? ', repeated names: ' + dup.join(', ') : ''}`);
    console.log('  ' + p.pal.map((c, i) => `${i + 1} ${c[1]} ${c[0]} (${p.counts[i]})`).join('\n  '));
  }
  if (process.argv.includes('--sheet')) { sheet(out, '/tmp/images.png'); out.forEach((p) => sheet([p], `/tmp/img-${p.id}.png`, Math.round(900 / p.w))); console.log('sheets in /tmp'); }
  if (process.argv.includes('--json')) fs.writeFileSync(process.argv[process.argv.indexOf('--json') + 1], JSON.stringify(out));
  if (!only && !process.argv.includes('--list')) {
    const body = out.map(({ counts, ...p }) => p);
    fs.writeFileSync(path.join(ROOT, 'src', 'images.js'), '// Generated by tools/convert.js from reference images in images/. Do not edit by hand.\nconst TM_IMAGES = ' + JSON.stringify(body) + ';\n');
    console.log('wrote src/images.js');
  }
})();
