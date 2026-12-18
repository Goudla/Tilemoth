// Renders all pictures to a contact-sheet PNG for review. Usage: node preview.js out.png [ids...]
const zlib = require('zlib'), fs = require('fs'), path = require('path');
const { tmRaster } = require(path.resolve(__dirname, '../src/raster.js'));
const { TM_PICTURES } = require(path.resolve(__dirname, '../src/pictures.js'));
const out = process.argv[2], only = process.argv.slice(3);
const pics = TM_PICTURES.filter(p => !only.length || only.includes(p.id)).map(tmRaster);
const S = 10, pad = 12, cols = 4;
const cw = 36 * S + pad, ch = 36 * S + pad;
const rows = Math.ceil(pics.length / cols);
const W = cols * cw + pad, H = rows * ch + pad;
const img = Buffer.alloc(W * H * 3, 255);
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
pics.forEach((p, n) => {
  const ox = pad + (n % cols) * cw, oy = pad + Math.floor(n / cols) * ch;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const c = p.cells[y * p.w + x];
    const rgb = c < 0 ? [235, 235, 235] : hex(p.colors[c]);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const g = (i === 0 || j === 0) ? 0.93 : 1;
      const o = ((oy + y * S + j) * W + ox + x * S + i) * 3;
      img[o] = rgb[0] * g; img[o + 1] = rgb[1] * g; img[o + 2] = rgb[2] * g;
    }
  }
  console.log(p.id, `${p.w}x${p.h}`, 'colours', p.colors.length, 'counts', p.counts.join(','), p.unused.length ? 'UNUSED ' + p.unused.join('') : '');
});
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; img.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3); }
const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
