// Generates Tilemoth's detailed "Masterpiece" scenes.
// Each scene is painted with smooth shading on a large canvas, shrunk to the tile grid,
// and snapped to its own named palette, so shading becomes bands of numbered colours.
// Output: src/scenes.js (TM_SCENES). Run: node tools/scenes.js [--sheet]
const { createCanvas } = require('/tmp/jsd/node_modules/@napi-rs/canvas');
const fs = require('fs'), path = require('path');
const S = 8; // paint resolution per tile

// small deterministic random
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function scene(def) {
  const { w, h } = def, c = createCanvas(w * S, h * S), x = c.getContext('2d');
  x.scale(S, S); // draw in tile units
  const r = rng(def.seed || 7);
  const H = {
    x, r, w, h,
    vgrad(y0, y1, stops) { const g = x.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; },
    rgrad(cx, cy, r0, r1, stops) { const g = x.createRadialGradient(cx, cy, r0, cx, cy, r1); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; },
    rect(fill, ax, ay, bw, bh) { x.fillStyle = fill; x.fillRect(ax, ay, bw, bh); },
    circ(fill, cx, cy, rad) { x.fillStyle = fill; x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2); x.fill(); },
    ell(fill, cx, cy, rx, ry, rot = 0) { x.fillStyle = fill; x.beginPath(); x.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); x.fill(); },
    poly(fill, pts) { x.fillStyle = fill; x.beginPath(); x.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) x.lineTo(pts[i], pts[i + 1]); x.closePath(); x.fill(); },
    line(col, wd, pts) { x.strokeStyle = col; x.lineWidth = wd; x.lineCap = 'round'; x.lineJoin = 'round'; x.beginPath(); x.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) x.lineTo(pts[i], pts[i + 1]); x.stroke(); },
    clip(fn, draw) { x.save(); x.beginPath(); fn(); x.clip(); draw(); x.restore(); },
    // wavy horizon (hill or mountain line) filled down to y=bottom
    ridge(fill, pts, bottom) { x.fillStyle = fill; x.beginPath(); x.moveTo(pts[0], bottom); for (let i = 0; i < pts.length; i += 2) x.lineTo(pts[i], pts[i + 1]); x.lineTo(pts[pts.length - 2], bottom); x.closePath(); x.fill(); },
    hills(fill, y, amp, freq, phase, bottom) { const pts = []; for (let i = 0; i <= 64; i++) { const px = (i / 64) * w; pts.push(px, y + Math.sin(px * freq + phase) * amp + Math.sin(px * freq * 2.3 + phase * 1.7) * amp * 0.35); } H.ridge(fill, pts, bottom); },
  };
  def.draw(H);
  // shrink: average each S x S block
  const big = x.getImageData(0, 0, w * S, h * S).data;
  const pal = def.pal.map(([hex]) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  const cells = new Int16Array(w * h);
  for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
    let R = 0, G = 0, B = 0;
    for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) { const o = ((ty * S + yy) * w * S + tx * S + xx) * 4; R += big[o]; G += big[o + 1]; B += big[o + 2]; }
    const n = S * S; R /= n; G /= n; B /= n;
    let best = 0, bd = Infinity;
    pal.forEach((p, j) => { const dr = R - p[0], dg = G - p[1], db = B - p[2]; const rm = (R + p[0]) / 2; const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db; if (d < bd) { bd = d; best = j; } });
    cells[ty * w + tx] = best;
  }
  const keep = new Set(def.pal.map((p, j) => (/^(Ink|Coal)$/.test(p[1]) ? j : -1)));
  // tidy lone cells (keeps the picture calm to colour; tiny details are drawn 2+ tiles big)
  for (let pass = 0; pass < 2; pass++) for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
    const i = ty * w + tx, cnt = {}; let same = keep.has(cells[i]);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const nx = tx + dx, ny = ty + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const v = cells[ny * w + nx]; if (v === cells[i]) { if (Math.abs(dx) + Math.abs(dy) === 1 || pass === 0) same = true; } else if (Math.abs(dx) + Math.abs(dy) === 1) cnt[v] = (cnt[v] || 0) + 1;
    }
    if (!same) { const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]; if (top !== undefined) cells[i] = +top; }
  }
  // drop unused palette entries and number by size
  const used = pal.map(() => 0); cells.forEach((v) => used[v]++);
  const order = pal.map((_, j) => j).filter((j) => used[j] > 0).sort((a, b) => used[b] - used[a]);
  const remap = {}; order.forEach((j, k) => (remap[j] = k));
  const d = Array.from(cells, (v) => remap[v].toString(36)).join('');
  const unused = def.pal.filter((_, j) => !used[j]).map((p) => p[1]);
  return { id: def.id, name: def.name, w, h, pal: order.map((j) => def.pal[j]), d, counts: order.map((j) => used[j]), unused };
}

const SCENES = [
  // ---------------------------------------------------------------- Lighthouse bay
  { id: 'lighthouse-bay', name: 'Lighthouse bay', w: 60, h: 76, seed: 3,
    pal: [['#1f2a5c', 'Night blue'], ['#3b3f86', 'Dusk blue'], ['#6b4c9a', 'Dusk purple'], ['#b45f9a', 'Rose'], ['#f08a7a', 'Coral'], ['#ffb86b', 'Apricot'], ['#ffe08a', 'Glow yellow'],
      ['#fff6d8', 'Sun white'], ['#173a66', 'Deep sea'], ['#2a5f8f', 'Sea blue'], ['#4f8fb8', 'Wave blue'], ['#f3a46e', 'Sun ripple'], ['#3b2f3f', 'Rock dark'], ['#6a5866', 'Rock'],
      ['#2f6b3f', 'Grass dark'], ['#5a9a4a', 'Grass'], ['#f4f1ea', 'White'], ['#d9393e', 'Lighthouse red'], ['#26203a', 'Ink'], ['#c8c2d8', 'Cloud lilac']],
    draw(H) {
      const { x, w, h } = H;
      H.rect(H.vgrad(0, 46, [[0, '#1f2a5c'], [0.25, '#3b3f86'], [0.5, '#6b4c9a'], [0.68, '#b45f9a'], [0.82, '#f08a7a'], [0.93, '#ffb86b'], [1, '#ffe08a']]), 0, 0, w, h);
      [[8, 6], [20, 3], [33, 8], [50, 4], [56, 12], [4, 15], [44, 14], [27, 15]].forEach(([a, b]) => H.rect('#fff6d8', a, b, 1, 1));
      H.circ(H.rgrad(38, 46, 3, 14, [[0, 'rgba(255,224,138,0.9)'], [1, 'rgba(255,224,138,0)']]), 38, 46, 14);
      H.circ('#fff6d8', 38, 46, 6.5);
      H.ell('#c8c2d8', 14, 22, 9, 2.2); H.ell('#c8c2d8', 20, 20.5, 6, 2.2); H.ell('#b45f9a', 50, 31, 8, 1.6); H.ell('#f08a7a', 46, 36, 6, 1.2);
      H.rect(H.vgrad(46, h, [[0, '#4f8fb8'], [0.35, '#2a5f8f'], [1, '#173a66']]), 0, 46, w, h - 46);
      for (let i = 0; i < 9; i++) { const y = 48 + i * 2.6, half = 7 - i * 0.55; H.rect(i % 2 ? '#ffe08a' : '#f3a46e', 38 - half, y, half * 2, 1.1); }
      for (let i = 0; i < 16; i++) { const y = 52 + H.r() * 22, xx = H.r() * w; H.rect('#4f8fb8', xx, y, 3 + H.r() * 4, 0.9); }
      // cliff
      H.poly('#3b2f3f', [0, 34, 6, 33, 12, 36, 17, 41, 20, 50, 22, 60, 18, 76, 0, 76]);
      H.poly('#6a5866', [0, 37, 6, 36, 11, 39, 15, 45, 16, 55, 12, 76, 0, 76]);
      H.poly('#5a9a4a', [0, 33, 6, 31.5, 12, 34, 16, 37, 11, 37, 5, 35, 0, 36]);
      H.poly('#2f6b3f', [0, 35, 5, 34.5, 11, 37, 15, 38.5, 9, 38.6, 0, 37.6]);
      // lighthouse
      H.poly('#f4f1ea', [6, 32, 12, 32, 11, 16, 7, 16]);
      for (const y of [18.5, 23.5, 28.5]) H.poly('#d9393e', [7 - (y - 16) * 0.06 - 0.1, y, 11 + (y - 16) * 0.06 + 0.1, y, 11 + (y + 2.5 - 16) * 0.06 + 0.1, y + 2.5, 7 - (y + 2.5 - 16) * 0.06 - 0.1, y + 2.5]);
      H.rect('#26203a', 6, 15, 6, 1.2); H.rect('#ffe08a', 7, 12, 4, 3); H.poly('#d9393e', [6, 12, 9, 9, 12, 12]);
      // boat
      H.poly('#26203a', [42, 60, 55, 60, 53, 63, 44, 63]); H.rect('#26203a', 48, 49, 0.9, 11); H.poly('#f4f1ea', [49, 49, 49, 59, 55, 59]); H.poly('#ffb86b', [47.5, 51, 47.5, 59, 43, 59]);
      // birds
      for (const [bx, by] of [[24, 10], [29, 13], [33, 9]]) H.line('#26203a', 0.8, [bx - 1.6, by - 0.8, bx, by, bx + 1.6, by - 0.8]);
    } },
  // ---------------------------------------------------------------- Mountain lake
  { id: 'mountain-lake', name: 'Mountain lake', w: 64, h: 80, seed: 11,
    pal: [['#8fd0f5', 'Sky blue'], ['#c9ecff', 'Pale sky'], ['#ffffff', 'Cloud white'], ['#dfe8f2', 'Cloud shadow'], ['#7c86b8', 'Far mountain'], ['#5b6396', 'Mountain shade'],
      ['#9aa3cf', 'Mountain light'], ['#f4f8ff', 'Snow'], ['#c3cfe6', 'Snow shadow'], ['#2f6e4f', 'Pine'], ['#1d4a36', 'Deep pine'], ['#4f9a5e', 'Meadow'], ['#7cc46a', 'Bright grass'],
      ['#3f8fc8', 'Lake blue'], ['#2b6fa3', 'Deep lake'], ['#6fb3e0', 'Lake light'], ['#e0533d', 'Canoe red'], ['#8a5a34', 'Wood'], ['#ffd23f', 'Flower yellow'], ['#f27fb2', 'Flower pink'], ['#a9784e', 'Sand']],
    draw(H) {
      const { x, w, h } = H;
      H.rect(H.vgrad(0, 40, [[0, '#8fd0f5'], [1, '#c9ecff']]), 0, 0, w, h);
      for (const [cx, cy, s] of [[14, 8, 1], [46, 12, 1.2], [30, 4, 0.7]]) { H.ell('#dfe8f2', cx, cy + 1.2, 7 * s, 2.4 * s); H.ell('#ffffff', cx - 2 * s, cy, 4.5 * s, 2.4 * s); H.ell('#ffffff', cx + 2.5 * s, cy - 0.6, 4 * s, 2.6 * s); }
      const mtn = (pk, base, light, shade) => { H.poly(light, [pk[0], pk[1], pk[0] + base, 42, pk[0] - base, 42]); H.poly(shade, [pk[0], pk[1], pk[0] + base, 42, pk[0] + base * 0.15, 42]); };
      mtn([14, 18], 18, '#7c86b8', '#5b6396'); mtn([50, 16], 20, '#7c86b8', '#5b6396');
      mtn([32, 10], 22, '#9aa3cf', '#5b6396');
      const cap = (px, py, s) => { H.poly('#f4f8ff', [px, py, px + 5 * s, py + 7 * s, px + 2 * s, py + 6 * s, px, py + 8 * s, px - 2.5 * s, py + 6 * s, px - 5 * s, py + 7 * s]); H.poly('#c3cfe6', [px, py, px + 5 * s, py + 7 * s, px + 2 * s, py + 6 * s, px + 0.6, py + 7.4 * s]); };
      cap(32, 10, 1.15); cap(14, 18, 0.7); cap(50, 16, 0.8);
      // forest line
      const pine = (px, by, ht, col, dark) => { for (let k = 0; k < 3; k++) { const t = by - ht * (0.35 + k * 0.3), wd = ht * (0.42 - k * 0.1); H.poly(col, [px, t - ht * 0.32, px + wd, t + ht * 0.16, px - wd, t + ht * 0.16]); H.poly(dark, [px, t - ht * 0.32, px + wd, t + ht * 0.16, px + 0.3, t + ht * 0.16]); } H.rect('#8a5a34', px - 0.5, by - ht * 0.22, 1, ht * 0.22); };
      H.hills('#4f9a5e', 41, 1.2, 0.2, 1, 46);
      for (let i = 0; i < 13; i++) pine(2 + i * 5 + H.r() * 2, 46, 6 + H.r() * 4, '#2f6e4f', '#1d4a36');
      // lake + reflection
      H.rect(H.vgrad(46, 66, [[0, '#6fb3e0'], [0.4, '#3f8fc8'], [1, '#2b6fa3']]), 0, 46, w, 20);
      x.save(); x.globalAlpha = 0.45; x.translate(0, 92); x.scale(1, -1); H.poly('#5b6396', [32, 14, 58, 42, 6, 42]); H.poly('#5b6396', [50, 18, 70, 42, 30, 42]); x.restore();
      for (let i = 0; i < 12; i++) H.rect('#c9ecff', H.r() * 56, 50 + H.r() * 14, 3 + H.r() * 3, 0.8);
      H.poly('#e0533d', [24, 56, 36, 56, 34, 58, 26, 58]); H.line('#8a5a34', 0.8, [27, 53, 33, 60]); H.circ('#ffd23f', 30, 54.5, 1.1); H.rect('#1d4a36', 29.2, 55, 1.6, 1.4);
      // near shore
      H.hills('#a9784e', 66, 1, 0.15, 2, h);
      H.hills('#4f9a5e', 68, 1.4, 0.12, 0.5, h);
      H.rect(H.vgrad(70, h, [[0, '#4f9a5e'], [1, '#7cc46a']]), 0, 70, w, h - 70);
      for (let i = 0; i < 22; i++) { const fx = H.r() * 62 + 1, fy = 70 + H.r() * 9; H.line('#2f6e4f', 0.6, [fx, fy + 2, fx, fy]); H.circ(i % 2 ? '#ffd23f' : '#f27fb2', fx, fy, 0.9); }
      pine(4, 80, 20, '#2f6e4f', '#1d4a36'); pine(60, 80, 16, '#2f6e4f', '#1d4a36');
    } },
  // ---------------------------------------------------------------- Coral reef
  { id: 'coral-reef', name: 'Coral reef', w: 60, h: 76, seed: 5,
    pal: [['#7fe0ea', 'Shallow blue'], ['#3fbcd6', 'Sea teal'], ['#1f8ab4', 'Ocean blue'], ['#145f8f', 'Deep blue'], ['#0d3f66', 'Abyss'], ['#bff3f2', 'Light ray'],
      ['#f3d9a0', 'Sand'], ['#d9b874', 'Sand shadow'], ['#ff7a45', 'Clown orange'], ['#ffffff', 'White'], ['#26203a', 'Ink'], ['#3f6df0', 'Tang blue'], ['#ffd23f', 'Tang yellow'],
      ['#ff5d8f', 'Coral pink'], ['#c2368a', 'Coral plum'], ['#9b6cf2', 'Fan purple'], ['#47bd68', 'Kelp green'], ['#2d8a4e', 'Kelp dark'], ['#6aa86a', 'Shell green'], ['#8fcf8f', 'Turtle skin'], ['#ff9fbf', 'Anemone']],
    draw(H) {
      const { x, w, h } = H;
      H.rect(H.vgrad(0, h, [[0, '#7fe0ea'], [0.22, '#3fbcd6'], [0.5, '#1f8ab4'], [0.75, '#145f8f'], [1, '#0d3f66']]), 0, 0, w, h);
      for (const [a, b] of [[8, 16], [24, 34], [40, 50]]) H.poly('rgba(191,243,242,0.5)', [a, 0, a + 6, 0, b + 8, 52, b + 2, 52]);
      H.hills('#d9b874', 62, 2, 0.12, 0.3, h); H.hills('#f3d9a0', 64, 2, 0.1, 2.1, h);
      // kelp
      for (const k of [4, 9, 52, 57]) { const pts = []; for (let y = 72; y > 30 + (k % 3) * 4; y -= 2) pts.push(k + Math.sin(y * 0.3 + k) * 1.6, y); H.line('#2d8a4e', 2.2, pts); H.line('#47bd68', 1.1, pts); }
      // branching coral
      const branch = (bx, by, len, ang, d, col) => { if (d === 0) return; const ex = bx + Math.cos(ang) * len, ey = by + Math.sin(ang) * len; H.line(col, 2 - (3 - d) * 0.4, [bx, by, ex, ey]); branch(ex, ey, len * 0.72, ang - 0.5, d - 1, col); branch(ex, ey, len * 0.72, ang + 0.45, d - 1, col); };
      branch(16, 70, 7, -Math.PI / 2, 4, '#ff5d8f'); branch(46, 70, 6, -Math.PI / 2 - 0.1, 4, '#c2368a');
      // fan coral
      H.clip(() => x.ellipse(31, 64, 9, 11, 0, Math.PI, 0), () => { H.ell('#9b6cf2', 31, 64, 9, 11); for (let a = 0; a < 8; a++) H.line('#c2368a', 0.6, [31, 64, 31 + Math.cos(Math.PI + a * 0.42) * 10, 64 + Math.sin(Math.PI + a * 0.42) * 12]); });
      // anemone + shells
      for (let i = 0; i < 9; i++) H.line('#ff9fbf', 1, [24 + i * 0.6, 72, 21 + i * 1.3, 67 + Math.sin(i) * 1.5]);
      H.ell('#6aa86a', 53, 71, 3, 1.6); H.ell('#f3d9a0', 8, 73, 1.8, 1.2);
      // turtle
      H.ell('#8fcf8f', 37, 22.5, 3, 2.2); H.rect('#8fcf8f', 33, 21.3, 3, 2.4); H.ell('#8fcf8f', 32.5, 16.6, 4, 1.6, -0.5); H.ell('#8fcf8f', 32.5, 28.4, 4, 1.6, 0.5); H.ell('#8fcf8f', 21.2, 18, 2.8, 1.4, 0.6); H.ell('#8fcf8f', 21.2, 27, 2.8, 1.4, -0.6);
      H.ell('#2d8a4e', 27, 22.5, 7.5, 5); H.ell('#6aa86a', 27, 22.5, 6, 3.8);
      for (const [a, b] of [[25, 21], [29, 21], [27, 24.5], [24, 24], [30, 24]]) H.circ('#2d8a4e', a, b, 1); H.rect('#26203a', 37.6, 21.2, 1.1, 1.1);
      // clownfish
      const clown = (cx, cy, flip) => { x.save(); x.translate(cx, cy); x.scale(flip, 1); H.poly('#ff7a45', [-5, 0, -8, -2.5, -8, 2.5]); H.ell('#ff7a45', 0, 0, 5, 3); H.rect('#ffffff', 1.2, -3, 1.4, 6); H.rect('#ffffff', -2.6, -2.8, 1.3, 5.6); H.rect('#26203a', 3.2, -1, 1, 1); x.restore(); };
      clown(44, 40, 1); clown(14, 48, -1);
      // tang
      x.save(); x.translate(35, 47.5); H.poly('#ffd23f', [-3.6, 0, -8, -3.2, -8, 3.2]); H.ell('#3f6df0', 0, 0, 5, 3.4); H.rect('#26203a', 2, -1.5, 1, 1); x.restore();
      // bubbles
      for (const [bx, by, br] of [[48, 30, 1.2], [50, 25, 0.9], [47, 20, 1.4], [12, 10, 1], [14, 6, 1.3]]) { H.circ('#bff3f2', bx, by, br); H.circ('#3fbcd6', bx + 0.2, by + 0.2, br * 0.45); }
    } },
  // ---------------------------------------------------------------- Balloon festival
  { id: 'balloon-festival', name: 'Balloon festival', w: 60, h: 80, seed: 9,
    pal: [['#6ec6f5', 'Sky blue'], ['#a9def9', 'Light sky'], ['#e3f5ff', 'Haze'], ['#ffffff', 'Cloud white'], ['#ffd23f', 'Sun yellow'], ['#ffeaa0', 'Sun glow'],
      ['#ef4b4f', 'Balloon red'], ['#b8323d', 'Red shade'], ['#ff9a3c', 'Balloon orange'], ['#2f6bff', 'Balloon blue'], ['#1f48b8', 'Blue shade'], ['#9b6cf2', 'Balloon purple'], ['#47bd68', 'Balloon green'],
      ['#8a5a34', 'Basket brown'], ['#26203a', 'Rope'], ['#7cc46a', 'Field green'], ['#4f9a5e', 'Hill green'], ['#2f6e4f', 'Tree dark'], ['#d9c25a', 'Wheat'], ['#b99a3a', 'Wheat shade'], ['#c86b4a', 'Roof red']],
    draw(H) {
      const { x, w, h } = H;
      H.rect(H.vgrad(0, 60, [[0, '#6ec6f5'], [0.6, '#a9def9'], [1, '#e3f5ff']]), 0, 0, w, h);
      H.circ('#ffeaa0', 50, 10, 7); H.circ('#ffd23f', 50, 10, 4.6);
      for (const [cx, cy, s] of [[12, 12, 1], [36, 30, 0.8], [8, 44, 0.7]]) { H.ell('#ffffff', cx, cy, 6 * s, 2 * s); H.ell('#ffffff', cx + 2 * s, cy - 1.4 * s, 3.5 * s, 2 * s); }
      const balloon = (cx, cy, r, cols, shade) => {
        const rw = Math.max(1.3, r * 0.16), bw = Math.max(2.2, r * 0.6);
        H.line('#8a5a34', rw, [cx - r * 0.45, cy + r * 0.85, cx - bw * 0.35, cy + r * 1.3]); H.line('#8a5a34', rw, [cx + r * 0.45, cy + r * 0.85, cx + bw * 0.35, cy + r * 1.3]);
        H.rect('#8a5a34', cx - bw / 2, cy + r * 1.28, bw, Math.max(1.6, r * 0.38));
        H.clip(() => { x.moveTo(cx, cy + r * 1.05); x.bezierCurveTo(cx - r * 0.6, cy + r * 0.8, cx - r * 1.05, cy + r * 0.2, cx - r, cy - r * 0.2); x.arc(cx, cy - r * 0.2, r, Math.PI, 0); x.bezierCurveTo(cx + r * 1.05, cy + r * 0.2, cx + r * 0.6, cy + r * 0.8, cx, cy + r * 1.05); }, () => {
          const n = cols.length * 2 - 1; for (let i = 0; i < n; i++) H.rect(cols[i % cols.length], cx - r + (i * 2 * r) / n, cy - r * 1.3, (2 * r) / n + 0.05, r * 2.5);
          H.rect(shade, cx + r * 0.35, cy - r * 1.3, r, r * 2.5);
        });
      };
      balloon(18, 26, 9, ['#ef4b4f', '#ffd23f'], 'rgba(120,20,40,0.35)');
      balloon(44, 34, 7, ['#2f6bff', '#ffffff'], 'rgba(20,30,90,0.35)');
      balloon(30, 12, 5, ['#9b6cf2', '#ff9a3c'], 'rgba(60,20,90,0.3)');
      balloon(52, 52, 4, ['#47bd68', '#ffd23f'], 'rgba(20,60,30,0.3)');
      balloon(9, 54, 3.4, ['#ff9a3c', '#ef4b4f'], 'rgba(100,30,20,0.3)');
      // patchwork hills
      H.hills('#4f9a5e', 60, 2.5, 0.09, 0.4, h);
      H.clip(() => x.rect(0, 62, w, 18), () => { for (let i = 0; i < 7; i++) H.poly(['#7cc46a', '#d9c25a', '#4f9a5e', '#b99a3a'][i % 4], [i * 10 - 4, 80, i * 10 + 8, 80, i * 9 + 14, 62, i * 9 + 2, 62]); });
      H.hills('#7cc46a', 70, 1.6, 0.14, 2, h);
      for (let i = 0; i < 6; i++) H.rect('#b99a3a', 0, 72 + i * 1.4, w, 0.5);
      for (const tx of [6, 22, 38, 55]) { H.rect('#8a5a34', tx - 0.5, 63, 1, 3); H.circ('#2f6e4f', tx, 62, 2.4); }
      H.rect('#ffffff', 28, 64, 6, 4); H.poly('#c86b4a', [27, 64, 31, 61, 35, 64]); H.rect('#26203a', 30, 66, 1.4, 2);
    } },
  // ---------------------------------------------------------------- Snowy cottage
  { id: 'snowy-cottage', name: 'Snowy cottage', w: 64, h: 72, seed: 4,
    pal: [['#141a3d', 'Midnight'], ['#232c63', 'Night blue'], ['#3b4a8f', 'Evening blue'], ['#6874b8', 'Twilight'], ['#fff6d8', 'Moon white'], ['#ffe08a', 'Lamp yellow'], ['#ffb84d', 'Lamp orange'],
      ['#f4f8ff', 'Snow'], ['#c3cfe6', 'Snow shadow'], ['#8e9cc4', 'Blue shadow'], ['#8a4a3a', 'Brick'], ['#5f2f28', 'Brick dark'], ['#6b4a3a', 'Timber'], ['#3a2a2a', 'Door brown'],
      ['#1d4a36', 'Pine dark'], ['#2f6e4f', 'Pine'], ['#9aa3cf', 'Smoke'], ['#e8434f', 'Scarf red'], ['#ff8a2a', 'Carrot'], ['#26203a', 'Coal']],
    draw(H) {
      const { x, w, h } = H;
      H.rect(H.vgrad(0, 44, [[0, '#141a3d'], [0.45, '#232c63'], [0.8, '#3b4a8f'], [1, '#6874b8']]), 0, 0, w, h);
      H.circ('rgba(255,246,216,0.25)', 50, 10, 8); H.circ('#fff6d8', 50, 10, 4.5); H.circ('#232c63', 52, 8.6, 3.6);
      for (let i = 0; i < 20; i++) H.rect('#fff6d8', H.r() * 62, H.r() * 30, 1, 1);
      H.hills('#8e9cc4', 36, 3, 0.08, 1.2, h); H.hills('#c3cfe6', 42, 2.5, 0.1, 3, h);
      // pines with snow
      const pine = (px, by, ht) => { for (let k = 0; k < 3; k++) { const t = by - ht * (0.35 + k * 0.28), wd = ht * (0.4 - k * 0.1); H.poly('#2f6e4f', [px, t - ht * 0.3, px + wd, t + ht * 0.15, px - wd, t + ht * 0.15]); H.poly('#1d4a36', [px, t - ht * 0.3, px + wd, t + ht * 0.15, px + 0.4, t + ht * 0.15]); H.poly('#f4f8ff', [px, t - ht * 0.3, px + wd * 0.55, t - ht * 0.05, px - wd * 0.55, t - ht * 0.05]); } };
      pine(6, 52, 18); pine(14, 48, 13); pine(56, 50, 16); pine(48, 46, 10);
      // cottage
      H.rect('#8a4a3a', 22, 36, 22, 16); H.rect('#5f2f28', 36, 36, 8, 16);
      for (let y = 38; y < 52; y += 3) for (let xx = 22 + ((y / 3) % 2) * 2; xx < 44; xx += 5) H.rect('#5f2f28', xx, y, 0.6, 0.6);
      H.poly('#6b4a3a', [19, 37, 33, 25, 47, 37]); H.poly('#f4f8ff', [19, 37, 33, 25, 47, 37, 44, 35.5, 33, 27.6, 22, 35.5]); H.poly('#c3cfe6', [33, 25, 47, 37, 44, 35.5, 33, 27.6]);
      H.rect('#5f2f28', 38, 22, 3, 6); H.rect('#f4f8ff', 37.6, 21, 3.8, 1.4);
      for (const [sx, sy, sr] of [[40, 18, 1.6], [42, 14, 2.1], [45, 9, 2.6]]) H.circ('#9aa3cf', sx, sy, sr);
      const win = (wx, wy) => { H.rect('#ffb84d', wx, wy, 5, 5); H.rect('#ffe08a', wx + 0.6, wy + 0.6, 3.8, 3.8); H.rect('#6b4a3a', wx + 2.2, wy, 0.7, 5); H.rect('#6b4a3a', wx, wy + 2.2, 5, 0.7); H.rect('#f4f8ff', wx - 0.4, wy + 5, 5.8, 1); };
      win(24.5, 40); win(37, 40);
      H.rect('#3a2a2a', 31, 44, 4, 8); H.circ('#ffe08a', 34, 48, 0.5);
      // ground snow + path
      H.rect(H.vgrad(52, h, [[0, '#f4f8ff'], [1, '#c3cfe6']]), 0, 52, w, h - 52);
      H.poly('#c3cfe6', [31, 52, 35, 52, 40, 72, 26, 72]); H.poly('#8e9cc4', [32, 52, 34, 52, 36.4, 72, 29.6, 72]);
      for (let i = 0; i < 6; i++) { H.rect('#6b4a3a', 2 + i * 3, 54, 1, 6); } H.rect('#6b4a3a', 2, 55, 16, 1); H.rect('#6b4a3a', 2, 58, 16, 1);
      // snowman
      H.circ('#8e9cc4', 50.5, 63.2, 5.2); H.circ('#8e9cc4', 50.5, 56.3, 3.8); H.circ('#f4f8ff', 50.3, 63, 4.2); H.circ('#f4f8ff', 50.3, 56.3, 3); H.rect('#e8434f', 47, 58.2, 7, 1.8); H.rect('#e8434f', 52, 58.2, 1.8, 4); H.rect('#26203a', 48, 54.5, 1.6, 1.6); H.rect('#26203a', 51, 54.5, 1.6, 1.6); H.rect('#26203a', 49.6, 62, 1.4, 1.4); H.rect('#ff8a2a', 50, 56, 3, 1);
      for (let i = 0; i < 30; i++) H.circ('#f4f8ff', H.r() * 64, H.r() * 50, 0.55);
    } },
  // ---------------------------------------------------------------- Fox in the woods
  { id: 'autumn-fox', name: 'Autumn fox', w: 60, h: 76, seed: 13,
    pal: [['#fbe3b4', 'Cream sky'], ['#f7c98a', 'Warm haze'], ['#e8a25a', 'Amber'], ['#d9632e', 'Leaf orange'], ['#b8402a', 'Leaf red'], ['#ffd23f', 'Leaf yellow'], ['#8a4a2a', 'Bark'],
      ['#5a2f22', 'Bark dark'], ['#c06b3a', 'Path'], ['#9a7a3a', 'Moss'], ['#6b7a2f', 'Olive'], ['#e86a2a', 'Fox orange'], ['#b8481f', 'Fox shade'], ['#fff6e8', 'Fox white'],
      ['#2a2433', 'Ink'], ['#e8434f', 'Mushroom red'], ['#f4f1ea', 'Spots'], ['#a46cf2', 'Berry']],
    draw(H) {
      const { x, w, h } = H;
      H.rect(H.vgrad(0, 50, [[0, '#fbe3b4'], [0.6, '#f7c98a'], [1, '#e8a25a']]), 0, 0, w, h);
      // back trees
      for (const [tx, tw] of [[6, 3], [20, 2.2], [44, 2.6], [56, 3.4]]) { H.rect('#8a4a2a', tx, 0, tw, 56); H.rect('#5a2f22', tx + tw * 0.6, 0, tw * 0.4, 56); }
      const blob = (cx, cy, rr, cols) => { for (let i = 0; i < 9; i++) H.circ(cols[i % cols.length], cx + (H.r() - 0.5) * rr * 1.6, cy + (H.r() - 0.5) * rr, rr * (0.45 + H.r() * 0.3)); };
      blob(8, 8, 10, ['#d9632e', '#b8402a', '#ffd23f']); blob(30, 4, 9, ['#ffd23f', '#d9632e', '#e8a25a']); blob(52, 10, 11, ['#b8402a', '#d9632e', '#ffd23f']); blob(22, 18, 6, ['#d9632e', '#ffd23f']);
      // ground
      H.hills('#9a7a3a', 50, 1.5, 0.12, 0.7, h); H.hills('#6b7a2f', 56, 1.4, 0.16, 2.2, h);
      H.poly('#c06b3a', [26, 56, 34, 56, 46, 76, 14, 76]);
      for (let i = 0; i < 40; i++) H.ell(['#d9632e', '#b8402a', '#ffd23f'][i % 3], H.r() * 60, 58 + H.r() * 18, 1.2, 0.7, H.r() * 3);
      // fox (sitting, facing left)
      H.poly('#e86a2a', [42, 66, 54, 66, 57, 60, 55, 52, 50, 48]);
      H.poly('#b8481f', [50, 66, 54, 66, 57, 60, 55, 52, 52, 55]);
      H.ell('#e86a2a', 40, 56, 7, 10); H.ell('#b8481f', 44, 58, 3, 8);
      H.ell('#fff6e8', 37, 57, 3.2, 6);
      H.poly('#fff6e8', [54, 51, 56.4, 47, 57.6, 52]);
      H.ell('#e86a2a', 36, 43, 6, 5);
      H.poly('#e86a2a', [31, 41, 31.6, 33, 35.6, 39]); H.poly('#e86a2a', [38, 39, 41.6, 32.6, 42, 41]);
      H.poly('#2a2433', [31.4, 38, 31.6, 33, 33.6, 36.5]); H.poly('#2a2433', [40, 36.5, 41.6, 32.6, 41.8, 38]);
      H.poly('#fff6e8', [30, 44, 26.6, 46, 31, 48, 36, 47.6]); H.rect('#2a2433', 26, 45.4, 1.4, 1.2);
      H.rect('#2a2433', 33, 42, 1.2, 1.2); H.rect('#2a2433', 37.4, 42, 1.2, 1.2);
      H.rect('#2a2433', 35, 64, 2.4, 2.2); H.rect('#2a2433', 40, 64, 2.4, 2.2);
      // mushrooms + berries
      for (const [mx, my, s] of [[10, 68, 1.2], [16, 71, 0.8], [52, 72, 1]]) { H.rect('#f4f1ea', mx - 0.8 * s, my - 1, 1.6 * s, 3 * s); H.ell('#e8434f', mx, my - 1.4, 3 * s, 2 * s); H.circ('#f4f1ea', mx - 1 * s, my - 2, 0.6 * s); H.circ('#f4f1ea', mx + 1.1 * s, my - 1.6, 0.5 * s); }
      for (const [bx, by] of [[4, 60], [5.5, 61], [3.8, 62], [24, 62], [25.4, 63]]) H.circ('#a46cf2', bx, by, 0.9);
    } },
];

const out = SCENES.map(scene);
out.forEach((s) => console.log(s.id, `${s.w}x${s.h}`, 'colours', s.pal.length, 'cells', s.w * s.h, 'smallest', s.counts.slice(-4).join(','), s.unused.length ? 'UNUSED ' + s.unused.join(',') : ''));
const js = '// Generated by tools/scenes.js from original painted scenes. Do not edit by hand.\nconst TM_SCENES = ' + JSON.stringify(out.map(({ unused, counts, ...s }) => s)) + ';\nif (typeof module !== "undefined") module.exports = { TM_SCENES };\n';
fs.writeFileSync(path.join(__dirname, '..', 'src', 'scenes.js'), js);
if (process.argv.includes('--sheet')) {
  const T = 6, cols = 3, cw = 64 * T + 20, ch = 80 * T + 20;
  const sh = createCanvas(cols * cw, Math.ceil(out.length / cols) * ch), sx = sh.getContext('2d');
  sx.fillStyle = '#fbf7f0'; sx.fillRect(0, 0, sh.width, sh.height);
  out.forEach((s, k) => { const ox = (k % cols) * cw + 10, oy = Math.floor(k / cols) * ch + 10; for (let i = 0; i < s.w * s.h; i++) { sx.fillStyle = s.pal[parseInt(s.d[i], 36)][0]; sx.fillRect(ox + (i % s.w) * T, oy + Math.floor(i / s.w) * T, T, T); } });
  fs.writeFileSync('/tmp/scenes.png', sh.toBuffer('image/png'));
}
