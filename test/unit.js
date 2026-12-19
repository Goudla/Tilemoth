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
ok(w.finds === 5 && w.dust === 0, 'new player: 5 free Finds, no dust');
// tiles: 1 per 50, only new squares
let r = e.onTiles('a', 'pic', 120, 120);
ok(r.dust === 2 && e.wallet('a').dust === 2, '120 squares -> 2 dust');
r = e.onTiles('a', 'pic', 120, 30);
ok(r.dust === 0, 'repainting the same squares pays nothing');
r = e.onTiles('a', 'pic', 150, 30);
ok(r.dust === 1, 'reaching 150 pays the third dust');
// charge: every 25 squares charges one Find, holding one
ok(e.wallet('a').charged === 1, 'painting charged a Find');
ok(e.availableFinds('a') === 6, '5 free + 1 charged = 6');
// find order: last squares free, then charged, then free, then dust
ok(e.findCost('a', 3).via === 'last', 'last 3 squares of a colour: Find is free');
let s = e.spendFind('a', 100); ok(s.via === 'charged', 'charged Find used first');
for (let i = 0; i < 5; i++) e.spendFind('a', 100);
ok(e.wallet('a').finds === 0, 'free Finds used up');
const d0 = e.wallet('a').dust; s = e.spendFind('a', 100);
ok(s.via === 'dust' && e.wallet('a').dust === d0 - 1, 'then a Find costs 1 dust');
e.spend('a', e.wallet('a').dust);
s = e.spendFind('a', 100); ok(!s.ok && s.short, 'with no dust and no Finds, Find says so instead of going negative');
ok(e.spendFind('a', 2).ok, 'but the last squares are still free');
// next day refill and carry-over cap
W.next(); w = e.wallet('a'); ok(w.finds === 5, 'next day: 5 more Finds');
W.next(); W.next(); W.next(); ok(e.wallet('a').finds === 15, 'unused Finds carry over up to 15');
// colours and finishing
ok(e.onColourDone('a', 'big', 0, 200) === 2, 'finishing a 200-square colour pays 2');
ok(e.onColourDone('a', 'big', 0, 200) === 0, '... once');
ok(e.onColourDone('a', 'big', 1, 80) === 0, 'small colours pay nothing');
let f = e.onPictureDone('a', 'm1', 3, false); ok(f.finish === 80, 'Masterpiece pays 80');
f = e.onPictureDone('a', 'm1', 3, false); ok(f.finish === 0, 'finishing again pays nothing');
f = e.onPictureDone('a', 'ph', 4, false); ok(f.finish === 0, 'photo pictures earn by squares only');
f = e.onPictureDone('a', 'w1', 0, true); ok(f.finish === 3 && f.daily === 10, "today's picture adds 10");
f = e.onPictureDone('a', 'w2', 0, true); ok(f.daily === 0, "today's bonus once a day");
// hidden moths
ok(e.onMoth('a', 'p1', 3).dust === 25, 'Masterpiece moth +25');
ok(e.onMoth('a', 'p1', 3).dust === 0, 'same moth pays once');
e.onMoth('a', 'p2', 1); e.onMoth('a', 'p3', 1);
const m4 = e.onMoth('a', 'p4', 1);
ok(m4.dust === 0 && m4.card && e.wallet('a').cards.length === 4, 'dust for 3 moths a day, the card always');
// weekly goal
const W2 = world(), e2 = W2.eco;
let wk = 0; for (let i = 0; i < 4; i++) { wk += e2.onTiles('b', 'x' + i, 30, 30).week; W2.next(); }
ok(wk === 20, 'colouring on 4 days in a week pays 20 (got ' + wk + ')');
// moths
const W3 = world(), e3 = W3.eco;
e3.onTiles('c', 'q', 50 * 70, 50 * 70);
ok(!e3.buyMoth('c', 'tiger').ok, 'can’t buy a 90-dust moth with 70');
ok(e3.buyMoth('c', 'rosy').bought && e3.wallet('c').comp === 'rosy' && e3.wallet('c').dust === 10, 'buying Rosy maple costs 60 and makes it the companion');
ok(e3.buyMoth('c', 'classic').chose && e3.wallet('c').dust === 10, 'choosing an owned moth is free');
// gentle hints and Plus
const W4 = world({ gentle: true }); ok(W4.eco.wallet('g').finds === 15, 'gentle hints: 15 a day');
const W5 = world({ plus: true }); ok(W5.eco.wallet('p').finds === 15, 'Plus: 10 more a day');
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
