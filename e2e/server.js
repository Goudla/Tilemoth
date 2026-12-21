// Serves site/ like Cloudflare Pages does, for the end-to-end tests.
// POST /__bump makes sw.js look like a new deploy, so the update banner can be tested.
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'site'), port = +process.env.PORT || 4173;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let bump = 0;
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__bump') { bump++; res.end('ok'); return; }
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  if (p === '/privacy') p = '/privacy.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); res.end('not found'); return; }
  let body = fs.readFileSync(f);
  if (p === '/sw.js' && bump) body = Buffer.concat([body, Buffer.from(`\n// deploy ${bump}\n`)]);
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  res.end(body);
}).listen(port, () => console.log('serving site/ on', port));
