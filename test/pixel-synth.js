// Makes fake "generator pixel art" from known grids (uneven pixel sizes, blur, noise, a margin),
// runs the pixel converter on it and checks the grid and colours come back.
const { createCanvas } = require('/tmp/jsd/node_modules/@napi-rs/canvas');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const src = fs.readFileSync(path.join(__dirname, '../src/images.js'), 'utf8');
const IMGS = eval(src.replace('const TM_IMAGES =', '(') .replace(/;\s*$/, ')'));
function rnd(s) { return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function make(p, size, jitter, blur, noise, margin, file, seed) {
  const r = rnd(seed), c = createCanvas(size, size), x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, size, size);
  const inner = size - margin * 2, bx = [margin], by = [margin];
  // drift: pixel size changes slowly across the image, as generators do
  const warp = (t) => t + (p.drift ? 0.1 : 0) * Math.sin(t * Math.PI * 2) / (Math.PI * 2); // pixel size varies by up to 10%
  for (let i = 1; i < p.w; i++) bx.push(Math.round(margin + warp(i / p.w) * inner + (r() - 0.5) * 2 * jitter));
  for (let i = 1; i < p.h; i++) by.push(Math.round(margin + warp(i / p.h) * inner + (r() - 0.5) * 2 * jitter));
  bx.push(margin + inner); by.push(margin + inner);
  for (let ty = 0; ty < p.h; ty++) for (let tx = 0; tx < p.w; tx++) { x.fillStyle = p.pal[parseInt(p.d[ty * p.w + tx], 36)][0]; x.fillRect(bx[tx], by[ty], bx[tx + 1] - bx[tx], by[ty + 1] - by[ty]); }
  let out = c;
  if (blur) { const c2 = createCanvas(size, size), x2 = c2.getContext('2d'); x2.filter = `blur(${blur}px)`; x2.drawImage(c, 0, 0); out = c2; }
  if (noise) { const ox = out.getContext('2d'), d = ox.getImageData(0, 0, size, size); for (let i = 0; i < d.data.length; i += 4) for (let k = 0; k < 3; k++) d.data[i + k] = Math.max(0, Math.min(255, d.data[i + k] + (r() - 0.5) * 2 * noise)); ox.putImageData(d, 0, 0); }
  fs.writeFileSync(file, out.toBuffer('image/png'));
}
const hexLab = (h) => h; // compare in RGB distance for simplicity
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const cases = [
  { pic: IMGS[0], size: 1254, jitter: 3, blur: 1.2, noise: 6, margin: 0 },   // 60x60
  { pic: IMGS[0], size: 1024, jitter: 2, blur: 0.8, noise: 4, margin: 0 },
  { pic: IMGS[1], size: 1254, jitter: 2, blur: 0.8, noise: 4, margin: 0 },   // 88x88
];
// a 64x64 made from the 88 picture (nearest), the size Doug will ask for
{ const p = IMGS[1], w = 64, d = []; for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) d.push(p.d[Math.floor((y * p.h) / w) * p.w + Math.floor((x * p.w) / w)]); cases.push({ pic: { ...p, w, h: w, d: d.join('') }, size: 1254, jitter: 4, blur: 1.5, noise: 8, margin: 0 }); cases.push({ pic: { ...p, w, h: w, d: d.join('') }, size: 1024, jitter: 3, blur: 1, noise: 5, margin: 0 }); }
{ const p = cases[3].pic; cases.push({ pic: p, size: 1254, jitter: 5, blur: 2, noise: 10, margin: 40 }); cases.push({ pic: { ...p, drift: true }, size: 1254, jitter: 3, blur: 1.2, noise: 6, margin: 0 }); cases.push({ pic: { ...p, drift: true }, size: 1024, jitter: 2, blur: 1, noise: 6, margin: 25 }); }
let fail = 0;
cases.forEach((cs, n) => {
  const file = `/tmp/pxtest/case${n}.png`;
  make(cs.pic, cs.size, cs.jitter, cs.blur, cs.noise, cs.margin, file, 11 + n);
  fs.writeFileSync('/tmp/pxtest/list.json', JSON.stringify([{ id: 'case' + n, name: 'case', src: file, tier: 3, mode: 'pixel', k: 30 }]));
  const outp = execFileSync('node', [path.join(__dirname, '../tools/convert.js'), '--list', '/tmp/pxtest/list.json', '--json', `/tmp/pxtest/out${n}.json`]).toString();
  const got = JSON.parse(fs.readFileSync(`/tmp/pxtest/out${n}.json`, 'utf8'))[0];
  let match = 0;
  if (got.w === cs.pic.w && got.h === cs.pic.h) for (let i = 0; i < got.w * got.h; i++) { const a = rgb(got.pal[parseInt(got.d[i], 36)][0]), b = rgb(cs.pic.pal[parseInt(cs.pic.d[i], 36)][0]); if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 30) match++; }
  const pct = (100 * match) / (cs.pic.w * cs.pic.h);
  const ok = got.w === cs.pic.w && got.h === cs.pic.h && pct > 97;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} case${n}: ${cs.size}px, true ${cs.pic.w}x${cs.pic.h}, found ${got.w}x${got.h}, ${pct.toFixed(1)}% cells right, ${got.pal.length} colours (true ${cs.pic.pal.length})`);
});
console.log(fail ? fail + ' FAILED' : 'ALL PASSED');
