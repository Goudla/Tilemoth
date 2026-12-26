// Fills the picture schedule ahead: for every empty date up to --days ahead it takes the next idea
// for that day's size, draws a few candidates, converts each to squares, runs the quality gate and
// keeps the best one that passes. Nothing is published here: the pictures go into
// content/pictures/ on a branch, and a person (or Claude) looks at every one before merging.
//
//   node tools/pipeline/generate.js --source workers --days 14 --api https://tilemoth-2vd.pages.dev
//   options: --start YYYY-MM-DD  --max N (pictures this run)  --candidates N  --report file.md
//
// The week: one picture a day (the day's picture of the day, kept easy), plus a Masterpiece on
// Sundays, so 8 a week as the rewards plan sets out.
const fs = require('fs'), path = require('path');
const L = require('./lib.js');
const sources = require('./sources.js');
const { convertPixel } = require('../convert.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SOURCE = arg('source', 'workers'), DAYS = +arg('days', 14), MAX = +arg('max', 8), TRIES = +arg('candidates', 2);
const API = arg('api', process.env.TM_API || 'https://tilemoth-2vd.pages.dev');
const REPORT = arg('report', null);
// A date opens once it begins in UTC+14 (server/content.js), and an open picture can't change, so
// the schedule starts the day after the next one to open: a day for review at the least.
const opening = new Date(Date.now() + 14 * 3600e3).toISOString().slice(0, 10);
const seedOf = (s) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 1e9;
// Two a day: a Quick one everyone gets (the picture of the day), and a bigger one that steps up
// through the week, Sunday 0 .. Saturday 6: Getting good Mon, Wed, Fri; Big Tue, Thu, Sat; a
// Masterpiece on Sunday. Library sets (tools/pipeline/library.js) also fill the bigger slots.
const BIG_TIER = [3, 1, 2, 1, 2, 1, 2];
const GRID = [32, 48, 64, 80];

function slots(existing) {
  const taken = new Set(existing.map((p) => `${p.date}:${p.tier === 0 ? 'q' : 'b'}`));
  const out = [];
  let d = arg('start', L.dayAfter(opening, 2));
  for (let i = 0; i < DAYS; i++, d = L.dayAfter(d)) {
    const wd = new Date(d + 'T00:00:00Z').getUTCDay();
    if (!taken.has(d + ':q')) out.push({ date: d, tier: 0 });
    if (!taken.has(d + ':b')) out.push({ date: d, tier: BIG_TIER[wd] });
  }
  return out;
}

async function candidate(idea, seed) {
  // the free model sometimes times out under load: one more try before giving up on this drawing
  const img = await sources[SOURCE](idea, seed, { api: API }).catch((e) => (/timeout|429|503/i.test(e.message) ? sources[SOURCE](idea, seed, { api: API }) : Promise.reject(e)));
  const t = L.TIERS[idea.tier];
  const base = { id: idea.id, name: idea.name, tier: idea.tier, buffer: img.bytes, k: t.colours[1], mergeDE: 7, minDE: 8, minColour: 3 };
  let p;
  // a native grid (Retro Diffusion) is read square by square; anything else, try to find its grid,
  // and fall back to the size the idea asked for
  if (img.nativeGrid) p = await convertPixel({ ...base, grid: idea.grid });
  else {
    // an inbox image may be real pixel art with its own grid; a model's drawing is read at the idea's size
    if (SOURCE === 'inbox') { try { p = await convertPixel(base); } catch (e) { p = null; } }
    const side = p && Math.max(p.w, p.h);
    // trim: false keeps the background border, which the gate reads to tell a framed subject from a cut-off one
    if (!p || side < t.size[0] || side > t.size[1]) {
      const read = { ...base, grid: idea.grid, k: t.colours[1] + 8, trim: false };
      p = await convertPixel(read);
      // models often draw a small subject in a big empty frame: read again around the subject, with a
      // little margin, so it fills the picture at the idea's size
      const box = idea.tier <= 1 && L.subjectBox(p);
      if (box && (box.w < p.w * 0.8 && box.h < p.h * 0.8)) {
        const m = Math.max(box.w, box.h) * 0.12, side2 = Math.max(box.w, box.h) + 2 * m;
        const cx = box.x0 + box.w / 2, cy = box.y0 + box.h / 2;
        const f = (v, n) => Math.max(0, Math.min(1, v / n));
        const crop = [f(cx - side2 / 2, p.w), f(cy - side2 / 2, p.h), f(cx + side2 / 2, p.w), f(cy + side2 / 2, p.h)];
        p = await convertPixel({ ...read, crop });
      }
    }
    p = L.clean(p, { maxColours: t.colours[1] });
  }
  const pic = { ...p }; delete pic.counts; // counts is the converter's own report, not picture data
  return { pic: { ...pic, source: SOURCE, prompt: img.prompt, seed }, raw: img.bytes };
}
// lower is better: fewer warnings, less speckle, closer to the tier's time target
const score = (g, t) => g.warnings.length + g.m.hotspot / 20 + g.m.smallShare + Math.abs(g.m.minutes - (t.minutes[0] + t.minutes[1]) / 2) / t.minutes[1];

(async () => {
  const existing = L.loadContent();
  const ideas = JSON.parse(fs.readFileSync(L.IDEAS, 'utf8'));
  const usedIds = new Set(existing.map((p) => p.id).concat(L.loadRetired()));
  const todo = slots(existing).slice(0, MAX);
  const made = [], failed = [];
  let sourceErrors = 0, gateTries = 0, outOfAllowance = false;
  fs.mkdirSync(L.DIR, { recursive: true }); fs.mkdirSync(L.PREVIEWS, { recursive: true });
  for (const slot of todo) {
    if (outOfAllowance) { failed.push({ slot, why: "today's free drawing allowance is used up; the next run fills it" }); continue; }
    // up to two ideas per date, so one idea the source can't draw doesn't leave the day empty
    let done = false;
    for (let attempt = 0; attempt < 2 && !done; attempt++) {
      const idea = ideas.find((i) => !i.used && !usedIds.has(i.id) && (i.tries || 0) < 3 && i.tier === slot.tier);
      if (!idea) { failed.push({ slot, why: `no unused idea for tier ${slot.tier}; add some to content/ideas.json` }); break; }
      idea.grid = idea.grid || GRID[idea.tier];
      usedIds.add(idea.id);
      const results = [];
      for (let k = 0; k < TRIES; k++) {
        // a new seed every day, so a retry draws new pictures rather than the same ones again
        const seed = seedOf(`${idea.id}:${opening}:${k}`);
        try { const c = await candidate(idea, seed); results.push({ ...c, g: L.gate(c.pic) }); }
        catch (e) {
          // the day's drawing budget (kept inside Workers AI's free 10,000 neurons) is spent: stop, the next run carries on
          if (/daily drawing budget|daily free allocation|4006/.test(e.message)) { outOfAllowance = true; break; }
          results.push({ error: e.message }); sourceErrors++;
        }
      }
      gateTries += results.filter((r) => r.g).length;
      // --keep-rejects (the pull request trial): previews of what the gate turned down, to judge it by eye
      if (process.argv.includes('--keep-rejects')) {
        fs.mkdirSync('/tmp/rejects', { recursive: true });
        results.forEach((r, k) => { if (r.g && !r.g.ok) fs.writeFileSync(`/tmp/rejects/${idea.id}-${k}.png`, L.render(r.pic, { scale: Math.max(4, Math.round(320 / r.pic.w)) })); });
      }
      if (outOfAllowance && !results.length) { usedIds.delete(idea.id); failed.push({ slot, why: "today's free drawing allowance is used up; the next run fills it" }); break; }
      const passing = results.filter((r) => r.g && r.g.ok).sort((a, b) => score(a.g, L.TIERS[idea.tier]) - score(b.g, L.TIERS[idea.tier]));
      if (!passing.length) {
        // failed drawings count against the idea; a source that drew nothing (no file, no key) doesn't
        if (results.some((r) => r.g)) idea.tries = (idea.tries || 0) + 1;
        failed.push({ slot, idea: idea.id, why: results.map((r) => r.error || r.g.errors.join('; ')).join(' | ') });
        continue;
      }
      const best = passing[0], pic = { ...best.pic, date: slot.date };
      fs.writeFileSync(path.join(L.DIR, pic.id + '.json'), JSON.stringify(pic) + '\n');
      fs.writeFileSync(path.join(L.PREVIEWS, pic.id + '.png'), L.render(pic, { scale: Math.max(4, Math.round(400 / pic.w)) }));
      idea.used = pic.date;
      made.push({ pic, g: best.g });
      done = true;
    }
  }
  fs.writeFileSync(L.IDEAS, JSON.stringify(ideas, null, 2) + '\n');
  if (made.length) fs.writeFileSync('/tmp/pictures-sheet.png', L.contactSheet(made.map((x) => x.pic)));
  const lines = [
    `${made.length} new picture${made.length === 1 ? '' : 's'} from ${SOURCE}, ${failed.length} slot${failed.length === 1 ? '' : 's'} not filled.`,
    '',
    '| Date | Picture | Size | Colours | Minutes | Tiny patches | Notes |',
    '|---|---|---|---|---|---|---|',
    ...made.map(({ pic, g }) => `| ${pic.date} | ${pic.name} (\`${pic.id}\`, ${L.TIERS[pic.tier].name}) | ${pic.w}x${pic.h} | ${g.m.colours} | ${g.m.minutes.toFixed(0)} | ${Math.round(g.m.smallShare * 100)}% | ${g.warnings.join('; ') || 'ok'} |`),
    ...(failed.length ? ['', 'Not filled:', ...failed.map((f) => `- ${f.slot.date} (${L.TIERS[f.slot.tier].name})${f.idea ? ' `' + f.idea + '`' : ''}: ${f.why}`)] : []),
  ];
  if (REPORT) fs.writeFileSync(REPORT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  // --strict (the pull request trial): fail when the source itself broke, not when the gate said no
  if (process.argv.includes('--strict') && !made.length && sourceErrors && !gateTries && !outOfAllowance) { console.error('the source drew nothing'); process.exit(1); }
  // nothing new is not a failure; the workflow just opens no pull request
})().catch((e) => { console.error(e); process.exit(1); });
