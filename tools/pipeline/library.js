// Library candidates from museum open-access collections: public-domain prints, paintings and
// drawings whose images the museum releases under CC0, turned into Big and Masterpiece pictures.
// It makes candidates only. A person looks at every one (contact sheets) and moves the good ones
// into content/pictures with tools/pipeline/accept.js; nothing here publishes.
//
//   node tools/pipeline/library.js [--sets content/library/sets.json] [--only "Set name"] [--out /tmp/library]
//
// Licence is read from each museum's own API, per object, never assumed:
//   aic  Art Institute of Chicago: is_public_domain true (its public-domain images are CC0)
//   cma  Cleveland Museum of Art: share_license_status "CC0"
//   met  The Met: isPublicDomain true (Open Access images are CC0)
//   commons  Wikimedia Commons photos: the file's own licence metadata is CC0 or public domain
// Titles and object types that don't suit a family app are skipped before download, and every
// picture still gets looked at by eye.
const fs = require('fs'), path = require('path');
const L = require('./lib.js');
const { convert } = require('../convert.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SETS = arg('sets', path.join(L.ROOT, 'content', 'library', 'sets.json'));
const OUT = arg('out', '/tmp/library');
const ONLY = arg('only', null);
const UA = { 'user-agent': 'Tilemoth picture library (open source colouring app)', 'AIC-User-Agent': 'Tilemoth picture library (open source colouring app)' };

// words in a title, object type or medium that rule a work out for a family colouring app
const AVOID = /\b(logo|brand|trademark|advert|nike|adidas|lego|disney|coca|pepsi|mcdonald|starbucks|nude|naked|bath(ing|ers)?|bather|venus|leda|battle|war|soldier|army|weapon|punishment|prison|police|sword|gun|rifle|cannon|rocket|missile|grenade|torpedo|anti-submarine|tank|bomb|mating|death|dead|dying|skull|skeleton|corpse|blood|murder|kill|execution|martyr|crucifixion|crucified|hell|demon|devil|ghost|massacre|torture|wound|hunt(ing|er|ers)?|slaughter|butcher|game piece|erotic|courtesan|lovers?|kiss|portrait|self-portrait|actor|actress|kabuki|beauty|beauties|geisha|wrestler|smok(ing|er)|tobacco|wine|beer|drunk|judith|holofernes|head of|saint|madonna|crucifix|people|person|man|woman|men|women|boy|girl|child|children|family|selfie)\b/i;
// object types that make a picture: prints, paintings, drawings, photos. Not fabrics, furniture or pots.
const KIND_OK = /(print|painting|drawing|watercolou?r|woodblock|woodcut|lithograph|etching|engraving|photograph|bitmap|jpeg|png)/i;
const KIND_NO = /(textile|fabric|furnish|furniture|sideboard|chair|ceramic|porcelain|vessel|vase|coin|medal|tile|panel|fragment|embroider|lace|quilt|sampler|jewel)/i;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url) {
  for (let t = 0; t < 5; t++) {
    const res = await fetch(url, { headers: UA });
    if (res.ok) return res.json();
    // busy or rate-limited: wait as long as the server asks, else longer each time
    if (res.status === 429 || res.status >= 500) { await wait(Math.max(+res.headers.get('retry-after') || 0, 5 * 2 ** t) * 1000); continue; }
    throw new Error(`${res.status} ${url}`);
  }
  throw new Error('gave up on ' + url);
}
async function getBytes(url) {
  let res = await fetch(url, { headers: UA });
  for (let t = 0; t < 3 && (res.status === 429 || res.status >= 500); t++) { await wait(Math.max(+res.headers.get('retry-after') || 0, 5 * 2 ** t) * 1000); res = await fetch(url, { headers: UA }); }
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

// each finder answers works: { museum, objectId, title, artist, date, objectUrl, imageUrl, licence, evidence }
const finders = {
  async aic(q, n) {
    const u = new URL('https://api.artic.edu/api/v1/artworks/search');
    u.searchParams.set('q', q);
    u.searchParams.set('query[term][is_public_domain]', 'true');
    u.searchParams.set('fields', 'id,title,artist_title,date_display,image_id,is_public_domain,classification_title,medium_display');
    u.searchParams.set('limit', String(Math.min(100, n)));
    const j = await getJSON(u.href);
    return (j.data || []).filter((a) => a.is_public_domain === true && a.image_id).map((a) => ({
      museum: 'Art Institute of Chicago', objectId: String(a.id), title: a.title, artist: a.artist_title || '', date: a.date_display || '',
      kind: [a.classification_title, a.medium_display].filter(Boolean).join(', '),
      objectUrl: `https://www.artic.edu/artworks/${a.id}`, imageUrl: `https://www.artic.edu/iiif/2/${a.image_id}/full/843,/0/default.jpg`,
      licence: 'CC0', evidence: 'is_public_domain: true',
    }));
  },
  async cma(q, n) {
    const u = new URL('https://openaccess-api.clevelandart.org/api/artworks/');
    u.searchParams.set('q', q); u.searchParams.set('cc0', '1'); u.searchParams.set('has_image', '1'); u.searchParams.set('limit', String(Math.min(100, n)));
    const j = await getJSON(u.href);
    return (j.data || []).filter((a) => a.share_license_status === 'CC0' && a.images && a.images.web).map((a) => ({
      museum: 'Cleveland Museum of Art', objectId: String(a.id), title: a.title, artist: (a.creators && a.creators[0] && a.creators[0].description) || '', date: a.creation_date || '',
      kind: [a.type, a.technique].filter(Boolean).join(', '),
      objectUrl: a.url, imageUrl: a.images.web.url, licence: 'CC0', evidence: 'share_license_status: CC0',
    }));
  },
  async met(q, n) {
    const s = await getJSON(`https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&q=${encodeURIComponent(q)}`);
    const out = [];
    for (const id of (s.objectIDs || []).slice(0, n * 2)) {
      if (out.length >= n) break;
      const o = await getJSON(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`).catch(() => null);
      if (!o || o.isPublicDomain !== true || !o.primaryImageSmall) continue;
      out.push({
        museum: 'The Metropolitan Museum of Art', objectId: String(o.objectID), title: o.title, artist: o.artistDisplayName || '', date: o.objectDate || '',
        kind: [o.classification, o.medium].filter(Boolean).join(', '),
        objectUrl: o.objectURL, imageUrl: o.primaryImageSmall, licence: 'CC0', evidence: 'isPublicDomain: true',
      });
      await wait(50);
    }
    return out;
  },
};

finders.commons = async function commons(q, n) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  const p = { action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrsearch: `${q} incategory:CC-zero filetype:bitmap`, gsrlimit: String(Math.min(50, n * 2)), prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: '900' };
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  const j = await getJSON(u.href);
  const out = [];
  for (const pg of Object.values((j.query && j.query.pages) || {})) {
    const ii = pg.imageinfo && pg.imageinfo[0]; if (!ii || !ii.thumburl) continue;
    const md = ii.extmetadata || {}, lic = ((md.License && md.License.value) || '').toLowerCase();
    // only files whose own licence field says CC0 or public domain
    if (!/^(cc0|pd|public domain|pd-[a-z0-9-]+)$/.test(lic) && !/^cc0/.test(lic)) continue;
    if (ii.width < 600 || ii.height < 600) continue;
    const strip = (h) => String(h || '').replace(/<[^>]*>/g, '').trim();
    const title = strip(md.ObjectName && md.ObjectName.value) || pg.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '');
    out.push({
      museum: 'Wikimedia Commons', objectId: String(pg.pageid), title, artist: strip(md.Artist && md.Artist.value).slice(0, 120), date: strip(md.DateTimeOriginal && md.DateTimeOriginal.value).slice(0, 40),
      kind: 'photograph ' + (ii.mime || ''), desc: strip(md.ImageDescription && md.ImageDescription.value).slice(0, 300),
      objectUrl: ii.descriptionurl, imageUrl: ii.thumburl, licence: lic.startsWith('cc0') ? 'CC0' : 'Public domain', evidence: 'License: ' + lic,
    });
    if (out.length >= n) break;
  }
  return out;
};

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
// short names for the app: the title without dates, series numbers or brackets, at most 40 characters
function niceName(title) {
  let t = String(title).replace(/\(.*?\)|\[.*?\]/g, '').replace(/,?\s*from the series.*$/i, '').replace(/^No\.\s*\d+[,:]?\s*/i, '').replace(/\s+/g, ' ').trim();
  if (t.length > 40) t = t.slice(0, 40).replace(/\s+\S*$/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// central crop to at most 5:4 either way, so a tall scroll or a long panorama fits a phone
// also trims an inset all round, which takes off a print's paper margin and the museum's border
function cropFor(w, h, inset = 0) {
  let [x0, y0, x1, y1] = [inset, inset, 1 - inset, 1 - inset];
  const r = (w * (x1 - x0)) / (h * (y1 - y0));
  if (r > 1.25) { const f = 1.25 / r, cx = (x0 + x1) / 2, hw = ((x1 - x0) * f) / 2; x0 = cx - hw; x1 = cx + hw; }
  if (r < 0.8) { const f = r / 0.8, cy = (y0 + y1) / 2, hh = ((y1 - y0) * f) / 2; y0 = cy - hh; y1 = cy + hh; }
  return [x0, y0, x1, y1];
}

(async () => {
  const sets = JSON.parse(fs.readFileSync(SETS, 'utf8')).filter((s) => !ONLY || s.set === ONLY);
  const { loadImage } = require('@napi-rs/canvas');
  fs.mkdirSync(OUT, { recursive: true });
  const taken = new Set(L.loadContent().map((p) => p.credit && p.credit.objectUrl).filter(Boolean));
  const summary = [];
  for (const set of sets) {
    const dir = path.join(OUT, slug(set.set)); fs.mkdirSync(dir, { recursive: true });
    const t = L.TIERS[set.tier], made = [], skipped = [];
    const seen = new Set();
    for (const { museum, q } of set.queries) {
      let works = [];
      await wait(2000); // searches spaced out too, so no service sees a burst
      try { works = await finders[museum](q, set.per || 24); } catch (e) { skipped.push(`${museum} "${q}": ${e.message}`); continue; }
      let fromThis = 0; // a few per search, so a set isn't eight photos of the same animal
      for (const w of works) {
        if (made.length >= (set.candidates || 24) || fromThis >= (set.perQuery || 3)) break;
        if (seen.has(w.objectUrl) || taken.has(w.objectUrl)) continue; seen.add(w.objectUrl);
        if (AVOID.test(`${w.title} ${w.kind} ${w.desc || ''}`) || !KIND_OK.test(w.kind) || KIND_NO.test(`${w.title} ${w.kind}`)) { skipped.push(`${w.title}: skipped by its title or type`); continue; }
        try {
          const bytes = await getBytes(w.imageUrl);
          const img = await loadImage(bytes);
          const id = slug(niceName(w.title)) + '-' + slug(w.museum.split(' ').map((x) => x[0]).join('')) + w.objectId;
          const def = { id, name: niceName(w.title), tier: set.tier, buffer: bytes, side: set.grid, k: t.colours[1], crop: cropFor(img.width, img.height, set.inset ?? (w.museum === 'Wikimedia Commons' ? 0 : 0.05)),
            outlineL: set.outlineL ?? 10, minPatch: set.minPatch ?? 3, mergeDE: set.mergeDE ?? 6, minDE: set.minDE ?? 8, minColour: set.minColour ?? 6, chroma: set.chroma ?? 1.25 };
          // a set can list smaller sizes to fall back to: a single subject on a plain background is
          // often too quick for a Big picture but right for Getting good
          let p, g;
          for (const [tier, side] of [[set.tier, set.grid]].concat(set.fallback || [])) {
            const tt = L.TIERS[tier];
            p = await convert({ ...def, tier, side, k: tt.colours[1] }); delete p.counts;
            p = { ...L.clean(p, { maxColours: tt.colours[1] }), source: 'library' };
            g = L.gate(p);
            if (g.ok) break;
          }
          const credit = { title: w.title, artist: w.artist, date: w.date, museum: w.museum, objectUrl: w.objectUrl, imageUrl: w.imageUrl, licence: w.licence, licenceEvidence: w.evidence };
          const rec = { ...p, set: set.set, source: 'library', credit, gate: { ok: g.ok, errors: g.errors, warnings: g.warnings, minutes: g.m && Math.round(g.m.minutes) } };
          fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(rec) + '\n');
          fs.writeFileSync(path.join(dir, id + '.png'), L.render(p, { scale: Math.max(3, Math.round(360 / p.w)) }));
          made.push({ rec, ok: g.ok }); fromThis++;
        } catch (e) { skipped.push(`${w.title}: ${e.message}`); }
        await wait(1000); // the museums ask for about one request a second
      }
    }
    const good = made.filter((m) => m.ok).map((m) => m.rec);
    for (let i = 0; i < good.length; i += 12) fs.writeFileSync(path.join(dir, `_sheet-${i / 12 + 1}.png`), L.contactSheet(good.slice(i, i + 12).map(L.picOnly), 200));
    summary.push(`## ${set.set} (${L.TIERS[set.tier].name}, ${set.grid} across)\n${good.length} passed the gate of ${made.length} converted.\n` +
      made.filter((m) => !m.ok).map((m) => `- ${m.rec.name}: ${m.rec.gate.errors.join('; ')}`).join('\n') + '\n' + skipped.map((s) => `- ${s}`).join('\n'));
    console.log(`${set.set}: ${good.length} of ${made.length} passed`);
  }
  fs.writeFileSync(path.join(OUT, 'README.md'), '# Library candidates\n\n' + summary.join('\n\n') + '\n');
})().catch((e) => { console.error(e); process.exit(1); });
