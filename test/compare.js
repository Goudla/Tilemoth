// Side by side: source image and converted picture. node test/compare.js <src> <converted.json> <out.png> [x0 y0 w] (fractions)
const { createCanvas, loadImage } = require('/tmp/jsd/node_modules/@napi-rs/canvas'); const fs = require('fs');
(async () => {
  const [srcF, jsonF, outF, a = 0, b = 0, cw = 1] = process.argv.slice(2);
  const src = await loadImage(srcF), p = JSON.parse(fs.readFileSync(jsonF))[0];
  const S = 620, c = createCanvas(S * 2 + 16, S), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S * 2 + 16, S);
  x.drawImage(src, +a * src.width, +b * src.height, +cw * src.width, +cw * src.height, 0, 0, S, S);
  x.save(); x.beginPath(); x.rect(S + 16, 0, S, S); x.clip();
  const T = S / (+cw * p.w);
  for (let i = 0; i < p.w * p.h; i++) { const tx = i % p.w, ty = (i - tx) / p.w; const X = (tx - +a * p.w) * T, Y = (ty - +b * p.h) * T; if (X < -T || Y < -T || X > S || Y > S) continue; x.fillStyle = p.pal[parseInt(p.d[i], 36)][0]; x.fillRect(S + 16 + X, Y, Math.ceil(T), Math.ceil(T)); }
  x.restore(); fs.writeFileSync(outF, c.toBuffer('image/png'));
})();
