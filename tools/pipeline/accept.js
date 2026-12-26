// Moves library candidates that passed review into the schedule.
//   node tools/pipeline/accept.js --from <candidates dir> --date YYYY-MM-DD id[=Name] [id[=Name] ...]
// A name after = replaces the title taken from the source (photo file names are often messy).
// Each picture keeps its credit (museum, object page, licence and the API field that showed it)
// and is dated so it opens on --date. It must still pass the gate here, and its id must be new.
const fs = require('fs'), path = require('path');
const L = require('./lib.js');

const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf('--' + k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const from = opt('from'), date = opt('date');
if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !args.length) { console.error('usage: accept.js --from DIR --date YYYY-MM-DD id [id ...]'); process.exit(1); }
const files = {}; (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.json')) files[f.slice(0, -5)] = p; } })(from);
const have = new Set(L.loadContent().map((p) => p.id).concat(L.loadRetired()));
fs.mkdirSync(L.DIR, { recursive: true }); fs.mkdirSync(L.PREVIEWS, { recursive: true });
let bad = 0;
for (const arg of args) {
  const [id, rename] = arg.split('=');
  if (!files[id]) { console.error(`${id}: not among the candidates`); bad++; continue; }
  if (have.has(id)) { console.error(`${id}: already in the schedule or retired`); bad++; continue; }
  const c = JSON.parse(fs.readFileSync(files[id], 'utf8'));
  if (rename) c.name = rename.trim().slice(0, 40);
  const g = L.gate(c);
  if (!g.ok) { console.error(`${id}: fails the gate: ${g.errors.join('; ')}`); bad++; continue; }
  if (!c.credit || c.credit.licence !== 'CC0' || !c.credit.objectUrl) { console.error(`${id}: no CC0 credit recorded`); bad++; continue; }
  const pic = { ...L.picOnly(c), set: c.set, source: 'library', credit: c.credit, date };
  fs.writeFileSync(path.join(L.DIR, id + '.json'), JSON.stringify(pic) + '\n');
  fs.writeFileSync(path.join(L.PREVIEWS, id + '.png'), L.render(pic, { scale: Math.max(3, Math.round(400 / pic.w)) }));
  console.log(`${id}: ${pic.name} (${L.TIERS[pic.tier].name}), opens ${date}`);
}
process.exit(bad ? 1 : 0);
