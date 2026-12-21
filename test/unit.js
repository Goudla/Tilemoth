// rules tests for Moondust and the payment switch, no DOM. node test/unit.js
const E = require('../src/economy.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
function world(opts = {}) {
  const db = {}; let day = 20003 /* a Monday */, plus = !!opts.plus, gentle = !!opts.gentle;
  const key = (n) => { const d = new Date(n * 864e5); return d.toISOString().slice(0, 10); };
  const eco = E.create({ load: (p) => (db[p] ? JSON.parse(db[p]) : null), save: (p, w) => (db[p] = JSON.stringify(w)), today: () => key(day), dayNum: () => day, plus: () => plus, gentle: () => gentle });
  return { eco, db, next: (n = 1) => { day += n; }, setPlus: (v) => (plus = v) };
}
const W = world(), e = W.eco;
let w = e.wallet('a');
ok(w.finds === 3 && w.dust === 0, 'new player: 3 free Finds, no dust');
// effort: 1 dust per 75 own taps
let r = e.onTiles('a', 'pic', 100);
ok(r.dust === 1 && e.wallet('a').dust === 1, '100 own taps -> 1 dust');
r = e.onTiles('a', 'pic', 49); ok(r.dust === 0, '149 taps: still 1');
r = e.onTiles('a', 'pic', 1); ok(r.dust === 1, '150 taps pays the second');
r = e.onTiles('a', 'pic', 0); ok(r.dust === 0, 'a stroke with no own taps (all helped) pays nothing');
// Finds: 3 free, then 5 Moondust; never below zero
for (let i = 0; i < 3; i++) ok(e.spendFind('a').via === 'free', 'free Find ' + (i + 1));
let s = e.spendFind('a'); ok(!s.ok && s.short && s.dust === 5, 'with 2 dust a Find (5) says so instead of going negative');
e.onTiles('a', 'pic2', 75 * 8); const d0 = e.wallet('a').dust;
s = e.spendFind('a'); ok(s.ok && s.via === 'dust' && e.wallet('a').dust === d0 - 5, 'then a Find costs 5 Moondust');
// next day refill and carry-over cap
W.next(); w = e.wallet('a'); ok(w.finds === 3, 'next day: 3 more Finds');
W.next(); W.next(); W.next(); ok(e.wallet('a').finds === 9, 'unused Finds carry over up to 9');
// Wand price: 5 plus 1 per patch, 10 to 60
ok(E.wandCost(1) === 10 && E.wandCost(12) === 17 && E.wandCost(300) === 60, 'Wand costs 5 + 1 per patch, between 10 and 60');
// colours and finishing, paid only for the share painted without help
ok(e.onColourDone('a', 'big', 0, 200) === 2, 'finishing a 200-square colour pays 2');
ok(e.onColourDone('a', 'big', 0, 200) === 0, '... once');
ok(e.onColourDone('a', 'big', 1, 80) === 0, 'small colours pay nothing');
ok(e.onColourDone('a', 'big', 2, 200, 0) === 0, 'a colour painted with power-ups pays nothing');
let f = e.onPictureDone('a', 'm1', 3, false); ok(f.finish === 80, 'Masterpiece pays 80');
f = e.onPictureDone('a', 'm1', 3, false); ok(f.finish === 0, 'finishing again pays nothing');
f = e.onPictureDone('a', 'm2', 3, false, 0.5); ok(f.finish === 40, 'half painted with power-ups pays half');
f = e.onPictureDone('a', 'm3', 3, false, 0); ok(f.finish === 0, 'all power-ups pays nothing');
f = e.onPictureDone('a', 'ph', 4, false); ok(f.finish === 0, 'photo pictures earn by taps only');
f = e.onPictureDone('a', 'w1', 0, true); ok(f.finish === 3 && f.daily === 8, "today's picture adds 8");
f = e.onPictureDone('a', 'w2', 0, true); ok(f.daily === 0, "today's bonus once a day");
// hidden moths
ok(e.onMoth('a', 'p1', 3).dust === 25, 'Masterpiece moth +25');
ok(e.onMoth('a', 'p1', 3).dust === 0, 'same moth pays once');
const mh = e.onMoth('a', 'p0', 1, false); ok(mh.card && mh.dust === 0, 'a moth a power-up showed goes in the Mothbook but pays nothing');
e.onMoth('a', 'p2', 1); e.onMoth('a', 'p3', 1);
const m4 = e.onMoth('a', 'p4', 1);
ok(m4.dust === 0 && m4.card && e.wallet('a').cards.length === 5, 'dust for 3 moths a day, the card always');
// weekly goal: 25 own taps a day on 4 days
const W2 = world(), e2 = W2.eco;
let wk = 0; for (let i = 0; i < 4; i++) { wk += e2.onTiles('b', 'x' + i, 30).week; W2.next(); }
ok(wk === 25, 'colouring on 4 days in a week pays 25 (got ' + wk + ')');
const W2b = world(), e2b = W2b.eco;
let wk2 = 0; for (let i = 0; i < 4; i++) { wk2 += e2b.onTiles('b', 'x' + i, 0).week; W2b.next(); }
ok(wk2 === 0, 'days coloured only with power-ups don’t count toward the week');
// moths
const W3 = world(), e3 = W3.eco;
e3.onTiles('c', 'q', 75 * 70);
ok(!e3.buyMoth('c', 'tiger').ok, 'can’t buy a 90-dust moth with 70');
ok(e3.buyMoth('c', 'rosy').bought && e3.wallet('c').comp === 'rosy' && e3.wallet('c').dust === 10, 'buying Rosy maple costs 60 and makes it the companion');
ok(e3.buyMoth('c', 'classic').chose && e3.wallet('c').dust === 10, 'choosing an owned moth is free');
// a power-ups-only player never gains: every Find costs, nothing found earns
const W6 = world(), e6 = W6.eco; e6.onTiles('z', 'seed', 75 * 40); let start = e6.wallet('z').dust;
for (let day = 0; day < 30; day++) { for (let i = 0; i < 6; i++) { e6.spendFind('z'); e6.onTiles('z', 'p' + day, 0); } e6.onColourDone('z', 'p' + day, 0, 300, 0); e6.onPictureDone('z', 'p' + day, 2, true, 0); W6.next(); }
ok(e6.wallet('z').dust < start, `power-ups only: Moondust only goes down (${start} -> ${e6.wallet('z').dust})`);
// v1 wallets (charged Finds, cap 15) move to the new rules without losing anything that matters
const db7 = {}, eco7 = E.create({ load: (p) => (db7[p] ? JSON.parse(db7[p]) : null), save: (p, w) => (db7[p] = JSON.stringify(w)), today: () => '2026-12-21', dayNum: () => 20808, plus: () => false, gentle: () => false });
db7.old = JSON.stringify({ v: 1, dust: 137, finds: 14, day: '2026-12-21', dn: 20808, charge: 12, charged: 1, pics: { x: { t: 500, c: [1], f: 1, m: 0 } }, moths: ['classic', 'rosy'], comp: 'rosy', cards: ['x'], tiles: {}, week: { n: 2972, days: [] }, weekPaid: -1, dailyPaid: '', mothDay: { d: '2026-12-21', n: 0 }, earned: 300 });
const w7 = eco7.wallet('old');
ok(w7.v === 2 && w7.dust === 137 && w7.finds === 9 && !('charged' in w7) && w7.moths.length === 2 && w7.comp === 'rosy' && w7.cards.length === 1, 'old wallet: Moondust, moths and Mothbook kept; Finds trimmed to the new cap');
const db8 = { old: JSON.stringify({ dust: 9, finds: 4, charge: 3, charged: 1, moths: ['classic'] }) };
const e8 = E.create({ load: (pid) => (db8[pid] ? JSON.parse(db8[pid]) : null), save: (pid, w) => (db8[pid] = JSON.stringify(w)), today: () => '2026-12-21', dayNum: () => 20808, plus: () => false, gentle: () => false });
const w8 = e8.wallet('old');
ok(w8.v === 2 && !('charge' in w8) && w8.dust === 9, 'a saved wallet with no version is treated as v1 and moved to the new rules');
ok(eco7.onPictureDone('old', 'x', 3, false).finish === 0, 'old wallet: a picture already paid stays paid');
// gentle hints and Plus
const W4 = world({ gentle: true }); ok(W4.eco.wallet('g').finds === 15, 'gentle hints: 15 a day');
const W5 = world({ plus: true }); ok(W5.eco.wallet('p').finds === 13, 'Plus: 10 more a day');
// hidden moth cell is stable and valid
const pic = { id: 'demo', cells: Int8Array.from([0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]), counts: [2, 6, 10] };
const mc = E.mothCell(pic); ok(mc >= 0 && pic.cells[mc] >= 0 && mc === E.mothCell(pic), 'hidden moth square is fixed: ' + mc);
// payments switch
const P = require('../src/pay.js');
const off = P.create({ enabled: false, provider: 'none', load: () => null, save() {} });
ok(off.plus() === false && off.canOpen({ tier: 3 }) && off.photoAllowed(9) && off.maxPlayers() === 4 && !off.showUpsell(), 'payments off: everything open, nothing sold');
const on = P.create({ enabled: true, provider: 'none', load: () => null, save() {}, weekNum: () => 7, catalog: [{ id: 'a', tier: 3 }, { id: 'b', tier: 3 }, { id: 'c', tier: 2 }, { id: 'd', tier: 2 }, { id: 'e', tier: 2 }] });
ok(on.canOpen({ id: 'x', tier: 0 }) && on.canOpen({ id: 'x', tier: 1 }), 'payments on: Warm-up and Getting good always free');
const free3 = ['a', 'b'].filter((id) => on.canOpen({ id, tier: 3 }));
ok(free3.length === 1, 'payments on: one free Masterpiece a week');
ok(!on.photoAllowed(1) && on.photoAllowed(0), 'payments on: one free photo picture');
ok(on.maxPlayers() === 2, 'payments on: 2 players free');
const onPlus = P.create({ enabled: true, provider: 'none', load: () => ({ plus: true, until: Date.now() + 864e5, source: 'web' }), save() {}, weekNum: () => 7, catalog: [] });
ok(onPlus.plus() && onPlus.canOpen({ id: 'a', tier: 3 }) && onPlus.photoAllowed(50) && onPlus.maxPlayers() === 8, 'Plus opens everything');
const lapsed = P.create({ enabled: true, provider: 'none', load: () => ({ plus: true, until: Date.now() - 1000, source: 'web' }), save() {}, weekNum: () => 7, catalog: [] });
ok(!lapsed.plus(), 'an expired Plus no longer counts');
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
