// Serves site/ like Cloudflare Pages does, for the end-to-end tests.
// POST /__bump makes sw.js look like a new deploy, so the update banner can be tested.
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'site'), port = +process.env.PORT || 4173;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let bump = 0;
function feed(url, res) {
  const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'feed.json'), 'utf8'));
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-cache' }); res.end(JSON.stringify(body)); };
  if (url.pathname === '/api/feed') return send(200, { v: 1, pictures: list.map(({ p, date, hash }) => ({ id: p.id, name: p.name, tier: p.tier, date, hash, w: p.w, h: p.h })), retired: [] });
  const hit = list.find(({ p, hash }) => url.pathname === '/api/pic/' + p.id && url.searchParams.get('h') === hash);
  return hit ? send(200, hit.p) : send(404, { error: 'not found' });
}
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__bump') { bump++; res.end('ok'); return; }
  // a test that sets the cookie e2e-feed=1 gets published pictures from e2e/fixtures/feed.json;
  // everyone else gets no backend, as before (more reliable than page.route in WebKit)
  if (url.pathname.startsWith('/api/') && /(^|; )e2e-feed=1/.test(req.headers.cookie || '')) return feed(url, res);
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  if (p === '/privacy') p = '/privacy.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); res.end('not found'); return; }
  let body = fs.readFileSync(f);
  if (p === '/sw.js' && bump) body = Buffer.concat([body, Buffer.from(`\n// deploy ${bump}\n`)]);
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  res.end(body);
}).listen(port, () => console.log('serving site/ on', port));
