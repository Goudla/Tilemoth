// Hand-built pixel art for Tilemoth, drawn straight onto a grid (no image conversion).
// Rules it follows (from pixel art practice):
// - one light source (top left), shading that follows each form, not a glow from the middle ("pillow shading")
// - short hue-shifted ramps: shadows cooler, lights warmer
// - clean stepped curves from exact pixel-centre tests, no anti-aliasing
// - one coloured outline (not black) on the characters only; the background has none
// - no lone pixels: every patch is at least 2 tiles, so it stays pleasant to colour
// Writes images/<id>.png (10 px per tile) for the converter, and /tmp/pa-<id>.png previews.
const { createCanvas } = require('/tmp/jsd/node_modules/@napi-rs/canvas');
const fs = require('fs'), path = require('path');

function canvas(w, h, light = [-0.55, -0.65, 0.52]) {
  const col = new Array(w * h).fill(null), grp = new Array(w * h).fill('bg');
  const L = norm(light);
  const api = {
    w, h, col, grp,
    set(x, y, c, g = 'bg') { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h) return; col[y * w + x] = c; grp[y * w + x] = g; },
    get(x, y) { return x < 0 || y < 0 || x >= w || y >= h ? null : col[y * w + x]; },
    g(x, y) { return x < 0 || y < 0 || x >= w || y >= h ? 'out' : grp[y * w + x]; },
    // fill every pixel whose centre passes test(px, py); shade(px, py) gives the colour
    fill(test, shade, g = 'bg', box = [0, 0, w, h]) {
      for (let y = Math.max(0, box[1] | 0); y < Math.min(h, Math.ceil(box[3])); y++) for (let x = Math.max(0, box[0] | 0); x < Math.min(w, Math.ceil(box[2])); x++) {
        const px = x + 0.5, py = y + 0.5; if (test(px, py)) api.set(x, y, typeof shade === 'function' ? shade(px, py) : shade, g);
      }
    },
    // ellipse lit as a dome; ramp is dark..light, cuts are dot-product thresholds between bands
    ellipse(cx, cy, rx, ry, ramp, g, cuts, extra = () => true) {
      api.fill((px, py) => ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1 && extra(px, py), (px, py) => {
        if (typeof ramp === 'string') return ramp;
        const nx = (px - cx) / rx, ny = (py - cy) / ry, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const d = nx * L[0] + ny * L[1] + nz * L[2];
        let i = 0; while (i < cuts.length && d > cuts[i]) i++;
        return ramp[i];
      }, g, [cx - rx - 1, cy - ry - 1, cx + rx + 1, cy + ry + 1]);
    },
    poly(pts, c, g) {
      const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2);
      api.fill((px, py) => { let inside = false; for (let i = 0, j = pts.length / 2 - 1; i < pts.length / 2; j = i++) { const xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1]; if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside; } return inside; }, c, g, [Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1]);
    },
    line(x0, y0, x1, y1, wd, c, g) {
      const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
      api.fill((px, py) => { const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2)); return Math.hypot(px - x0 - t * dx, py - y0 - t * dy) <= wd / 2; }, c, g, [Math.min(x0, x1) - wd, Math.min(y0, y1) - wd, Math.max(x0, x1) + wd, Math.max(y0, y1) + wd]);
    },
    rect(x0, y0, x1, y1, c, g) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) api.set(x, y, c, g); },
    // offset shading, the way pixel artists shade: bands of fixed width that follow the shape's own edge.
    // A pixel is in shadow if a step of kS toward the shadow side leaves the group, lit if a step of kH toward the light leaves it.
    shade(gs, dark, light, kS, kH, sdir = [-1, 1], mask = gs) {
      gs = [].concat(gs); mask = [].concat(mask); const inG = (x, y) => mask.includes(api.g(x, y)); const out = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!gs.includes(api.g(x, y))) continue; let v = null;
        for (let i = 1; i <= kS && dark; i++) if (!inG(x + sdir[0] * i, y + sdir[1] * i)) { v = dark; break; }
        if (!v) for (let i = 1; i <= kH && light; i++) if (!inG(x - sdir[0] * i, y - sdir[1] * i)) { v = light; break; }
        if (v) out.push([x, y, v]);
      }
      out.forEach(([x, y, v]) => (col[y * w + x] = v));
    },
    // outline: a group pixel that touches (4-way) a pixel outside the groups in `inside` becomes ink
    outline(gs, ink, inside = gs) {
      const mark = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!gs.includes(grp[y * w + x])) continue;
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const o = api.g(x + dx, y + dy); return o !== 'out' && !inside.includes(o); })) mark.push(y * w + x);
      }
      mark.forEach((i) => { col[i] = ink; grp[i] = grp[i] + ':line'; });
    },
    // lone pixels (no same colour 4-neighbour) take the most common neighbour colour
    tidy(keep = []) {
      for (let pass = 0; pass < 3; pass++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const c = col[y * w + x]; if (keep.includes(c)) continue;
        const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => api.get(x + dx, y + dy)).filter((v) => v);
        if (nb.includes(c)) continue;
        const cnt = {}; nb.forEach((v) => (cnt[v] = (cnt[v] || 0) + 1));
        col[y * w + x] = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
      }
    },
  };
  return api;
}
function norm(v) { const l = Math.hypot(...v); return v.map((a) => a / l); }

// ------------------------------------------------------------------ the picture
const PAL1 = {
  ink: ['#2c1e3d', 'Outline'],
  sky1: ['#4f7fdc', 'Deep sky'], sky2: ['#76a8f0', 'Sky'], sky3: ['#acd6f8', 'Pale sky'],
  cloud: ['#fdf8ec', 'Cream'],
  far: ['#79b8a4', 'Far hills'],
  gr1: ['#3d8a4e', 'Grass shadow'], gr2: ['#68b24c', 'Grass'], gr3: ['#a9d85c', 'Grass light'],
  egg1: ['#d9a88e', 'Shell shadow'], egg2: ['#f2dbb4', 'Shell'],
  spot: ['#ee8a68', 'Coral'],
  dr1: ['#1f7470', 'Dragon shadow'], dr2: ['#2fb096', 'Dragon'], dr3: ['#86e0a8', 'Dragon light'],
  bel1: ['#f0b45e', 'Gold'], bel2: ['#ffe39a', 'Butter'],
  blush: ['#ff8fa8', 'Blush'],
};
function hatchling() {
  const W = 48, H = 48, c = canvas(W, H);
  // sky in three bands, gently stepped so the band edges aren't ruler-straight
  c.fill(() => true, (px, py) => { const t = py + Math.round(Math.sin(px * 0.35) * 0.6); return t < 11 ? 'sky1' : t < 21 ? 'sky2' : 'sky3'; });
  // clouds: flat cream tops, pale sky undersides (no outline)
  const cloud = (cx, cy, s) => {
    c.ellipse(cx, cy, 4.2 * s, 2.4 * s, 'cloud'); c.ellipse(cx - 3.6 * s, cy + 1, 2.8 * s, 1.8 * s, 'cloud'); c.ellipse(cx + 3.8 * s, cy + 0.8, 3 * s, 1.9 * s, 'cloud');
    c.fill((px, py) => py > cy + 1.3 * s && py < cy + 2.9 * s && c.get(px - 0.5, py - 0.5) === 'cloud', 'sky3', 'bg', [cx - 8 * s, cy, cx + 8 * s, cy + 4 * s]);
  };
  cloud(2.5, 5, 0.75); cloud(43, 5, 0.7);
  // far hills
  c.fill((px, py) => py > 27 + Math.sin(px * 0.16 + 1) * 2.2 + Math.sin(px * 0.41) * 0.8, 'far');
  // front meadow: light top edge, shadow toward the bottom right
  c.fill((px, py) => py > 33 + Math.sin(px * 0.12 + 2.4) * 1.6, (px, py) => { const top = 33 + Math.sin(px * 0.12 + 2.4) * 1.6; return py - top < 2.2 ? 'gr3' : py > 43 - px * 0.08 ? 'gr1' : 'gr2'; });
  // grass tufts (2-3 px clusters)
  for (const [x, y] of [[4, 40], [12, 44], [40, 39], [44, 45], [33, 46]]) { c.set(x, y, 'gr1'); c.set(x + 1, y - 1, 'gr1'); c.set(x + 2, y, 'gr1'); }
  // little flowers: 4-petal plus centre would be lone pixels, so 2x2 petals with a 2x2 centre
  // petals make one ring round a 2x2 centre, so each flower is two regions to colour, not five
  const flower = (x, y, petal) => { c.fill((px, py) => (px - x - 1) ** 2 + (py - y - 1) ** 2 <= 7.6, petal, 'bg', [x - 3, y - 3, x + 5, y + 5]); c.rect(x, y, x + 1, y + 1, 'bel2'); };
  flower(5, 37, 'spot'); flower(42, 42, 'blush'); flower(37, 36, 'bel2');
  c.rect(37, 36, 38, 37, 'bel1');

  const cx = 24;
  // egg: lower part only; the top is broken off along a zig-zag crack
  const crack = (px) => 28.8 + (Math.floor((px - 12) / 2.4) % 2 ? 1.1 : 0);
  // dragon (drawn first so the egg sits in front of its body)
  // wings: a gold arm along the top edge, teal membrane with a scalloped trailing edge
  const wing = (m) => {
    const X = (x) => (m > 0 ? x : 48 - x);
    c.poly([X(18), 27, X(10), 17, X(4.5), 13.5, X(5.5), 19, X(7.5), 21.5, X(8.5), 25, X(11), 25.5, X(12.5), 29, X(15), 28.5, X(17), 31], 'dr1', 'dragon');
    c.poly([X(18), 25.5, X(10), 16.2, X(4.5), 13.5, X(5.6), 17.2, X(10.8), 20.4, X(18), 29.4], 'bel1', 'dragon');
    c.poly([X(10.4), 18.6, X(11.6), 18.8, X(9.5), 25.2, X(8.3), 24.8], 'dr2', 'dragon');
  };
  wing(1); wing(-1);
  // body inside the egg, with a butter belly
  c.ellipse(cx, 30, 8.5, 6.5, ['dr1', 'dr2', 'dr3'], 'dragon', [0.15, 0.72]);
  c.ellipse(cx, 31, 4.5, 5, ['bel1', 'bel2'], 'dragon', [0.35]);
  // horns: gold, lit on the left face
  const horn = (m) => { const X = (x) => (m > 0 ? x : 48 - x);
    // light comes from the top left, so the lit face is the outer face on the left horn and the inner face on the right one
    const [a, b] = m > 0 ? ['bel1', 'bel2'] : ['bel2', 'bel1'];
    c.poly([X(13.5), 13.5, X(10.8), 3.6, X(21.5), 9.5], a, 'dragon'); c.poly([X(13.5), 13, X(10.8), 3.6, X(15.8), 10.2], b, 'dragon'); };
  horn(1); horn(-1);
  // spikes on the crown
  c.poly([19.5, 10.5, 24, 3, 28.5, 10.5], 'bel1', 'dragon'); c.poly([19.5, 10.5, 24, 3, 24.6, 10.5], 'bel2', 'dragon');
  // head
  c.ellipse(cx, 24.5, 6.5, 3, 'dr2', 'dragon');
  c.ellipse(cx, 16, 10.5, 8.5, ['dr1', 'dr2', 'dr3'], 'dragon', [0.05, 0.9]);
  // muzzle: a lighter oval on the lower face (same hue family, so it reads as dragon, not a beak)
  c.ellipse(cx, 21, 6.2, 3.6, 'dr3', 'dragon');
  // egg shell in front of the body
  c.fill((px, py) => ((px - cx) / 11.5) ** 2 + ((py - 36) / 10) ** 2 <= 1 && py > crack(px), (px, py) => {
    const d = Math.hypot((px - 19.5) / 1.15, py - 34.5); return d < 2.5 ? 'cloud' : d < 9.6 ? 'egg2' : 'egg1'; }, 'egg', [11, 25, 37, 47]);
  // spots on the shell
  for (const [sx, sy, r] of [[16.5, 36, 1.6], [29, 40, 1.9], [22, 43, 1.3], [31, 33, 1.2]]) c.fill((px, py) => (px - sx) ** 2 + (py - sy) ** 2 <= r * r + 0.3 && c.g(px - 0.5, py - 0.5) === 'egg', 'spot', 'egg', [sx - 3, sy - 3, sx + 3, sy + 3]);
  // little claws gripping the crack
  c.rect(15, 27, 17, 28, 'dr2', 'dragon'); c.rect(31, 27, 33, 28, 'dr2', 'dragon');
  c.rect(15, 28, 17, 28, 'dr1', 'dragon'); c.rect(31, 28, 33, 28, 'dr1', 'dragon');

  // outlines: around the dragon and the egg, and along the crack (on the egg side)
  c.outline(['egg'], 'ink', ['egg']);
  c.outline(['dragon'], 'ink', ['dragon', 'egg', 'egg:line']);
  // nest shadow under the egg, on the grass
  c.fill((px, py) => ((px - cx) / 13) ** 2 + ((py - 46.3) / 2.4) ** 2 <= 1 && c.g(px - 0.5, py - 0.5) === 'bg', 'gr1');

  // face: big eyes (ink with a 2x2 cream glint), nostrils, small smile, blush
  const eye = (x) => { c.rect(x, 13, x + 2, 17, 'ink', 'dragon'); c.rect(x, 13, x + 1, 14, 'cloud', 'dragon'); };
  eye(18); eye(28);
  c.rect(21, 19, 21, 20, 'dr1', 'dragon'); c.rect(27, 19, 27, 20, 'dr1', 'dragon');
  c.rect(22, 22, 23, 22, 'ink', 'dragon'); c.rect(25, 22, 26, 22, 'ink', 'dragon'); c.rect(24, 21, 24, 21, 'ink', 'dragon');
  c.rect(15, 18, 17, 19, 'blush', 'dragon'); c.rect(30, 18, 32, 19, 'blush', 'dragon');
  // horn tips: put gold back where the outline swallowed the thin part
  for (const [x, y] of [[13, 6], [14, 6], [12, 5]]) { c.set(x, y, 'bel2', 'dragon'); c.set(47 - x, y, 'bel1', 'dragon'); }
  c.tidy(['ink']);
  return { id: 'dragon-hatchling', name: 'Hatchling', c };
}


// ------------------------------------------------------------------ v2: Hatchling at dawn, 64x64
// What changed after the research (Slynyrd, androidarts, Saint11, Lospec):
// - real depth: glowing sky, far violet peaks (atmospheric perspective), teal hills, mossy knoll, twig nest
// - a warm key light from the rising sun on the right, cool violet ambient in the shadows
// - rim light on the dragon's sun-facing edge and bounce light under the chin from the shell
// - coloured, selective outlines (dark teal on the dragon, dark plum on the shell and nest, none in the background)
// - texture with intent: belly plates, twig strokes, shell speckles; every patch at least 2 tiles
const PAL2 = {
  s1: ['#38377f', 'Night blue'], s2: ['#5b56b0', 'Indigo'], s3: ['#9a7fcf', 'Lavender'], s4: ['#ee9fb0', 'Dawn pink'], s5: ['#ffcb8e', 'Peach'],
  sun: ['#fff3d2', 'Sunlight'],
  mt: ['#7a6aac', 'Far peaks'],
  hl: ['#5f74b0', 'Hills'],
  m1: ['#2f4a3c', 'Deep moss'], m2: ['#5d7f3a', 'Moss'], m3: ['#a9b851', 'Sunlit moss'],
  n1: ['#4a2c38', 'Dark twig'], n2: ['#8e5a3a', 'Twig'], n3: ['#d39553', 'Straw'],
  e1: ['#c99aa0', 'Shell shadow'], e2: ['#efcfae', 'Shell'],
  sp: ['#d9785a', 'Speckle'],
  ol: ['#173a4c', 'Dragon outline'], d1: ['#256a75', 'Dragon shadow'], d2: ['#38a487', 'Dragon'], d3: ['#86d991', 'Dragon light'],
  b1: ['#e8a24e', 'Belly'], b2: ['#ffdc84', 'Belly light'],
  pk: ['#ff8aa6', 'Blush'],
};
function dawn() {
  const W = 64, H = 64, c = canvas(W, H, [0.6, -0.62, 0.5]);
  const wave = (x, a, f, ph) => Math.sin(x * f + ph) * a;
  // sky: three big value bands with gently wavy edges
  const sunX = 55, sunY = 42;
  c.fill(() => true, (px, py) => { const t = py + wave(px, 0.8, 0.22, 1) + wave(px, 0.4, 0.7, 2); return t < 11 ? 's1' : t < 22 ? 's2' : t < 30 ? 's3' : 's4'; });
  // sun: a clean pixel circle rising behind the hills, with a 1 px peach halo
  c.fill((px, py) => Math.hypot(px - sunX, py - sunY) <= 9.2, 's5');
  c.fill((px, py) => Math.hypot(px - sunX, py - sunY) <= 7.1, 'sun');
  // clouds: rounded clusters, lavender tops, pink undersides lit by the sun below
  const cloud = (x, y, s) => {
    c.ellipse(x, y, 4.5 * s, 2 * s, 's3'); c.ellipse(x - 3.5 * s, y + 0.8, 2.6 * s, 1.6 * s, 's3'); c.ellipse(x + 3.2 * s, y + 0.6, 3 * s, 1.7 * s, 's3');
    c.fill((px, py) => py > y + 0.6 * s && c.get(px - 0.5, py - 0.5) === 's3', 's4', 'bg', [x - 9 * s, y, x + 9 * s, y + 4 * s]);
  };
  cloud(9, 3.6, 0.9); cloud(55, 3.6, 0.9);
  // far peaks, violet; lighter on their sun side
  const peak = (x) => 36 + Math.max(0, x - 38) * 0.6 - Math.max(0, 9 - Math.abs(x - 13) * 0.75) - Math.max(0, 6 - Math.abs(x - 29) * 0.6) + wave(x, 0.6, 0.9, 0);
  c.fill((px, py) => py > peak(px), 'mt');
  // near hills, a lighter violet-blue so the dragon stands clear of them
  c.fill((px, py) => py > 41 + (px > 44 ? 0 : wave(px, 1.6, 0.14, 2) + wave(px, 0.6, 0.5, 1)), 'hl');
  // mossy knoll, lit on the right
  const knoll = (x) => 45 + ((x - 32) / 34) ** 2 * 9 + wave(x, 0.6, 0.7, 0.3);
  c.fill((px, py) => py > knoll(px), (px, py) => (py - knoll(px) < 2 && px > 26 ? 'm3' : py - knoll(px) < 2 ? 'm2' : (px < 14 && py > 52) || py > 60 ? 'm1' : 'm2'));
  for (const x of [4, 9, 46, 52, 58]) { const y = Math.round(knoll(x)); c.rect(x, y - 2, x, y - 1, x > 30 ? 'm3' : 'm2'); c.rect(x + 1, y - 1, x + 1, y - 1, x > 30 ? 'm3' : 'm2'); }

  const cx = 32;
  const crack = (px) => 39 + (Math.floor((px - 18) / 3) % 2 ? 1.6 : 0) + Math.abs(px - cx) * 0.06;
  // flat shapes first, each in its own group, then shading per group, then outlines
  // body and belly
  c.ellipse(cx, 38, 10.5, 7.5, 'd2', 'body');
  c.ellipse(cx, 32, 13.5, 3.6, 'd2', 'body'); // neck and shoulders, so the wings grow from the back
  c.fill((px, py) => { const t = (py - 31) / 10; const hw = 2.5 + t * 4.2; return py > 31 && py < 42 && Math.abs(px - cx - 0.5) <= hw; }, 'b2', 'belly', [22, 30, 42, 42]);
  // horns curving back, crest spikes, cheek frills
  for (const m of [-1, 1]) { const X = (x) => cx + m * (x - cx); c.poly([X(22), 18.5, X(19), 11, X(16.5), 5.5, X(22.5), 9, X(27.5), 14.5], 'b1', 'horn'); }
  for (const [x, y, sz] of [[32, 11, 3.2], [27.5, 12.6, 2.4], [36.5, 12.6, 2.4]]) c.poly([x - sz, y + 2.5, x, y - sz, x + sz, y + 2.5], 'b1', 'horn');
  for (const m of [-1, 1]) c.poly([cx + m * 10.5, 21, cx + m * 15.5, 19, cx + m * 13.8, 23.5, cx + m * 15.2, 26.5, cx + m * 10.5, 27], 'd2', 'frill');
  // head and muzzle
  c.ellipse(cx, 22, 12, 10, 'd2', 'head');
  c.ellipse(cx + 0.5, 28, 7.2, 4, 'd3', 'muzzle');

  // shell (lower half) and nest
  c.fill((px, py) => ((px - cx) / 14.5) ** 2 + ((py - 50.5) / 13) ** 2 <= 1 && py > crack(px) && py < 60, 'e2', 'egg', [16, 34, 48, 64]);
  const nestTop = (x) => 52 + Math.abs(x - cx) * 0.08 + wave(x, 0.6, 1.3, 0);
  const inNest = (px, py) => ((px - cx) / 21) ** 2 + ((py - 56) / 5.5) ** 2 <= 1 && py > nestTop(px);
  c.fill(inNest, 'n2', 'nest', [10, 46, 54, 63]);

  // shading: light from the top right, so shadows sit on the bottom left of every form
  c.shade(['head'], 'd1', 'd3', 4, 3, [-1, 1], ['head', 'muzzle']); c.shade(['muzzle'], 'd2', null, 2, 0);
  c.shade(['body'], 'd1', 'd3', 3, 2); c.shade(['belly'], 'b1', null, 2, 0);
  c.shade(['frill'], 'd1', null, 2, 0); c.shade(['horn'], null, 'b2', 0, 2);
  c.shade(['egg'], 'e1', 'sun', 3, 3);
  // belly plates
  for (const y0 of [34.2, 37.4]) c.fill((px, py) => Math.abs(py - (y0 + ((px - cx - 0.5) / 6) ** 2 * 1.6)) < 0.5 && c.g(px - 0.5, py - 0.5) === 'belly', 'b1', 'belly', [20, 30, 44, 42]);
  // shell speckles, placed by hand: a few big, more small, in two tones
  const SPK = { A: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1]], B: [[0, 0], [1, 0], [0, 1], [1, 1]], C: [[0, 0], [1, 0]], D: [[0, 0], [0, 1]] };
  for (const [sx, sy, sh, v] of [[22, 46, 'A', 'sp'], [33, 49, 'A', 'sp'], [39, 45, 'B', 'sp'], [26, 49, 'B', 'e1'], [36, 44, 'C', 'e1'], [41, 50, 'B', 'sp']])
    for (const [dx, dy] of SPK[sh]) if (c.g(sx + dx, sy + dy) === 'egg') c.set(sx + dx, sy + dy, v, 'egg');
  // nest: twigs laid in curved courses; each twig is lit on top, the gaps between them are slanted,
  // and the slant flips from one course to the next, so it reads as woven sticks, not bricks
  const hsh = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) % 997; };
  c.fill(inNest, (px, py) => {
    const u = (px - cx) / 21, sag = (1 - u * u) * 1.6, t = py - 51.5 - sag, k = Math.floor(t / 2), r = t - k * 2 < 1 ? 0 : 1;
    const dir = k % 2 ? 1 : -1, xx = px + (r ? dir : 0) + 40;
    let p0 = (((k * 5) % 7) + 7) % 7, j = 0; while (true) { const L = 4 + (hsh(k, j) % 5); if (xx < p0 + L) break; if (xx < p0 + L + 2) return 'n1'; p0 += L + 2; j++; }
    const lit = px > cx - 4, tone = hsh(k, j) % 3;
    if (r === 0) return tone === 0 ? 'n2' : lit || tone === 1 ? 'n3' : 'n2';
    return tone === 2 && lit ? 'n3' : 'n2';
  }, 'nest', [10, 46, 54, 63]);
  c.fill((px, py) => inNest(px, py) && py > 59.3, 'n1', 'nest', [10, 56, 54, 63]);
  c.fill((px, py) => inNest(px, py) && py < 54.2 && Math.abs(px - cx) < 13, 'n1', 'nest', [16, 50, 48, 56]);
  c.fill((px, py) => c.g(px - 0.5, py - 0.5) === 'bg' && ((px - 14) / 9) ** 2 + ((py - 60) / 2.6) ** 2 <= 1 && ['m2', 'm3'].includes(c.get(px - 0.5, py - 0.5)), 'm1', 'bg', [4, 56, 24, 64]);
  // claws gripping the shell rim
  for (const x of [21, 39]) { c.rect(x, 39, x + 4, 41, 'd2', 'claw'); c.rect(x + 1, 39, x + 3, 39, 'd3', 'claw'); for (const k of [0, 2, 4]) c.rect(x + k, 42, x + k, 42, 'sun', 'claw'); }

  // outlines (selective): dragon in deep teal, shell in dark twig, nothing in the background
  const D = ['head', 'muzzle', 'horn', 'frill', 'body', 'belly', 'lwing', 'lbone', 'rwing', 'rbone', 'claw'];
  c.outline(['egg'], 'n1', ['egg', 'nest']);
  c.outline(D, 'ol', D.concat(['egg', 'egg:line', 'nest']));
  // inner lines: under the chin, and where the wings pass behind
  c.outline(['head', 'muzzle', 'frill'], 'ol', ['head', 'muzzle', 'frill', 'horn', 'head:line', 'muzzle:line', 'frill:line', 'horn:line', 'lwing:line', 'rwing:line', 'lbone:line', 'rbone:line', 'body:line']);
  c.outline(['lwing', 'lbone', 'rwing', 'rbone'], 'ol', ['lwing', 'lbone', 'rwing', 'rbone', 'lwing:line', 'lbone:line', 'rwing:line', 'rbone:line', 'egg', 'egg:line', 'nest', 'head:line', 'body:line']);
  // sel-out: on the sun side the outline lifts to the shadow colour and a rim of light runs inside it
  for (let y = 0; y < H; y++) for (let x = cx + 3; x < W; x++) {
    const g = c.g(x, y); if (!/^(head|body|rwing|frill):line$/.test(g)) continue;
    const o = c.g(x + 1, y), o2 = c.g(x, y - 1);
    if (!D.some((d) => String(o).startsWith(d)) && !String(o).startsWith('egg') && o !== 'nest' || (!D.some((d) => String(o2).startsWith(d)) && y < 30)) {
      c.set(x, y, 'd1', g); if (['d3', 'd2'].includes(c.get(x - 1, y))) c.set(x - 1, y, 's5', g.replace(':line', ''));
    }
  }
  // wings, placed pixel by pixel after the body is outlined, so they sit behind it.
  // Left wing, by hand: H lit top of the leading finger, B bone, h lit side of the arm, m membrane,
  // s membrane in a bone's shadow, M thin trailing edge glowing with the low sun, o outline, O outline on the lit top edge.
  // The right wing is its exact mirror, recoloured for the sun side.
  const WING = [
    /*  6 */ '........................',
    /*  7 */ '...OO...................',
    /*  8 */ '..oHHOO.................',
    /*  9 */ '..oBBHHOOO..............',
    /* 10 */ '...osBBHHHOO............',
    /* 11 */ '....ossBBBHHOO..........',
    /* 12 */ '....oMmsssBBHHOO........',
    /* 13 */ '....ooMmmmssBBHHo.......',
    /* 14 */ '....oMmmmmmmssBBBo......',
    /* 15 */ '...oMmmmmmmmBBBBBo......',
    /* 16 */ '..oMmmmmmBBBsBBBBho.....',
    /* 17 */ '..oMmmBBBsssBBBBBho.....',
    /* 18 */ '.oMmBBsssmmBBsBsBho.....',
    /* 19 */ 'oMBBssmmmmBBssBssBho....',
    /* 20 */ '.ossmmmmmBBsmmBmmBho....',
    /* 21 */ '..ooMmmmBBsmmBsmmBho....',
    /* 22 */ '....oMmBBsmmmBmmmBho....',
    /* 23 */ '....oMBBsmmmmBmmmsBho...',
    /* 24 */ '...oMBBsmmmmBsmmmmBho...',
    /* 25 */ '...oBBsmmmmmBmmmmmBho...',
    /* 26 */ '..oMssMMmmmBsmmmmmsBho..',
    /* 27 */ '...oooooMmmBmmmmmmmBho..',
    /* 28 */ '........oMmBmmmmmmmBho..',
    /* 29 */ '........oMBsmmmmmmmsBho.',
    /* 30 */ '.........oBMMMMMMmmmBho.',
    /* 31 */ '..........oooooooMmmBho.',
    /* 32 */ '.................oMMBho.',
    /* 33 */ '..................oosBho',
    /* 34 */ '....................ooo.',
  ];
  {
    const paint = (m, pal) => WING.forEach((row, i) => [...row].forEach((v, x) => {
      const X = m ? 61 - x : x + 2, y = i + 6; if (v !== '.' && c.g(X, y) === 'bg') c.set(X, y, pal[v], m ? 'rwing' : 'lwing');
    }));
    paint(false, { o: 'ol', O: 'd1', H: 'd3', h: 'd3', B: 'd2', m: 'b1', s: 'b1', M: 'b2' });
    paint(true, { o: 'ol', O: 'd1', H: 'd3', h: 'd3', B: 'd3', m: 'b1', s: 'b1', M: 'b2' });
  }
  // bounce light: the shell throws light up under the chin
  c.fill((px, py) => py > 32 && py < 34 && Math.abs(px - cx) < 6 && c.get(px - 0.5, py - 0.5) === 'd1' && c.g(px - 0.5, py - 0.5) === 'body', 'd2', 'body', [24, 31, 40, 35]);

  // face: big eyes (pupil, sun glint on the sun side, gold iris catch-light below), nostrils, open smile, blush
  const eye = (x, lash) => {
    c.rect(x, 18, x + 3, 23, 'ol', 'head'); c.rect(x + 1, 17, x + 2, 17, 'ol', 'head');
    c.rect(x + 2, 18, x + 3, 19, 'sun', 'head'); // main glint, toward the sun
    c.rect(x + 1, 21, x + 2, 21, 'd1', 'head'); c.rect(x + 1, 22, x + 2, 22, 'd3', 'head'); // teal iris, lit from below
    c.set(x + 1, 20, 'sun', 'head'); // small second glint
    c.set(lash, 18, 'ol', 'head'); c.set(lash, 17, 'ol', 'head'); // lash at the outer corner
  };
  eye(24, 23); eye(36, 40);
  c.rect(29, 26, 29, 27, 'd1', 'muzzle'); c.rect(35, 26, 35, 27, 'd1', 'muzzle');
  c.rect(29, 29, 35, 29, 'ol', 'muzzle'); c.rect(30, 30, 34, 30, 'ol', 'muzzle'); c.rect(31, 30, 33, 30, 'pk', 'muzzle');
  c.rect(20, 25, 22, 26, 'pk', 'head'); c.rect(42, 25, 44, 26, 'pk', 'head');

  // hand-placed detail
  // horn ridges catch the light
  for (const [x, y] of [[21, 10], [22, 10], [22, 11], [23, 11]]) { c.set(x, y, 'sun', 'horn'); c.set(63 - x, y, 'b2', 'horn'); }
  // a few scale clusters on the crown and shoulders
  for (const [x, y, v] of [[28, 14, 'd2'], [29, 14, 'd2'], [32, 13, 'd2'], [33, 13, 'd2'], [36, 14, 'd2'], [37, 14, 'd2'],
    [21, 32, 'd2'], [22, 32, 'd2'], [24, 34, 'd2'], [25, 34, 'd2'], [41, 32, 'd2'], [42, 32, 'd2']]) if (c.get(x, y) === 'd3' || c.get(x, y) === 'd1') c.set(x, y, v, c.g(x, y));
  // toes over the shell rim, with dark nails; a clean lit lip below the crack
  for (const x0 of [22, 38]) for (let k = 0; k < 5; k++) c.set(x0 + k, 42, k % 2 ? 'n1' : 'd2', 'claw');
  for (const x0 of [22, 38]) for (const k of [0, 2, 4]) c.set(x0 + k, 43, 'ol', 'claw');
  for (let x = 27; x <= 37; x++) { c.set(x, 42, 'sun', 'egg'); if (c.g(x, 43) === 'egg') c.set(x, 43, 'e2', 'egg'); }
  for (const x of [23, 25, 39, 41]) c.set(x, 43, 'e2', 'egg');
  // hairline cracks running down from the rim
  for (const [x, y] of [[43, 44], [43, 45], [44, 45], [44, 46]]) c.set(x, y, 'n1', 'egg');
  c.tidy(['ol', 'n1', 'sun', 's5']);
  return { id: 'dragon-hatchling', name: 'Hatchling at dawn', c, pal: PAL2 };
}

function save(p) {
  const { c } = p, T = 10, PAL = p.pal || PAL1;
  const used = [...new Set(c.col)];
  const big = createCanvas(c.w * T, c.h * T), x = big.getContext('2d');
  for (let i = 0; i < c.w * c.h; i++) { x.fillStyle = PAL[c.col[i]][0]; x.fillRect((i % c.w) * T, Math.floor(i / c.w) * T, T, T); }
  fs.writeFileSync(path.join(__dirname, '..', 'images', p.id + '.png'), big.toBuffer('image/png'));
  // preview with a faint grid, plus a 4x thumbnail like the gallery card
  const pv = createCanvas(c.w * 12 + 220, c.h * 12), y = pv.getContext('2d'); y.fillStyle = '#fff'; y.fillRect(0, 0, pv.width, pv.height);
  for (let i = 0; i < c.w * c.h; i++) { y.fillStyle = PAL[c.col[i]][0]; y.fillRect((i % c.w) * 12, Math.floor(i / c.w) * 12, 12, 12); }
  y.strokeStyle = 'rgba(0,0,0,0.08)'; for (let k = 0; k <= c.w; k++) { y.beginPath(); y.moveTo(k * 12, 0); y.lineTo(k * 12, c.h * 12); y.stroke(); y.beginPath(); y.moveTo(0, k * 12); y.lineTo(c.w * 12, k * 12); y.stroke(); }
  for (let i = 0; i < c.w * c.h; i++) { y.fillStyle = PAL[c.col[i]][0]; y.fillRect(c.w * 12 + 20 + (i % c.w) * 4, 20 + Math.floor(i / c.w) * 4, 4, 4); }
  fs.writeFileSync('/tmp/pa-' + p.id + '.png', pv.toBuffer('image/png'));
  let lone = 0; for (let yy = 0; yy < c.h; yy++) for (let xx = 0; xx < c.w; xx++) { const v = c.get(xx, yy); if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => c.get(xx + dx, yy + dy) === v)) lone++; }
  console.log(p.id, `${c.w}x${c.h}`, used.length, 'colours', lone, 'lone', '\n  ' + used.map((k) => `${PAL[k][1]} ${c.col.filter((v) => v === k).length}`).join(', '));
  // names for the converter
  return Object.fromEntries(used.map((k) => PAL[k]));
}
const pic = process.env.V1 ? hatchling() : dawn();
if (process.env.LONE) { const c = pic.c; for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) { const v = c.get(x, y); if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => c.get(x + dx, y + dy) === v)) console.log('lone', x, y, v); } }
const names = save(pic);
fs.writeFileSync('/tmp/pa-names.json', JSON.stringify(names));
if (process.env.DUMP) { const [x0, y0, x1, y1] = process.env.DUMP.split(',').map(Number); const c = pic.c; const keys = Object.keys(pic.pal || {}); for (let y = y0; y <= y1; y++) { let r = String(y).padStart(2) + ' '; for (let x = x0; x <= x1; x++) r += (c.get(x, y) || '?').padEnd(4); console.log(r); } }
