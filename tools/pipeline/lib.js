// Shared by the picture pipeline: content files, the quality gate and preview images.
// Content lives in content/pictures/<id>.json: the picture (id, name, tier, w, h, pal, d) plus
// date (when it opens) and where it came from (source, prompt, seed).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const tmCheckPicture = require('../../src/picture-check.js');
const { lab, d2 } = require('../convert.js');
let canvasLib; try { canvasLib = require('@napi-rs/canvas'); } catch (e) { canvasLib = require('/tmp/jsd/node_modules/@napi-rs/canvas'); }
const { createCanvas } = canvasLib;

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(ROOT, 'content', 'pictures');
const PREVIEWS = path.join(ROOT, 'content', 'previews');
const IDEAS = path.join(ROOT, 'content', 'ideas.json');
const RETIRED = path.join(ROOT, 'content', 'retired.json');

// the same hash the server checks (server/content.js hashPicture)
const hashPicture = (p) => crypto.createHash('sha256').update(JSON.stringify([p.id, p.name, p.tier, p.w, p.h, p.pal, p.d])).digest('hex').slice(0, 12);
const picOnly = (p) => ({ id: p.id, name: p.name, tier: p.tier, w: p.w, h: p.h, pal: p.pal, d: p.d });

function loadContent() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const p = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    if (f !== p.id + '.json') throw new Error(`${f}: file name must be <id>.json`);
    return p;
  });
}
const loadRetired = () => (fs.existsSync(RETIRED) ? JSON.parse(fs.readFileSync(RETIRED, 'utf8')) : []);

// ---------- measurements
const rgbOf = (hx) => [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16));
function metrics(p) {
  const n = p.w * p.h, cells = Array.from(p.d, (c) => parseInt(c, 36));
  const counts = p.pal.map(() => 0); cells.forEach((v) => counts[v]++);
  const seen = new Uint8Array(n); let patches = 0, small = 0, lone = 0;
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    const k = cells[i]; const st = [i]; seen[i] = 1; let size = 0;
    while (st.length) {
      const j = st.pop(); size++; const x = j % p.w, y = (j - x) / p.w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= p.w || yy >= p.h) continue;
        const q = yy * p.w + xx; if (!seen[q] && cells[q] === k) { seen[q] = 1; st.push(q); }
      }
    }
    patches++; if (size <= 2) small++; if (size === 1) lone++;
  }
  // speckle hotspot: the most tiny patches (1-2 squares) starting in any 8x8 window; dithering and
  // noise pile up in one place, real pixel art spreads its eyes and highlights out
  const tiny = new Uint8Array(n), seen2 = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (seen2[i]) continue;
    const st = [i], cellsOf = [i]; seen2[i] = 1;
    while (st.length && cellsOf.length <= 3) {
      const j = st.pop(), x = j % p.w, y = (j - x) / p.w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= p.w || yy >= p.h) continue;
        const q = yy * p.w + xx; if (!seen2[q] && cells[q] === cells[i]) { seen2[q] = 1; st.push(q); cellsOf.push(q); }
      }
    }
    if (cellsOf.length <= 2) tiny[i] = 1;
  }
  let hotspot = 0;
  for (let y0 = 0; y0 <= p.h - 8; y0 += 2) for (let x0 = 0; x0 <= p.w - 8; x0 += 2) {
    let c = 0; for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 8; x++) c += tiny[y * p.w + x];
    if (c > hotspot) hotspot = c;
  }
  // background: the most common colour on the outer ring; ring = its share of that ring
  const ringCells = [];
  for (let x = 0; x < p.w; x++) ringCells.push(cells[x], cells[(p.h - 1) * p.w + x]);
  for (let y = 1; y < p.h - 1; y++) ringCells.push(cells[y * p.w], cells[y * p.w + p.w - 1]);
  const rc = new Map(); ringCells.forEach((v) => rc.set(v, (rc.get(v) || 0) + 1));
  const [bg, bgN] = [...rc.entries()].sort((a, b) => b[1] - a[1])[0];
  // repetition: the same subject drawn twice side by side or stacked (a common image-model slip)
  let repeat = 0;
  for (const [sx, sy] of [[1, 0], [0, 1]]) {
    const span = sx ? p.w : p.h;
    for (let sh = 8; sh <= span - 8; sh++) {
      let same = 0, tot = 0;
      for (let y = 0; y < p.h - sy * sh; y++) for (let x = 0; x < p.w - sx * sh; x++) {
        const a = cells[y * p.w + x]; if (a === bg) continue;
        tot++; if (cells[(y + sy * sh) * p.w + x + sx * sh] === a) same++;
      }
      if (tot > n * 0.1) repeat = Math.max(repeat, same / tot);
    }
  }
  const labs = p.pal.map(([hx]) => lab(...rgbOf(hx)));
  // outline: of the subject's squares that touch the background (or the picture's edge), the share
  // drawn in the darkest colour. Every prompt asks for a bold dark outline, and gaps in it make a
  // picture look unfinished (the 26 Dec ice cream cone had 57%; the lorikeet beside it 78%).
  // Only for a subject on a plain background: a full scene (the built-in dragon and capybara) has
  // no single edge to outline, so it gets null.
  let ink = -1;
  labs.forEach((c, i) => { if (i !== bg && (ink < 0 || c[0] < labs[ink][0])) ink = i; });
  let edge = 0, inked = 0;
  for (let i = 0; i < n; i++) {
    if (cells[i] === bg) continue;
    const x = i % p.w, y = (i - x) / p.w;
    const out = x === 0 || y === 0 || x === p.w - 1 || y === p.h - 1 || cells[i - 1] === bg || cells[i + 1] === bg || cells[i - p.w] === bg || cells[i + p.w] === bg;
    if (out) { edge++; if (cells[i] === ink) inked++; }
  }
  const outline = bgN / ringCells.length >= 0.85 && edge ? inked / edge : null;
  let crowded = 0;
  labs.forEach((a, i) => labs.forEach((b, j) => { if (i < j && Math.sqrt(d2(a, b)) < 12) crowded++; }));
  const colourful = labs.filter((c) => Math.hypot(c[1], c[2]) > 12).length / labs.length;
  let closest = [Infinity, ''];
  labs.forEach((a, i) => labs.forEach((b, j) => { if (i < j) { const e = Math.sqrt(d2(a, b)); if (e < closest[0]) closest = [e, `${p.pal[i][1]} / ${p.pal[j][1]}`]; } }));
  // time with Fill on, as in the design review: 1.4 s a patch, 6 s to hunt each tiny one, 2 s a colour, +20% for zooming
  const minutes = ((patches * 1.4 + small * 6 + p.pal.length * 2) * 1.2) / 60;
  return { tiles: n, colours: p.pal.length, patches, small, lone, smallShare: small / patches, hotspot, ring: bgN / ringCells.length, repeat, crowded, colourful, closestDE: closest[0], closestPair: closest[1], minCount: Math.min(...counts), outline, biggest: Math.max(...counts) / n, minutes };
}

// ---------- the gate. Errors stop a picture; warnings go in the review report.
// Calibrated on the hand-checked dragon and capybara: real pixel art has 35-41% of patches 1-2 squares
// (outline steps, eyes, highlights), so only far more than that reads as noise.
// Targets per tier, from the rewards plan: Quick 5-8 min, up to Masterpieces 45-75 min.
// Minutes are this model's estimates, which put the hand-made 64x64 dragon at 21 and the 109x109
// capybara at 29, so the bands are set on that scale rather than on the rewards plan's wording.
const TIERS = [
  { name: 'Quick', size: [24, 40], colours: [5, 12], minutes: [1.5, 8] },
  { name: 'Getting good', size: [32, 56], colours: [7, 16], minutes: [4, 16] },
  { name: 'Big', size: [44, 72], colours: [9, 22], minutes: [10, 30] },
  { name: 'Masterpiece', size: [56, 128], colours: [12, 30], minutes: [18, 80] },
];
function gate(p) {
  const errors = [], warnings = [];
  try { tmCheckPicture(picOnly(p)); } catch (e) { return { ok: false, errors: [e.message], warnings, m: null }; }
  const t = TIERS[p.tier], m = metrics(p), side = Math.max(p.w, p.h);
  if (side < t.size[0] || side > t.size[1]) errors.push(`${p.w}x${p.h} is outside ${t.name}'s ${t.size[0]}-${t.size[1]} squares a side`);
  if (Math.min(p.w, p.h) / side < 0.6) errors.push('too long and thin for a phone screen');
  if (m.colours < t.colours[0] || m.colours > t.colours[1]) errors.push(`${m.colours} colours; ${t.name} needs ${t.colours[0]}-${t.colours[1]}`);
  if (m.minCount < 2) errors.push('a colour with a single square');
  else if (m.minCount < 3) warnings.push('a colour with only 2 squares');
  if (m.hotspot > 24) errors.push(`${m.hotspot} tiny patches packed into one 8x8 spot: dithering or noise`);
  else if (m.hotspot > 18) warnings.push(`${m.hotspot} tiny patches in one 8x8 spot`);
  if (m.repeat >= 0.7) errors.push(`the picture repeats itself (${Math.round(m.repeat * 100)}% of it matches a shifted copy)`);
  if (p.tier <= 1 && m.ring < 0.85) errors.push(`only ${Math.round(m.ring * 100)}% of the edge is background: the subject is likely cut off`);
  else if (p.tier === 2 && m.ring < 0.6) warnings.push(`the edge is ${Math.round(m.ring * 100)}% background; check nothing is cut off`);
  if (m.crowded > 3) errors.push(`${m.crowded} pairs of colours are hard to tell apart (difference under 12)`);
  else if (m.crowded > 1) warnings.push(`${m.crowded} pairs of colours are close`);
  if (m.colourful < 0.4) errors.push(`only ${Math.round(m.colourful * 100)}% of the colours have any colour in them: mostly greys`);
  else if (m.colourful < 0.6) warnings.push(`${Math.round(m.colourful * 100)}% of the colours are colourful`);
  if (m.closestDE < 7) errors.push(`two colours look alike (${m.closestPair}, difference ${m.closestDE.toFixed(1)})`);
  else if (m.closestDE < 10) warnings.push(`two colours are close (${m.closestPair}, difference ${m.closestDE.toFixed(1)})`);
  if (m.smallShare > 0.5) errors.push(`${Math.round(m.smallShare * 100)}% of patches are 1-2 squares: too fiddly, likely noise`);
  else if (m.smallShare > 0.42) warnings.push(`${Math.round(m.smallShare * 100)}% of patches are 1-2 squares`);
  if (m.biggest > (p.tier <= 1 ? 0.8 : 0.7)) errors.push(`one colour covers ${Math.round(m.biggest * 100)}% of the picture`);
  if (m.minutes < t.minutes[0] * 0.5 || m.minutes > t.minutes[1] * 2) errors.push(`about ${Math.round(m.minutes)} min to colour; ${t.name} aims for ${t.minutes[0]}-${t.minutes[1]}`);
  else if (m.minutes < t.minutes[0] || m.minutes > t.minutes[1]) warnings.push(`about ${Math.round(m.minutes)} min to colour; ${t.name} aims for ${t.minutes[0]}-${t.minutes[1]}`);
  // photos (library pictures) have no drawn outline to judge
  if (m.outline === null || p.source === 'library') { /* a scene, or a photo */ }
  else if (m.outline >= 0.3 && m.outline < 0.7) errors.push(`the dark outline has gaps: only ${Math.round(m.outline * 100)}% of the subject's edge is outlined`);
  else if (m.outline >= 0.7 && m.outline < 0.85) warnings.push(`${Math.round(m.outline * 100)}% of the subject's edge is outlined; look for gaps`);
  else if (m.outline < 0.3) warnings.push('no dark outline round the subject');
  const names = p.pal.map((c) => c[1].toLowerCase());
  if (new Set(names).size !== names.length) errors.push('two colours share a name');
  return { ok: errors.length === 0, errors, warnings, m };
}

// ---------- previews: the finished picture, and the numbered start beside it
function render(p, { scale = 8, numbered = false } = {}) {
  const pad = Math.round(scale * 2), W = p.w * scale, H = p.h * scale;
  const c = createCanvas(numbered ? W * 2 + pad * 3 : W + pad * 2, H + pad * 2), x = c.getContext('2d');
  x.fillStyle = '#fbf7f0'; x.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < p.w * p.h; i++) { x.fillStyle = p.pal[parseInt(p.d[i], 36)][0]; x.fillRect(pad + (i % p.w) * scale, pad + Math.floor(i / p.w) * scale, scale, scale); }
  if (numbered) {
    const ox = W + pad * 2;
    x.font = `${Math.max(6, Math.floor(scale * 0.55))}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let i = 0; i < p.w * p.h; i++) {
      const v = parseInt(p.d[i], 36), cx = ox + (i % p.w) * scale, cy = pad + Math.floor(i / p.w) * scale;
      const [r, g, b] = rgbOf(p.pal[v][0]); const l = Math.round(225 + ((0.3 * r + 0.59 * g + 0.11 * b) / 255) * 25);
      x.fillStyle = `rgb(${l},${l},${l})`; x.fillRect(cx, cy, scale, scale);
      if (scale >= 10) { x.fillStyle = '#6b6478'; x.fillText(String(v + 1), cx + scale / 2, cy + scale / 2 + 0.5); }
    }
  }
  return c.toBuffer('image/png');
}
// one image with every new picture side by side, for the review
function contactSheet(list, cell = 240) {
  const cols = Math.min(4, list.length), rows = Math.ceil(list.length / cols), cap = 34;
  const c = createCanvas(cols * cell, rows * (cell + cap)), x = c.getContext('2d');
  x.fillStyle = '#fbf7f0'; x.fillRect(0, 0, c.width, c.height);
  list.forEach((p, k) => {
    // fills the cell whatever the size: a 112-wide Masterpiece would be 2 px a square with whole pixels
    const s = (cell - 16) / Math.max(p.w, p.h), ox = (k % cols) * cell + (cell - p.w * s) / 2, oy = Math.floor(k / cols) * (cell + cap) + 8;
    for (let i = 0; i < p.w * p.h; i++) { x.fillStyle = p.pal[parseInt(p.d[i], 36)][0]; x.fillRect(ox + (i % p.w) * s, oy + Math.floor(i / p.w) * s, s + 0.5, s + 0.5); }
    x.fillStyle = '#2a2433'; x.font = '13px sans-serif'; x.textAlign = 'center';
    x.fillText(`${p.date || ''} ${p.name}`.trim(), (k % cols) * cell + cell / 2, oy + cell - 2);
  });
  return c.toBuffer('image/png');
}

// Tidies a picture drawn by a general image model (not a true pixel grid): merges colours too
// close to tell apart, keeps the tier's colour count, and repaints single stray squares with the
// colour around them. True pixel art (Retro Diffusion) skips this: its single squares are meant.
function clean(p, { minDE = 12, maxColours = 30, rounds = 2 } = {}) {
  const n = p.w * p.h, cells = Array.from(p.d, (c) => parseInt(c, 36));
  const labs = p.pal.map(([hx]) => lab(...rgbOf(hx)));
  const count = () => { const c = p.pal.map(() => 0); cells.forEach((v) => c[v]++); return c; };
  const live = () => count().map((c, i) => [c, i]).filter(([c]) => c > 0);
  const nearest = (v, alive) => alive.filter((u) => u !== v).sort((a, b) => d2(labs[v], labs[a]) - d2(labs[v], labs[b]))[0];
  for (let guard = 0; guard < 100; guard++) {
    const c = count(), alive = live().map(([, i]) => i);
    let victim = -1;
    // the smaller of the closest pair under minDE, else the smallest colour while there are too many
    let best = Infinity;
    for (const a of alive) for (const b of alive) if (a < b) { const e = Math.sqrt(d2(labs[a], labs[b])); if (e < minDE && e < best) { best = e; victim = c[a] < c[b] ? a : b; } }
    if (victim < 0 && alive.length > maxColours) victim = alive.sort((a, b) => c[a] - c[b])[0];
    if (victim < 0) break;
    const to = nearest(victim, alive);
    for (let i = 0; i < n; i++) if (cells[i] === victim) cells[i] = to;
  }
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < n; i++) {
      const x = i % p.w, y = (i - x) / p.w, nb = [];
      if (x > 0) nb.push(cells[i - 1]); if (x < p.w - 1) nb.push(cells[i + 1]); if (y > 0) nb.push(cells[i - p.w]); if (y < p.h - 1) nb.push(cells[i + p.w]);
      if (nb.includes(cells[i])) continue; // not alone
      const tally = new Map(); nb.forEach((v) => tally.set(v, (tally.get(v) || 0) + 1));
      cells[i] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
  }
  const c = count(), order = c.map((k, i) => [k, i]).filter(([k]) => k > 0).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
  const remap = new Map(order.map((v, k) => [v, k]));
  return { ...p, pal: order.map((v) => p.pal[v]), d: cells.map((v) => remap.get(v).toString(36)).join('') };
}

// The subject's box in squares: everything that isn't the background colour of the outer ring.
function subjectBox(p) {
  const cells = Array.from(p.d, (c) => parseInt(c, 36)), ring = new Map();
  const add = (v) => ring.set(v, (ring.get(v) || 0) + 1);
  for (let x = 0; x < p.w; x++) { add(cells[x]); add(cells[(p.h - 1) * p.w + x]); }
  for (let y = 1; y < p.h - 1; y++) { add(cells[y * p.w]); add(cells[y * p.w + p.w - 1]); }
  const bg = [...ring.entries()].sort((a, b) => b[1] - a[1])[0][0];
  let x0 = p.w, y0 = p.h, x1 = -1, y1 = -1;
  cells.forEach((v, i) => { if (v === bg) return; const x = i % p.w, y = (i - x) / p.w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
  return x1 < 0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const dayAfter = (d, n = 1) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
module.exports = { clean, subjectBox, ROOT, DIR, PREVIEWS, IDEAS, RETIRED, TIERS, hashPicture, picOnly, loadContent, loadRetired, metrics, gate, render, contactSheet, dayAfter };
