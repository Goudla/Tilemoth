// Tilemoth picture rasteriser: layered shapes (in cell units) -> grid of palette keys.
// Deterministic: 4x4 sub-samples per cell, majority vote, then a cleanup pass.
const TM_SS = 4;

function tmRaster(pic) {
  const W = pic.w, H = pic.h, SW = W * TM_SS, SH = H * TM_SS;
  const sub = new Array(SW * SH).fill(' ');
  const keep = new Set();

  const inPoly = (pts, x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const segDist = (x, y, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    let t = l ? ((x - ax) * dx + (y - ay) * dy) / l : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + t * dx - x, py = ay + t * dy - y;
    return Math.sqrt(px * px + py * py);
  };

  // Each shape: [type, key, ...args, opts?]; opts {m:1 mirror, on:'k' only over key}
  const tests = {
    rect: (a) => (x, y) => x >= a[0] && x < a[0] + a[2] && y >= a[1] && y < a[1] + a[3],
    rrect: (a) => (x, y) => {
      const [rx, ry, rw, rh, r] = a;
      if (x < rx || x >= rx + rw || y < ry || y >= ry + rh) return false;
      const cx = Math.min(Math.max(x, rx + r), rx + rw - r), cy = Math.min(Math.max(y, ry + r), ry + rh - r);
      return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
    },
    circle: (a) => (x, y) => (x - a[0]) ** 2 + (y - a[1]) ** 2 <= a[2] * a[2],
    ellipse: (a) => (x, y) => ((x - a[0]) / a[2]) ** 2 + ((y - a[1]) / a[3]) ** 2 <= 1,
    ring: (a) => (x, y) => { const d = Math.hypot(x - a[0], y - a[1]); return d >= a[2] && d <= a[3]; },
    poly: (a) => (x, y) => inPoly(a[0], x, y),
    // line: [x0,y0,x1,y1,...,width] polyline
    line: (a) => {
      const wd = a[a.length - 1] / 2, p = a.slice(0, -1);
      return (x, y) => { for (let i = 0; i + 3 < p.length; i += 2) if (segDist(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= wd) return true; return false; };
    },
  };

  const pxCells = [];
  for (const s of pic.shapes) {
    const type = s[0], key = s[1];
    let args = s.slice(2), opts = {};
    if (args.length && typeof args[args.length - 1] === 'object' && !Array.isArray(args[args.length - 1])) opts = args.pop();
    if (type === 'px') {
      const pts = args[0];
      for (let i = 0; i < pts.length; i += 2) {
        pxCells.push([pts[i], pts[i + 1], key]);
        if (opts.m) pxCells.push([W - 1 - pts[i], pts[i + 1], key]);
      }
      continue;
    }
    if (type === 'fill') { sub.fill(key); continue; }
    if (type === 'dots') {
      const [dx, dy, dw, dh, sx, sy] = args;
      for (let y = dy; y < dy + dh; y += sy) for (let x = dx; x < dx + dw; x += sx) pxCells.push([x, y, key, opts.on]);
      continue;
    }
    const t = tests[type](args);
    const test = opts.m ? (x, y) => t(x, y) || t(W - x, y) : t;
    for (let sy = 0; sy < SH; sy++) {
      const y = (sy + 0.5) / TM_SS;
      for (let sx = 0; sx < SW; sx++) {
        const i = sy * SW + sx;
        if (opts.on && !opts.on.includes(sub[i])) continue;
        if (test((sx + 0.5) / TM_SS, y)) sub[i] = key;
      }
    }
  }

  // majority vote per cell
  const grid = new Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const counts = {};
    let best = ' ', bestN = -1;
    for (let j = 0; j < TM_SS; j++) for (let i = 0; i < TM_SS; i++) {
      const k = sub[(cy * TM_SS + j) * SW + cx * TM_SS + i];
      counts[k] = (counts[k] || 0) + 1;
      // centre-weighted tie break: later wins only if strictly more
      if (counts[k] > bestN) { bestN = counts[k]; best = k; }
    }
    grid[cy * W + cx] = best;
  }
  for (const [x, y, k, on] of pxCells) {
    if (x >= 0 && y >= 0 && x < W && y < H && (!on || on.includes(grid[y * W + x]))) { grid[y * W + x] = k; keep.add(y * W + x); }
  }

  // cleanup: a lone cell with no 4-neighbour of its colour takes its most common neighbour colour
  if (!pic.noClean) {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < W * H; i++) {
        if (keep.has(i) || grid[i] === ' ') continue;
        const x = i % W, y = (i / W) | 0, k = grid[i];
        const nb = [];
        if (x > 0) nb.push(grid[i - 1]);
        if (x < W - 1) nb.push(grid[i + 1]);
        if (y > 0) nb.push(grid[i - W]);
        if (y < H - 1) nb.push(grid[i + W]);
        if (nb.includes(k)) continue;
        // keep diagonal-connected cells (lines) alive
        const dg = [];
        if (x > 0 && y > 0) dg.push(grid[i - W - 1]);
        if (x < W - 1 && y > 0) dg.push(grid[i - W + 1]);
        if (x > 0 && y < H - 1) dg.push(grid[i + W - 1]);
        if (x < W - 1 && y < H - 1) dg.push(grid[i + W + 1]);
        if (dg.includes(k)) continue;
        const c = {};
        let best = null, bn = 0;
        for (const n of nb) if (n !== ' ') { c[n] = (c[n] || 0) + 1; if (c[n] > bn) { bn = c[n]; best = n; } }
        if (best) grid[i] = best;
      }
    }
  }

  // palette: only keys used, numbered by cell count (largest first)
  const count = {};
  for (const k of grid) if (k !== ' ') count[k] = (count[k] || 0) + 1;
  const pal = pic.pal.filter((p) => count[p[0]]).sort((a, b) => count[b[0]] - count[a[0]]);
  const idx = {};
  pal.forEach((p, i) => (idx[p[0]] = i));
  const cells = new Int8Array(W * H);
  for (let i = 0; i < W * H; i++) cells[i] = grid[i] === ' ' ? -1 : idx[grid[i]];
  let hash = 0;
  for (let i = 0; i < cells.length; i++) hash = (hash * 31 + cells[i] + 2) >>> 0;
  return {
    id: pic.id, name: pic.name, tier: pic.tier, w: W, h: H, cells,
    colors: pal.map((p) => p[1]), names: pal.map((p) => p[2]),
    counts: pal.map((p) => count[p[0]]), hash: hash.toString(36),
    unused: pic.pal.filter((p) => !count[p[0]]).map((p) => p[0]),
  };
}
if (typeof module !== 'undefined') module.exports = { tmRaster };
