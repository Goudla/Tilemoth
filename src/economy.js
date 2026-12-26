// Moondust: what you earn by colouring and spend on Fills, Finds, Brush, Bomb, Lantern, Wand and moth companions.
// Pure rules over a per-player wallet; the app supplies storage and the date. No money ever buys any of it.
const TM_ECO = (() => {
  // Effort is a tap that fills a patch, or a square painted by hand. Squares a power-up showed or painted
  // (Find, Brush, Bomb, Lantern, Wand) earn nothing, and every bonus pays only for the share painted without help,
  // so power-ups can never pay for themselves.
  const R = {
    effortPerDust: 75,        // 1 Moondust per 75 own taps
    colourMin: 150,           // finishing a colour pays only if it had 150+ squares
    colourDust: 2,
    finish: [3, 10, 25, 80],  // by tier: Warm-up, Getting good, Big ones, Masterpiece
    moth: 10, mothMaster: 25, mothPerDay: 3,
    daily: 8,
    weekGoal: 4, weekDust: 25, dayEffort: 25,
    week7Dust: 40,            // colouring on all 7 days of a week
    huntGoal: 3, huntDust: 15, // the moth hunt: find 3 hidden moths yourself in a week
    freeFinds: 3, freeCap: 9,
    gentleFinds: 15, gentleCap: 30,
    plusFinds: 10,
    find: 5, lantern: 10,
    // Fill, like the paint buckets in the app Doug pointed to: a tap that paints a whole patch uses one Fill.
    // 5 free a day, saved up to 10; then each Fill tap costs 1 Moondust. Tapping single squares and hold-and-drag
    // painting are always free, and a Fill tap still counts as your own painting (you aim at every patch).
    fillFree: 5, fillCap: 10, fill: 1, plusFills: 5,
    brush: 6, brushMax: 40,   // one swipe paints every colour under it, up to 40 squares
    bomb: 8, bombR: 4,        // paints every colour within 4 squares of where it lands
    wandBase: 5, wandMin: 10, wandMax: 60, // the Wand costs 5 plus 1 per separate patch it paints
  };
  const wandCost = (patches) => Math.max(R.wandMin, Math.min(R.wandMax, R.wandBase + patches));
  const MOTHS = [
    { id: 'classic', name: 'Tilemoth', price: 0, pal: {} },
    { id: 'rosy', name: 'Rosy maple', price: 60, pal: { p: '#ff8fb8', y: '#ffe36b', r: '#ff5c8a', c: '#ffd0de', k: '#7a3550' } },
    { id: 'tiger', name: 'Garden tiger', price: 90, pal: { p: '#ff7a2b', y: '#fff3e0', r: '#2a2433', c: '#ffb03b', k: '#2a2433' } },
    { id: 'hawk', name: 'Hummingbird hawk', price: 120, pal: { p: '#8a6a4a', y: '#ff9a3c', r: '#4a3524', c: '#c79a6b', k: '#3b2a1c' } },
    { id: 'emperor', name: 'Emperor', price: 150, pal: { p: '#b9a7d6', y: '#2a2433', r: '#ffcf4d', c: '#e9ddff', k: '#4b3a66' } },
    { id: 'luna', name: 'Luna', price: 200, pal: { p: '#9fe3b0', y: '#e9fff0', r: '#ff9fb8', c: '#5cc98a', k: '#2f6b4a' } },
    { id: 'atlas', name: 'Atlas', price: 300, pal: { p: '#c2492f', y: '#ffd6a0', r: '#ffffff', c: '#7a2a1e', k: '#3a1a12' } },
  ];
  const weekOf = (dayNum) => Math.floor((dayNum + 3) / 7); // weeks start on Monday

  function fresh() {
    return { v: 5, dust: 0, fills: R.fillCap, finds: R.freeFinds, day: '', pics: {}, moths: ['classic'], comp: 'classic', cards: [], tiles: {}, week: { n: -1, days: [] }, weekPaid: -1, dailyPaid: '', mothDay: { d: '', n: 0 }, earned: 0, streak: { n: 0, dn: -9 }, week7Paid: -1, hunt: { n: -1, found: 0 }, huntPaid: -1 };
  }

  function create(io) {
    // io: { load(pid) -> wallet|null, save(pid, wallet), today() -> 'YYYY-MM-DD', dayNum() -> int, plus() -> bool, gentle(pid) -> bool }
    const cache = new Map();
    function wallet(pid) {
      let w = cache.get(pid);
      if (!w) {
        const saved = io.load(pid);
        // a saved wallet without a version is a v1 one: don't let fresh()'s v hide that
        w = Object.assign(fresh(), saved || {}); if (saved && !saved.v) w.v = 1;
        upgrade(pid, w); cache.set(pid, w);
      }
      refill(pid, w);
      return w;
    }
    function save(pid, w) { io.save(pid, w); }
    const fillCapFor = () => R.fillCap + (io.plus() ? R.plusFills * 2 : 0);
    const capFor = (pid) => (io.gentle(pid) ? R.gentleCap : R.freeCap) + (io.plus() ? R.plusFinds : 0);
    // v1 wallets charged a Find every 25 squares; the charged one becomes a normal Find, and the stack fits the new cap
    function upgrade(pid, w) {
      if ((w.v || 1) >= 5) return;
      if ((w.v || 1) < 2) {
        w.finds = Math.min(capFor(pid), Math.max(0, (w.finds || 0) + (w.charged ? 1 : 0)));
        delete w.charge; delete w.charged;
      }
      // v3 added the days-in-a-row streak, the day 7 reward and the moth hunt; fresh() gave their starting values
      // v4 made Fill use Fills: everyone already playing starts with a full stack
      if ((w.v || 1) < 4) w.fills = fillCapFor();
      // v5 made free Fills 5 a day, kept up to 10, then 1 Moondust a Fill. A v4 stack can't tell free Fills from
      // ones bought at 25 for 5 Moondust, so everything above the new cap comes back as Moondust at that price
      // (rounded up): nobody loses what they paid for.
      if ((w.v || 1) === 4 && w.fills > fillCapFor()) { const back = Math.ceil(((w.fills - fillCapFor()) * 5) / 25); w.dust += back; w.fillRefund = back; w.fills = fillCapFor(); }
      w.v = 5; save(pid, w);
    }
    // a new day tops up the free Finds; what's left over carries, up to a cap
    function refill(pid, w) {
      const d = io.today();
      if (w.day === d) return;
      const gentle = io.gentle(pid), plus = io.plus();
      const add = (gentle ? R.gentleFinds : R.freeFinds) + (plus ? R.plusFinds : 0), cap = capFor(pid);
      // days away each top up, so coming back after a few days finds a full supply (never more than the cap)
      const dn = io.dayNum(), gap = w.day ? Math.max(1, dn - (w.dn || dn - 1)) : 0;
      w.finds = w.day ? Math.min(cap, Math.max(w.finds, w.finds + add * gap)) : Math.max(w.finds, add);
      const fadd = R.fillFree + (plus ? R.plusFills : 0);
      // the daily top-up stops at the cap
      w.fills = w.day ? Math.max(w.fills, Math.min(fillCapFor(), w.fills + fadd * gap)) : Math.max(w.fills, fadd);
      w.day = d; w.dn = dn;
      w.mothDay = { d, n: 0 };
      const wk = weekOf(io.dayNum());
      if (w.week.n !== wk) w.week = { n: wk, days: [] };
      save(pid, w);
    }
    const give = (w, n) => { w.dust += n; w.earned += n; return n; };
    const pic = (w, id) => (w.pics[id] = w.pics[id] || { e: 0, c: [], f: 0, m: 0 });
    const part = (n, share) => Math.round(n * Math.max(0, Math.min(1, share)));

    // called after each stroke with the taps that painted squares nobody helped with
    function onTiles(pid, picId, own) {
      const w = wallet(pid), p = pic(w, picId), out = { dust: 0, week: 0 };
      if (own > 0) {
        const e0 = p.e || 0; p.e = e0 + own;
        out.dust += give(w, Math.floor(p.e / R.effortPerDust) - Math.floor(e0 / R.effortPerDust));
        const d = io.today();
        w.tiles[d] = (w.tiles[d] || 0) + own;
        for (const k of Object.keys(w.tiles)) if (k !== d) delete w.tiles[k];
        if (w.tiles[d] >= R.dayEffort && !w.week.days.includes(d)) {
          w.week.days.push(d);
          const dn = io.dayNum(); w.streak = { n: w.streak.dn === dn - 1 ? w.streak.n + 1 : 1, dn };
          if (w.week.days.length >= R.weekGoal && w.weekPaid !== w.week.n) { w.weekPaid = w.week.n; out.week = give(w, R.weekDust); out.dust += out.week; }
          if (w.week.days.length >= 7 && w.week7Paid !== w.week.n) { w.week7Paid = w.week.n; out.week7 = give(w, R.week7Dust); out.dust += out.week7; }
        }
      }
      save(pid, w);
      return out;
    }
    // share: the part of the colour or picture painted without help, 0 to 1
    function onColourDone(pid, picId, k, size, share = 1) {
      const w = wallet(pid), p = pic(w, picId);
      if (size < R.colourMin || p.c.includes(k)) return 0;
      p.c.push(k); const n = give(w, part(R.colourDust, share)); save(pid, w); return n;
    }
    function onPictureDone(pid, picId, tier, isDaily, share = 1) {
      const w = wallet(pid), p = pic(w, picId), out = { finish: 0, daily: 0 };
      if (!p.f) {
        p.f = 1;
        // photo pictures pay for their taps only, so a quick small photo can't be repeated for bonuses
        if (tier >= 0 && tier < R.finish.length) out.finish = give(w, part(R.finish[tier], share));
      }
      const d = io.today();
      if (isDaily && w.dailyPaid !== d) { w.dailyPaid = d; out.daily = give(w, part(R.daily, share)); }
      save(pid, w);
      return out;
    }
    // own: the moth's square was painted without help; a moth a power-up showed still goes in the Mothbook
    function onMoth(pid, picId, tier, own = true) {
      const w = wallet(pid), p = pic(w, picId), out = { dust: 0, card: false };
      if (p.m) return out;
      p.m = 1;
      if (!w.cards.includes(picId)) { w.cards.push(picId); out.card = true; }
      if (own && w.mothDay.n < R.mothPerDay) { w.mothDay.n++; out.dust = give(w, tier === 3 ? R.mothMaster : R.moth); }
      // the weekly moth hunt counts moths found by hand
      const wk = weekOf(io.dayNum());
      if (w.hunt.n !== wk) w.hunt = { n: wk, found: 0 };
      if (own) {
        w.hunt.found++;
        if (w.hunt.found >= R.huntGoal && w.huntPaid !== wk) { w.huntPaid = wk; out.hunt = give(w, R.huntDust); out.dust += out.hunt; }
      }
      save(pid, w);
      return out;
    }
    // what pressing Find will cost right now
    function findCost(pid) {
      const w = wallet(pid);
      if (w.finds > 0) return { via: 'free', dust: 0 };
      return { via: 'dust', dust: R.find, short: w.dust < R.find };
    }
    function spendFind(pid) {
      const w = wallet(pid), c = findCost(pid);
      if (c.via === 'free') w.finds--;
      else { if (c.short) return { ok: false, ...c }; w.dust -= c.dust; }
      save(pid, w);
      return { ok: true, ...c };
    }
    // what the next Fill tap costs: a free Fill while there are some, then 1 Moondust
    function fillCost(pid) { const w = wallet(pid); return w.fills > 0 ? { via: 'free', dust: 0 } : { via: 'dust', dust: R.fill, short: w.dust < R.fill }; }
    // a Fill tap: a free Fill, else 1 Moondust (Fill being on is the agreement to spend); with neither it says so
    function useFill(pid) {
      const w = wallet(pid);
      if (w.fills > 0) { w.fills--; save(pid, w); return { ok: true, via: 'free' }; }
      if (w.dust < R.fill) return { ok: false };
      w.dust -= R.fill; save(pid, w); return { ok: true, via: 'dust', dust: R.fill };
    }
    // the Moondust v5 gave back for Fills above the new cap, said once
    function takeFillRefund(pid) { const w = wallet(pid), n = w.fillRefund || 0; if (n) { delete w.fillRefund; save(pid, w); } return n; }
    function spend(pid, n) { const w = wallet(pid); if (w.dust < n) return false; w.dust -= n; save(pid, w); return true; }
    function buyMoth(pid, id) {
      const w = wallet(pid), m = MOTHS.find((x) => x.id === id);
      if (!m) return { ok: false };
      if (w.moths.includes(id)) { w.comp = id; save(pid, w); return { ok: true, chose: true }; }
      if (w.dust < m.price) return { ok: false, short: m.price - w.dust };
      w.dust -= m.price; w.moths.push(id); w.comp = id; save(pid, w);
      return { ok: true, bought: true };
    }
    function forget(pid) { cache.delete(pid); }
    // turning on gentle hints tops today's Finds up straight away
    function boost(pid, n) { const w = wallet(pid); if (w.finds < n) { w.finds = n; save(pid, w); } }
    // what the home screen shows for this week: days coloured, days in a row, moths found
    function week(pid) {
      const w = wallet(pid), dn = io.dayNum(), wk = weekOf(dn);
      return {
        days: w.week.days.slice(), goalPaid: w.weekPaid === wk, allPaid: w.week7Paid === wk,
        streak: w.streak.dn >= dn - 1 ? w.streak.n : 0,
        moths: w.hunt.n === wk ? w.hunt.found : 0, huntPaid: w.huntPaid === wk,
      };
    }
    return { wallet, boost, week, onTiles, onColourDone, onPictureDone, onMoth, findCost, spendFind, fillCost, useFill, takeFillRefund, spend, buyMoth, forget, availableFinds: (pid) => wallet(pid).finds, fillsLeft: (pid) => wallet(pid).fills };
  }

  // the hidden moth sits on one square of a mid-sized colour, the same square for everyone
  function mothCell(pic) {
    const order = pic.counts.map((n, k) => [n, k]).filter(([n]) => n >= 6).sort((a, b) => a[0] - b[0]);
    if (!order.length) return -1;
    const k = order[Math.floor(order.length / 2)][1];
    const cells = []; for (let i = 0; i < pic.cells.length; i++) if (pic.cells[i] === k) cells.push(i);
    let h = 0; for (const ch of pic.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return cells[h % cells.length];
  }
  return { R, MOTHS, create, mothCell, weekOf, wandCost };
})();
if (typeof module !== 'undefined') module.exports = TM_ECO;
