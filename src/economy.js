// Moondust: what you earn by colouring and spend on Finds, Lantern, Wand and moth companions.
// Pure rules over a per-player wallet; the app supplies storage and the date. No money ever buys any of it.
const TM_ECO = (() => {
  const R = {
    tilesPerDust: 50,         // 1 dust per 50 new squares
    colourMin: 150,           // finishing a colour pays only if it had 150+ squares
    colourDust: 2,
    finish: [3, 10, 25, 80],  // by tier: Warm-up, Getting good, Big ones, Masterpiece
    moth: 10, mothMaster: 25, mothPerDay: 3,
    daily: 10,
    weekGoal: 4, weekDust: 20, dayTiles: 25,
    freeFinds: 5, freeCap: 15,
    gentleFinds: 15, gentleCap: 30,
    plusFinds: 10,
    chargeTiles: 25,          // one free Find charges up for every 25 squares painted (holds one)
    lastFree: 3,              // Find is free for the last 3 squares of a colour
    lantern: 3, wand: 6, wandMax: 60,
  };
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
    return { v: 1, dust: 0, finds: R.freeFinds, day: '', charge: 0, charged: 0, pics: {}, moths: ['classic'], comp: 'classic', cards: [], tiles: {}, week: { n: -1, days: [] }, weekPaid: -1, dailyPaid: '', mothDay: { d: '', n: 0 }, earned: 0 };
  }

  function create(io) {
    // io: { load(pid) -> wallet|null, save(pid, wallet), today() -> 'YYYY-MM-DD', dayNum() -> int, plus() -> bool, gentle(pid) -> bool }
    const cache = new Map();
    function wallet(pid) {
      let w = cache.get(pid);
      if (!w) { w = Object.assign(fresh(), io.load(pid) || {}); cache.set(pid, w); }
      refill(pid, w);
      return w;
    }
    function save(pid, w) { io.save(pid, w); }
    // a new day tops up the free Finds; what's left over carries, up to a cap
    function refill(pid, w) {
      const d = io.today();
      if (w.day === d) return;
      const gentle = io.gentle(pid), plus = io.plus();
      const add = (gentle ? R.gentleFinds : R.freeFinds) + (plus ? R.plusFinds : 0);
      const cap = (gentle ? R.gentleCap : R.freeCap) + (plus ? R.plusFinds : 0);
      // days away each top up, so coming back after a few days finds a full supply (never more than the cap)
      const dn = io.dayNum(), gap = w.day ? Math.max(1, dn - (w.dn || dn - 1)) : 0;
      w.finds = w.day ? Math.min(cap, Math.max(w.finds, w.finds + add * gap)) : Math.max(w.finds, add);
      w.day = d; w.dn = dn;
      w.mothDay = { d, n: 0 };
      const wk = weekOf(io.dayNum());
      if (w.week.n !== wk) w.week = { n: wk, days: [] };
      save(pid, w);
    }
    const give = (w, n) => { w.dust += n; w.earned += n; return n; };
    const pic = (w, id) => (w.pics[id] = w.pics[id] || { t: 0, c: [], f: 0, m: 0 });

    // called after each stroke with how many squares the picture now has painted
    function onTiles(pid, picId, painted, newTiles) {
      const w = wallet(pid), p = pic(w, picId), out = { dust: 0, charged: false, week: 0 };
      if (painted > p.t) {
        const before = Math.floor(p.t / R.tilesPerDust), after = Math.floor(painted / R.tilesPerDust);
        out.dust += give(w, after - before);
        p.t = painted;
      }
      // charging and the weekly goal count any painting, repaints included
      if (newTiles > 0) {
        w.charge += newTiles;
        if (w.charge >= R.chargeTiles) {
          if (!w.charged) { w.charged = 1; out.charged = true; w.charge -= R.chargeTiles; }
          w.charge = Math.min(w.charge, R.chargeTiles); // holds one charged Find; the bar stays full meanwhile
        }
        const d = io.today();
        w.tiles[d] = (w.tiles[d] || 0) + newTiles;
        for (const k of Object.keys(w.tiles)) if (k !== d) delete w.tiles[k];
        if (w.tiles[d] >= R.dayTiles && !w.week.days.includes(d)) {
          w.week.days.push(d);
          if (w.week.days.length >= R.weekGoal && w.weekPaid !== w.week.n) { w.weekPaid = w.week.n; out.week = give(w, R.weekDust); out.dust += out.week; }
        }
      }
      save(pid, w);
      return out;
    }
    function onColourDone(pid, picId, k, size) {
      const w = wallet(pid), p = pic(w, picId);
      if (size < R.colourMin || p.c.includes(k)) return 0;
      p.c.push(k); const n = give(w, R.colourDust); save(pid, w); return n;
    }
    function onPictureDone(pid, picId, tier, isDaily, tiles) {
      const w = wallet(pid), p = pic(w, picId), out = { finish: 0, daily: 0 };
      if (!p.f) {
        p.f = 1;
        // photo pictures pay for their squares only, so a quick small photo can't be repeated for bonuses
        if (tier >= 0 && tier < R.finish.length) out.finish = give(w, R.finish[tier]);
      }
      const d = io.today();
      if (isDaily && w.dailyPaid !== d) { w.dailyPaid = d; out.daily = give(w, R.daily); }
      save(pid, w);
      return out;
    }
    function onMoth(pid, picId, tier) {
      const w = wallet(pid), p = pic(w, picId), out = { dust: 0, card: false };
      if (p.m) return out;
      p.m = 1;
      if (!w.cards.includes(picId)) { w.cards.push(picId); out.card = true; }
      if (w.mothDay.n < R.mothPerDay) { w.mothDay.n++; out.dust = give(w, tier === 3 ? R.mothMaster : R.moth); }
      save(pid, w);
      return out;
    }
    // what pressing Find will cost right now
    function findCost(pid, left) {
      const w = wallet(pid);
      if (left <= R.lastFree) return { via: 'last', dust: 0 };
      if (w.charged) return { via: 'charged', dust: 0 };
      if (w.finds > 0) return { via: 'free', dust: 0 };
      return { via: 'dust', dust: 1, short: w.dust < 1 };
    }
    function spendFind(pid, left) {
      const w = wallet(pid), c = findCost(pid, left);
      if (c.via === 'charged') { w.charged = 0; w.charge = 0; }
      else if (c.via === 'free') w.finds--;
      else if (c.via === 'dust') { if (c.short) return { ok: false, ...c }; w.dust -= 1; }
      save(pid, w);
      return { ok: true, ...c };
    }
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
    return { wallet, boost, onTiles, onColourDone, onPictureDone, onMoth, findCost, spendFind, spend, buyMoth, forget, availableFinds: (pid) => { const w = wallet(pid); return w.finds + (w.charged ? 1 : 0); } };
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
  return { R, MOTHS, create, mothCell, weekOf };
})();
if (typeof module !== 'undefined') module.exports = TM_ECO;
