{
'use strict';
// ============================================================ utilities
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h) => { const c = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const inkOn = (h) => (contrast(h, '#2a2433') >= contrast(h, '#ffffff') ? '#2a2433' : '#ffffff');
const mix = (h, t, a) => { const p = rgb(h), q = rgb(t); return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * a).toString(16).padStart(2, '0')).join(''); };
// the picture before it's painted: a light grey that keeps the shapes readable and the numbers legible
// unpainted squares in grey by lightness; the darkest (#bababa) keeps the ink numbers at 4.5:1
const grey = (h) => { const l = lum(h); const g = Math.round(255 * (0.73 + 0.25 * Math.sqrt(l))); const s = g.toString(16).padStart(2, '0'); return '#' + s + s + s; };
// a photo picture shows a true greyscale of the photo while unpainted, so you see it from the first second;
// zoomed in to the numbers, a white wash keeps them legible (see draw)
const greyWide = (h) => { const l = lum(h); const g = Math.round(255 * (0.3 + 0.66 * Math.sqrt(l))); const s = g.toString(16).padStart(2, '0'); return '#' + s + s + s; };
const greysFor = (pic) => pic.colors.map(pic.user ? greyWide : grey);
const now = () => (performance && performance.now ? performance.now() : Date.now());
const calm = () => settings.calm || matchMedia('(prefers-reduced-motion: reduce)').matches;
const ICON = (id) => `<svg class="i"><use href="#i-${id}"/></svg>`;

// ============================================================ storage (survives a blocked or missing localStorage)
const store = (() => {
  let ls = null; const mem = {};
  try { ls = window.localStorage; ls.setItem('tm:probe', '1'); ls.removeItem('tm:probe'); } catch (e) { ls = null; }
  return {
    ok: !!ls,
    get(k) { try { if (ls) return ls.getItem(k); } catch (e) {} return k in mem ? mem[k] : null; },
    set(k, v) { mem[k] = v; try { if (ls) ls.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { delete mem[k]; try { if (ls) ls.removeItem(k); } catch (e) {} },
    keys() { const out = new Set(Object.keys(mem)); try { if (ls) for (let i = 0; i < ls.length; i++) out.add(ls.key(i)); } catch (e) {} return [...out].filter((k) => k && k.startsWith('tm:')); },
  };
})();
const jget = (k, d) => { try { const v = store.get(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const jset = (k, v) => store.set(k, JSON.stringify(v));

// ============================================================ pictures
// detailed painted scenes: one base36 char per cell, own named palette
// TM_IMAGES: pictures converted from reference images by tools/convert.js (carry their own tier)
const IMAGES = typeof TM_IMAGES !== 'undefined' ? TM_IMAGES : [];
function unpackScene(sc) {
  const cells = new Int8Array(sc.w * sc.h), counts = sc.pal.map(() => 0);
  let hash = 0;
  for (let i = 0; i < cells.length; i++) { const v = parseInt(sc.d[i], 36); cells[i] = v; counts[v]++; hash = (hash * 31 + v + 2) >>> 0; }
  return { id: sc.id, name: sc.name, tier: sc.tier ?? 3, w: sc.w, h: sc.h, cells, colors: sc.pal.map((p) => p[0]), names: sc.pal.map((p) => p[1]), counts, hash: hash.toString(36) };
}
const SCENES = IMAGES.concat(typeof TM_SCENES !== 'undefined' ? TM_SCENES : []).map(unpackScene);
// converted pictures lead their section; the rest keep their order
const BASE = SCENES.filter((p) => p.tier !== 3).concat(TM_PICTURES.map(tmRaster), SCENES.filter((p) => p.tier === 3));
// pictures published since this build (src/feed.js), newest first so they lead their section
let FEED = [];
let PICS = BASE.slice();
const picById = (id) => { syncUser(); return PICS.find((p) => p.id === id); };

// ============================================================ pixel sprites (logo, avatars)
const SPRITES = {
  moth: { pal: { k: '#2a2433', p: '#7b5cff', y: '#ffc23d', r: '#ff6b57', c: '#41c9b4' }, rows: [
    '..k......k..', '...k....k...', '.ppp.kk.ppp.', 'pppyykkyyppp', 'ppyyrkkryypp', '.ppyykkyypp.', '..cc.kk.cc..', '.ccc.kk.ccc.', '..c..kk..c..'] },
  fox: { pal: { o: '#ff8f2b', w: '#fff6e8', d: '#2a2433', n: '#2a2433' }, rows: [
    'o......o', 'oo....oo', 'oooooooo', 'odoooodo', 'oooooooo', 'wwwnnwww', '.wwwwww.', '..wwww..'] },
  frog: { pal: { g: '#47bd68', w: '#ffffff', d: '#2a2433', p: '#ff8fb0' }, rows: [
    '.ww..ww.', 'wddwwddw', 'gwwggwwg', 'gggggggg', 'gpggggpg', 'gdddddddg'.slice(0, 8), '.gggggg.', '........'] },
  bunny: { pal: { w: '#f3eefe', p: '#ffb6c9', d: '#2a2433', n: '#ff7aa2' }, rows: [
    '.w....w.', '.wp..pw.', '.wp..pw.', 'wwwwwwww', 'wdwwwwdw', 'wwwnnwww', 'wwpwwpww', '.wwwwww.'] },
  bear: { pal: { b: '#9a6a3a', l: '#d9a774', d: '#2a2433' }, rows: [
    'bb....bb', 'blbbbblb', 'bbbbbbbb', 'bdbbbbdb', 'bbllllbb', 'bblddlbb', '.bllllb.', '..bbbb..'] },
  penguin: { pal: { k: '#2f3550', w: '#ffffff', o: '#ffb23d', d: '#2a2433' }, rows: [
    '..kkkk..', '.kkkkkk.', 'kkwwwwkk', 'kwdwwdwk', 'kwwoowwk', 'kwwwwwwk', '.kwwwwk.', '.oo..oo.'] },
  owl: { pal: { b: '#7b5cff', w: '#ffffff', d: '#2a2433', y: '#ffc23d', l: '#b9a8ff' }, rows: [
    'b......b', 'bb....bb', 'bwwbbwwb', 'wddwwddw', 'bwwyywwb', 'bblllbbb', 'bbllllbb', '.yy..yy.'] },
};
const spriteURL = (name, scale = 8, bg = null, pad = 0) => {
  const s = SPRITES[name], h = s.rows.length, w = Math.max(...s.rows.map((r) => r.length));
  const c = document.createElement('canvas'); c.width = (w + pad * 2) * scale; c.height = (h + pad * 2) * scale;
  const x = c.getContext('2d'); if (!x) return '';
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
  s.rows.forEach((row, j) => [...row].forEach((ch, i) => { if (s.pal[ch]) { x.fillStyle = s.pal[ch]; x.fillRect((i + pad) * scale, (j + pad) * scale, scale, scale); } }));
  try { return c.toDataURL('image/png'); } catch (e) { return ''; }
};
const AVATARS = ['fox', 'frog', 'bunny', 'bear', 'penguin', 'owl'];

// ============================================================ settings, players, progress
const settings = Object.assign({ sound: true, big: false, calm: false }, jget('tm:settings', {}));
const saveSettings = () => jset('tm:settings', settings);
let players = jget('tm:players', []);
let curId = store.get('tm:cur');
const player = () => players.find((p) => p.id === curId) || players[0];
const savePlayers = () => { jset('tm:players', players); store.set('tm:cur', curId || ''); };
const pkey = (picId, pid = player() && player().id) => `tm:p:${pid}:${picId}`;
function loadProgress(pic, pid) {
  const d = jget(pkey(pic.id, pid), null);
  if (!d || d.h !== pic.hash) return { order: [], helped: [], done: false, t: 0 };
  const list = (v) => (v ? v.split('.').map((s) => parseInt(s, 36)).filter((n) => n >= 0 && n < pic.cells.length && pic.cells[n] >= 0) : []);
  // x: squares a power-up showed or painted (saves from before power-ups were tracked have none)
  return { order: list(d.o), helped: list(d.x), done: !!d.d, t: d.t || 0 };
}
function saveProgress(pic, order, done, helped) {
  const pack = (a) => a.map((n) => n.toString(36)).join('.');
  return jset(pkey(pic.id), { h: pic.hash, o: pack(order), x: pack(helped || []), d: done ? 1 : 0, t: Date.now() });
}
const paintable = (pic) => pic.counts.reduce((a, b) => a + b, 0);

// ============================================================ sound (WebAudio synth, unlocked on a finished touch)
const sound = (() => {
  let ctx = null, last = 0;
  const unlock = () => {
    if (!settings.sound) return;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) {}
        ctx = new AC();
      }
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch (e) { ctx = null; }
  };
  const tone = (f, t0, dur, vol, type = 'triangle') => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.start(t0); o.stop(t0 + dur + 0.02);
  };
  const ready = () => settings.sound && ctx && ctx.state === 'running';
  return {
    unlock,
    tick(step) { if (!ready()) return; const t = now(); if (t - last < 40) return; last = t; tone(620 * 2 ** (Math.min(step, 24) / 24), ctx.currentTime, 0.07, 0.05); },
    chord() { if (!ready()) return; const t = ctx.currentTime; [523.25, 659.25, 783.99].forEach((f, i) => tone(f, t + i * 0.06, 0.35, 0.06)); },
    fanfare() { if (!ready()) return; const t = ctx.currentTime; [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, t + i * 0.09, 0.5, 0.06, 'sine')); },
    nope() { if (!ready()) return; tone(196, ctx.currentTime, 0.12, 0.04, 'sine'); },
    hold() { if (!ready()) return; const t = ctx.currentTime; tone(740, t, 0.06, 0.05, 'sine'); tone(988, t + 0.05, 0.09, 0.05, 'sine'); },
  };
})();
document.addEventListener('visibilitychange', () => { if (!document.hidden) sound.unlock(); else G && flushSave(); });
addEventListener('pagehide', () => G && flushSave());
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

// ============================================================ toast and sheets
let toastT = 0;
// while colouring, messages show in the label above the colours, where the eyes already are
function toast(msg, ms = 2200) {
  if (G && $('play').classList.contains('on') && !$('veil').classList.contains('on')) { G.msg = { text: msg, until: now() + ms }; labelUI(); clearTimeout(toastT); toastT = setTimeout(labelUI, ms + 20); return; }
  const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
}
let sheetClose = null;
// iOS-style sheet: grabber, a top bar with Done (or Cancel), swipe down or tap outside to close.
// opts.lock: no way out (first player). opts.cancel: Cancel on the left instead of Done on the right (for forms).
function openSheet(html, onBind, opts = {}) {
  const sh = $('sheet'), lock = !!opts.lock;
  sh.style.transform = ''; sh.style.transition = ''; $('veil').style.background = '';
  const left = opts.cancel ? '<button class="sh-btn" id="sh-cancel">Cancel</button>' : '';
  const right = lock || opts.cancel ? '' : `<button class="sh-btn b" id="sh-done">${opts.done || 'Done'}</button>`;
  const title = opts.title && !lock ? `<span class="ttl">${esc(opts.title)}</span>` : '';
  sh.innerHTML = `<div class="sh-top${lock ? ' lock' : ''}"><i class="grab" aria-hidden="true"></i>${left}${title}${right}</div><div class="sh-body">${html}</div>`;
  sh.setAttribute('aria-label', opts.title || '');
  $('veil').classList.add('on'); updShow(); sheetClose = opts.onClose || null;
  $('veil').dataset.lock = lock ? '1' : '';
  const d = sh.querySelector('#sh-done'); if (d) d.addEventListener('click', () => dismissSheet());
  const c = sh.querySelector('#sh-cancel'); if (c) c.addEventListener('click', () => dismissSheet());
  onBind && onBind(sh);
  const f = sh.querySelector('[autofocus]'); if (f && opts.focus) f.focus();
}
function closeSheet() { const sh = $('sheet'); $('veil').classList.remove('on'); $('veil').style.background = ''; sh.style.transform = ''; sh.style.transition = ''; updShow(); sh.innerHTML = ''; const c = sheetClose; sheetClose = null; c && c(); }
// the person closed it (Done, Cancel, swipe, outside tap or Escape): slide down, then close
function dismissSheet(fromDrag) {
  if ($('veil').dataset.lock || !$('veil').classList.contains('on')) return;
  const sh = $('sheet'), fin = () => { if ($('veil').classList.contains('on')) closeSheet(); };
  if (calm() || !sh.animate) { fin(); return; }
  sh.style.transition = 'transform .2s ease-in'; sh.style.transform = 'translateY(105%)'; $('veil').style.background = 'rgba(20,16,28,0)';
  setTimeout(fin, fromDrag ? 160 : 200);
}
$('veil').addEventListener('click', (e) => { if (e.target === $('veil')) dismissSheet(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('veil').classList.contains('on')) dismissSheet(); });
// swipe down to close: from the top bar any time, or from the content when it is scrolled to the top
(() => {
  const sh = $('sheet'); let d = null;
  const start = (x, y, t) => {
    if (!$('veil').classList.contains('on')) return;
    const top = t.closest && t.closest('.sh-top'), body = sh.querySelector('.sh-body');
    if (!top && (t.closest && t.closest('input,textarea,select,.rng') || (body && body.scrollTop > 0))) return;
    d = { x, y, t0: now(), dy: 0, on: false, top: !!top };
  };
  const move = (x, y, e) => {
    if (!d) return;
    const dy = y - d.y, dx = x - d.x;
    if (!d.on) { if (dy > 8 && dy > Math.abs(dx)) { d.on = true; d.y = y - 1; sh.style.transition = 'none'; } else if (dy < -6 || Math.abs(dx) > 10) { d = null; return; } else return; }
    if (e && e.cancelable) e.preventDefault();
    d.dy = Math.max(0, y - d.y);
    const lock = !!$('veil').dataset.lock, off = lock ? Math.min(30, d.dy * 0.2) : d.dy;
    sh.style.transform = `translateY(${off}px)`;
    if (!lock) $('veil').style.background = `rgba(20,16,28,${(0.45 * Math.max(0, 1 - d.dy / (sh.offsetHeight || 600))).toFixed(3)})`;
  };
  const end = () => {
    if (!d) return; const was = d; d = null; if (!was.on) return;
    const v = was.dy / Math.max(1, now() - was.t0);
    if (!$('veil').dataset.lock && (was.dy > Math.min(140, (sh.offsetHeight || 400) * 0.3) || (v > 0.5 && was.dy > 30))) { dismissSheet(true); return; }
    sh.style.transition = 'transform .25s cubic-bezier(.2,.9,.3,1.1)'; sh.style.transform = ''; $('veil').style.background = '';
  };
  sh.addEventListener('touchstart', (e) => { const p = e.touches[0]; if (e.touches.length === 1) start(p.clientX, p.clientY, e.target); else d = null; }, { passive: true });
  sh.addEventListener('touchmove', (e) => { const p = e.touches[0]; move(p.clientX, p.clientY, e); }, { passive: false });
  sh.addEventListener('touchend', end); sh.addEventListener('touchcancel', () => { d = null; sh.style.transform = ''; $('veil').style.background = ''; });
  // mouse and pen: drag the top bar
  sh.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch' && e.target.closest && e.target.closest('.sh-top') && !e.target.closest('button')) start(e.clientX, e.clientY, e.target); });
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') move(e.clientX, e.clientY, null); });
  addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') end(); });
})();
// two-step confirm on a button: first tap arms, second tap acts
function armed(btn, label, act) {
  let armedAt = -1e9; const orig = btn.innerHTML;
  btn.addEventListener('click', () => {
    if (now() - armedAt < 4000) { act(); return; }
    armedAt = now(); btn.innerHTML = label;
    setTimeout(() => { if (btn.isConnected) btn.innerHTML = orig; armedAt = -1e9; }, 4000);
  });
}

// ============================================================ players
function avatarPicker(sel) {
  return `<div class="avs">${AVATARS.map((a) => `<button class="av" data-av="${a}" aria-pressed="${a === sel}" aria-label="${a}"><img src="${spriteURL(a, 8)}" alt=""></button>`).join('')}</div>`;
}
const pickAvatar = (s) => s.querySelectorAll('.avs .av').forEach((b) => b.addEventListener('click', () => s.querySelectorAll('.avs .av').forEach((x) => x.setAttribute('aria-pressed', x === b))));
function editPlayerSheet(p) {
  openSheet(`
    <div class="gl">NAME</div>
    <input type="text" id="e-nm" maxlength="16" value="${esc(p.name)}" aria-label="Name" autocomplete="off">
    <div class="gl">PICTURE</div>
    ${avatarPicker(p.av)}
    <button class="btn pri" id="e-save">Save</button>
    <div class="gl">PROGRESS</div>
    <button class="btn warn" id="e-reset">Clear ${esc(p.name)}’s pictures</button>
    ${players.length > 1 ? '<button class="btn warn" id="e-remove">Remove this player</button>' : ''}
  `, (s) => {
    pickAvatar(s);
    const save = () => {
      p.name = s.querySelector('#e-nm').value.trim().slice(0, 16) || p.name;
      p.av = (s.querySelector('.avs .av[aria-pressed=true]') || {}).dataset?.av || p.av;
      savePlayers(); closeSheet(); renderHome(); toast('Saved');
    };
    s.querySelector('#e-save').addEventListener('click', save);
    s.querySelector('#e-nm').addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    armed(s.querySelector('#e-reset'), 'Tap again to clear', () => {
      PICS.forEach((pic) => store.del(pkey(pic.id, p.id))); closeSheet();
      if (G && p.id === pid()) openPicture(G.pic.id, true); renderHome(); toast('Pictures cleared for ' + p.name);
    });
    const rm = s.querySelector('#e-remove');
    if (rm) armed(rm, 'Tap again to remove ' + esc(p.name), () => removePlayer(p));
  }, { cancel: true, title: 'Edit ' + p.name });
}
function removePlayer(p) {
  store.keys().forEach((k) => { if (k.startsWith(`tm:p:${p.id}:`)) store.del(k); });
  store.del('tm:u:' + p.id); store.del('tm:w:' + p.id);
  players = players.filter((x) => x.id !== p.id);
  if (curId === p.id) curId = players[0] && players[0].id;
  savePlayers(); closeSheet(); go(''); renderHome();
}
// the first player's name, or another player; switching players is in Settings
function playerSheet(first) {
  if (players.length >= pay.maxPlayers()) { if (pay.showUpsell()) plusSheet('players'); return; }
  const firstRun = first && !players.length;
  openSheet(`
    ${firstRun ? `<img class="moth" src="${spriteURL('moth', 8)}" alt=""><h3>Who’s colouring?</h3><p>Each player gets their own pictures and progress.</p>` : ''}
    <div class="gl">NAME</div>
    <input type="text" id="pname" maxlength="16" placeholder="Name" autocomplete="off" aria-label="Player name">
    <div class="gl">PICTURE</div>
    ${avatarPicker(AVATARS[players.length % AVATARS.length])}
    <button class="btn pri" id="padd">${players.length ? 'Add player' : 'Start colouring'}</button>
    ${firstRun ? '<button class="btn" id="pskip">Skip for now</button>' : ''}
  `, (s) => {
    pickAvatar(s);
    const add = (name) => {
      const av = (s.querySelector('.avs .av[aria-pressed=true]') || {}).dataset?.av || 'fox';
      const p = { id: Math.random().toString(36).slice(2, 8), name: (name || '').trim().slice(0, 16) || `Player ${players.length + 1}`, av };
      players.push(p); curId = p.id; savePlayers(); markKnown(p.id); keepData(); closeSheet(); if (location.hash) route(); else renderHome();
    };
    s.querySelector('#padd').addEventListener('click', () => add(s.querySelector('#pname').value));
    const n = s.querySelector('#pname'); n.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(n.value); });
    const k = s.querySelector('#pskip'); if (k) k.addEventListener('click', () => add(''));
  }, firstRun ? { lock: true } : { cancel: true, title: 'Add a player' });
}
const onTheGo = (p) => BASE.filter((pic) => { const g = loadProgress(pic, p.id); return g.order.length && !g.done; }).length;

// ============================================================ settings sheet
function settingsSheet() {
  const p = player();
  const tog = (id, on, label, sub) => `<div class="set"><div>${label}<small>${sub}</small></div><button class="tog" id="${id}" role="switch" aria-checked="${on}" aria-label="${label}"></button></div>`;
  const row = (id, label, sub, cls = '') => `<button class="set ${cls}" id="${id}"><div>${label}${sub ? `<small>${sub}</small>` : ''}</div>${ICON('next')}</button>`;
  const canAdd = players.length < pay.maxPlayers();
  openSheet(`
    ${players.length ? `<div class="gl">PLAYERS</div>
    <div class="grp">${players.map((x) => { const n = onTheGo(x), cur = p && x.id === p.id; return `<button class="set" data-pl="${x.id}" aria-label="${cur ? `Edit ${esc(x.name)}` : `Colour as ${esc(x.name)}`}"><span class="av ${cur ? 'cur' : ''}"><img src="${spriteURL(x.av, 8)}" alt=""></span><div>${esc(x.name)}<small>${n ? `${n} picture${n > 1 ? 's' : ''} on the go` : 'Nothing on the go'}</small></div>${cur ? '<span class="now">Playing now</span>' : ''}${ICON('next')}</button>`; }).join('')}${canAdd ? `<button class="set addrow" id="s-add">${ICON('plus')}Add a player</button>` : ''}</div>` : ''}
    ${!canAdd && pay.showUpsell() ? '<button class="addp" id="s-plusp">More players with Plus</button>' : ''}
    <div class="gl">COLOURING</div>
    <div class="grp">
      ${tog('s-sound', settings.sound, 'Sounds', 'Little pops while you colour')}
      ${tog('s-big', settings.big, 'Big numbers', 'Easier to read')}
      ${tog('s-calm', settings.calm, 'Calm mode', 'No confetti or moving camera')}
      ${p ? tog('s-gentle', !!p.gentle, 'Gentle hints', `${ER.gentleFinds} free Finds a day for ${esc(p.name)}`) : ''}
    </div>
    <div class="gl">THIS DEVICE</div>
    <div class="grp">
      ${row('s-backup', 'Back up', 'Keep a copy of every player’s pictures')}
      ${row('s-restore', 'Restore', 'Bring pictures from another device')}
      ${G && G.pic.user ? row('s-delpic', 'Delete this photo picture', '', 'warn') : ''}
    </div>
    <div id="s-box"></div>
    <p class="note">${!store.ok ? 'This browser isn’t letting Tilemoth save, so progress is lost when the page closes.'
      : standalone() ? 'Pictures are saved on this device only. Back up to keep a copy or move them to another device.'
      : 'To add Tilemoth to the Home Screen, tap Share in Safari, then Add to Home Screen. It then opens full screen and works offline. The Home Screen app keeps its own pictures, so Back up here and Restore there to bring them across.'}</p>
    ${pay.enabled() ? `<div class="gl">TILEMOTH PLUS</div>${pay.plus() ? '<p class="note">Plus is on for this device. Thank you!</p>' : '<button class="btn" id="s-plus">See Tilemoth Plus</button>'}` : ''}
    <p class="sfoot">Saved on this device only${window.TM_SW ? ' · <a href="privacy.html" target="_blank" rel="noopener">Privacy</a>' : ''}${window.TM_VERSION ? ` · Version ${esc(window.TM_VERSION)}` : ''}</p>
  `, (s) => {
    s.querySelectorAll('[data-pl]').forEach((b) => b.addEventListener('click', () => {
      const x = players.find((q) => q.id === b.dataset.pl); if (!x) return;
      if (p && x.id === p.id) { editPlayerSheet(x); return; }
      if (G) flushSave();
      curId = x.id; savePlayers(); closeSheet(); toast(`Colouring as ${x.name}`); go(''); renderHome();
    }));
    const ad = s.querySelector('#s-add'); if (ad) ad.addEventListener('click', () => playerSheet(false));
    const pp = s.querySelector('#s-plusp'); if (pp) pp.addEventListener('click', () => plusSheet('players'));
    const dp = s.querySelector('#s-delpic');
    if (dp) armed(dp, '<div>Tap again to delete</div>', () => { const id = G.pic.id; G = null; deleteUserPic(id); closeSheet(); go(''); });
    const bindTog = (id, key, after) => s.querySelector('#' + id).addEventListener('click', (e) => {
      settings[key] = !settings[key]; e.currentTarget.setAttribute('aria-checked', settings[key]); saveSettings(); after && after();
    });
    bindTog('s-sound', 'sound', () => { settings.sound && sound.unlock(); });
    bindTog('s-big', 'big', () => G && requestDraw());
    bindTog('s-calm', 'calm', () => document.documentElement.classList.toggle('calm', settings.calm));
    const gt = s.querySelector('#s-gentle');
    if (gt) gt.addEventListener('click', () => { p.gentle = !p.gentle; gt.setAttribute('aria-checked', p.gentle); savePlayers(); if (p.gentle) eco.boost(p.id, ER.gentleFinds); if (G) findUI(); });
    const pl = s.querySelector('#s-plus'); if (pl) pl.addEventListener('click', () => plusSheet(''));
    s.querySelector('#s-backup').addEventListener('click', () => {
      G && flushSave();
      const data = {}; store.keys().forEach((k) => (data[k] = store.get(k)));
      const code = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
      s.querySelector('#s-box').innerHTML = `<p class="note">Copy this code and keep it somewhere safe. Paste it into Restore on any device.</p><textarea id="s-code" readonly aria-label="Backup code">${code}</textarea><button class="btn" id="s-copy">Copy code</button>`;
      s.querySelector('#s-copy').addEventListener('click', async () => {
        const ta = s.querySelector('#s-code');
        try { await navigator.clipboard.writeText(ta.value); toast('Backup code copied'); } catch (e) { ta.select(); toast('Select the code and copy it'); }
      });
    });
    s.querySelector('#s-restore').addEventListener('click', () => {
      s.querySelector('#s-box').innerHTML = `<p class="note">Paste a backup code. This replaces the pictures on this device.</p><textarea id="s-in" aria-label="Paste backup code"></textarea><button class="btn pri" id="s-go">Restore pictures</button>`;
      s.querySelector('#s-go').addEventListener('click', () => {
        try {
          const data = JSON.parse(decodeURIComponent(escape(atob(s.querySelector('#s-in').value.trim()))));
          if (!data || typeof data !== 'object' || !data['tm:players']) throw 0;
          store.keys().forEach((k) => store.del(k));
          Object.keys(data).forEach((k) => { if (k.startsWith('tm:') && typeof data[k] === 'string') store.set(k, data[k]); });
          players = jget('tm:players', []); curId = store.get('tm:cur');
          Object.assign(settings, jget('tm:settings', {}));
          migrate(); players.forEach((x) => eco.forget(x.id));
          closeSheet(); go(''); renderHome(); toast('Pictures restored');
        } catch (e) { toast('That code didn’t work. Check it was copied in full.'); }
      });
    });
  }, { title: 'Settings' });
}

// ============================================================ daily picture and new pictures
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayNum = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
// one built-in picture a day, the same for everyone on that date, skipping ones this player has finished
function dailyPicture(pid) {
  // a published picture dated today is everyone's picture of the day; the easiest one if there are several
  const today = FEED.filter((p) => p.date === dayKey()).sort((a, b) => a.tier - b.tier)[0];
  if (today) return today;
  const pool = BASE.filter((p) => p.tier <= 3);
  const start = (dayNum() * 7919) % pool.length;
  for (let d = 0; d < pool.length; d++) { const p = pool[(start + d) % pool.length]; if (!loadProgress(p, pid).done) return p; }
  return pool[start];
}
// pictures this player hasn't seen yet are marked NEW; a new player starts having seen everything
const knownKey = (pid) => 'tm:k:' + pid;
function markKnown(pid) { if (!jget(knownKey(pid), null)) jset(knownKey(pid), BASE.map((p) => p.id)); }
// a published picture stays NEW for two weeks, so a new player isn't greeted by a wall of badges
const NEW_DAYS = 14;
function isNew(pic, pid) {
  const k = jget(knownKey(pid), null);
  if (!k || pic.user || k.includes(pic.id)) return false;
  return !pic.feed || pic.date >= dayKey(new Date(Date.now() - NEW_DAYS * 864e5));
}
function markSeen(pic, pid) { const k = jget(knownKey(pid), null); if (k && !k.includes(pic.id)) { k.push(pic.id); jset(knownKey(pid), k); } }

// ============================================================ Moondust and Tilemoth Plus
const CFG = window.TM_CONFIG || { payments: false, provider: 'none' };
const pay = TM_PAY.create({
  enabled: !!CFG.payments, provider: CFG.provider, load: () => jget('tm:ent', null), save: (e) => jset('tm:ent', e),
  weekNum: () => TM_ECO.weekOf(dayNum()), catalog: BASE.map((p) => ({ id: p.id, tier: p.tier })),
});
const eco = TM_ECO.create({
  load: (pid) => jget('tm:w:' + pid, null), save: (pid, w) => { if (!jset('tm:w:' + pid, w)) storageFull(); },
  today: () => dayKey(), dayNum: () => dayNum(), plus: () => pay.plus(),
  gentle: (pid) => !!(players.find((x) => x.id === pid) || {}).gentle,
});
const ER = TM_ECO.R;
const pid = () => (player() ? player().id : null);
const mothURL = (id, scale = 6) => {
  const m = TM_ECO.MOTHS.find((x) => x.id === id) || TM_ECO.MOTHS[0];
  const key = 'moth-' + m.id;
  if (!SPRITES[key]) SPRITES[key] = { pal: Object.assign({}, SPRITES.moth.pal, m.pal), rows: SPRITES.moth.rows };
  return spriteURL(key, scale);
};
// The Moondust count rolls to its new value: digits roll up when it grows and down when it's spent, and
// changes that come close together join one roll. With Calm or reduced motion the number just changes.
// Screen readers hear one update when the count settles, never each step.
const jarRoll = { shown: null, from: 0, to: 0, t0: 0, raf: 0, dir: 0, said: 0, sayT: 0, last: 0 };
function jarText(el, n, dir) {
  const span = el.querySelector('.dn'), text = n.toLocaleString(), old = span.dataset.v || '';
  span.dataset.v = text;
  if (!dir || old.length !== text.length) { span.innerHTML = [...text].map((c) => `<i><b>${c}</b></i>`).join(''); return; }
  [...text].forEach((c, k) => {
    if (c === old[k]) return;
    const cell = span.children[k], was = cell.lastElementChild, b = document.createElement('b');
    b.textContent = c; b.className = dir > 0 ? 'iu' : 'id'; if (was) { was.className = dir > 0 ? 'ou' : 'od'; setTimeout(() => was.remove(), 220); }
    cell.appendChild(b);
  });
}
function jarUI(rollTo) {
  const id = pid(), n = id ? eco.wallet(id).dust : 0;
  ['jar', 'jar2'].forEach((j) => { const b = $(j); if (!b) return; b.style.display = id ? '' : 'none'; b.setAttribute('aria-label', `${n} Moondust. Moths and Finds`); });
  const on = $('play').classList.contains('on') ? $('jar2') : $('jar'), other = on === $('jar') ? $('jar2') : $('jar');
  if (other) jarText(other, n, 0);
  if (!rollTo || calm() || jarRoll.shown === null) { cancelAnimationFrame(jarRoll.raf); jarRoll.raf = 0; jarRoll.shown = n; if (on) jarText(on, n, 0); return; }
  // join a roll that is still going: carry on from the number on screen to the new one
  Object.assign(jarRoll, { from: jarRoll.shown, to: n, t0: now(), dir: Math.sign(n - jarRoll.shown) });
  // digits are all one width, and the counter holds the width of the longer number until the roll ends
  const span = on.querySelector('.dn'); span.style.minWidth = Math.max(jarRoll.from.toLocaleString().length, n.toLocaleString().length) + 'ch';
  const dur = clamp(260 + Math.abs(n - jarRoll.from) * 30, 300, 900);
  const step = () => {
    const k = clamp((now() - jarRoll.t0) / dur, 0, 1), e = 1 - (1 - k) * (1 - k);
    const v = Math.round(jarRoll.from + (jarRoll.to - jarRoll.from) * e);
    // a step at most every 70ms, so each digit has time to roll in
    if (v !== jarRoll.shown && (now() - jarRoll.last > 70 || k === 1)) { jarRoll.shown = v; jarRoll.last = now(); jarText(on, v, jarRoll.dir); }
    jarRoll.raf = k < 1 || jarRoll.shown !== jarRoll.to ? requestAnimationFrame(step) : 0;
    if (!jarRoll.raf) span.style.minWidth = '';
  };
  cancelAnimationFrame(jarRoll.raf); jarRoll.raf = requestAnimationFrame(step);
}
// Moondust earned or spent: the count rolls, the reason (if it tells you something) goes on the message line,
// and a screen reader hears the change once, after quick changes have settled
function earnFx(n, label) {
  if (!n) { jarUI(); return; }
  jarUI(true);
  if (label) toast(label);
  jarRoll.said += n; clearTimeout(jarRoll.sayT);
  jarRoll.sayT = setTimeout(() => { const d = jarRoll.said; jarRoll.said = 0; const id = pid(); if (!d || !id) return; $('jar-live').textContent = `${d > 0 ? d + ' Moondust earned' : -d + ' Moondust spent'}. ${eco.wallet(id).dust} now.`; }, 900);
}
// the companion moth sits in the top bar between the buttons, off the picture, flies to whatever Find picks,
// and hops when a colour is finished.
const comp = { busy: 0 };
function compUI() {
  const c = $('comp'), id = pid(); if (!c) return;
  if (!id) { c.classList.remove('on'); c.style.display = 'none'; return; }
  c.style.display = ''; c.querySelector('img').src = mothURL(eco.wallet(id).comp, 3);
}
// it perches in the middle of the screen if that's clear of the buttons either side, else in the middle of the gap
// between them, and stays hidden when the gap is too narrow (a long percentage and four-digit Moondust on a small phone)
function compPerch() {
  const r = $('back').getBoundingClientRect(), j = $('jar2').getBoundingClientRect(), sr = stage.getBoundingClientRect();
  const left = r.right - sr.left + 6, right = j.left - sr.left - 6, w = 36;
  const x = right - left < w ? 0 : clamp(VW / 2 - w / 2, left, right - w);
  return { x, y: r.top - sr.top + (r.height - 30) / 2, ok: right - left >= w };
}
function compPlace() {
  if (!G || comp.busy || !pid()) return;
  const c = $('comp'), p = compPerch();
  c.classList.remove('fly'); c.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
  c.classList.toggle('on', p.ok);
}
function compFly(x, y, stay) {
  if (calm() || !pid() || !G) return;
  const c = $('comp'), tok = ++comp.busy;
  mothStill(c.querySelector('img'), mothTaps.comp);
  c.classList.add('fly', 'on'); c.style.transform = `translate(${(x - 18).toFixed(1)}px,${(y - 30).toFixed(1)}px)`;
  setTimeout(() => {
    if (comp.busy !== tok || !G) return;
    const p = compPerch();
    c.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`; if (!p.ok) c.classList.remove('on');
    setTimeout(() => { if (comp.busy === tok) { comp.busy = 0; compPlace(); } }, 600);
  }, 600 + stay);
}
function compHop() {
  if (calm()) return; const c = $('comp'); if (!c.classList.contains('on')) return;
  mothStill(c.querySelector('img'), mothTaps.comp);
  c.classList.remove('hop'); void c.offsetWidth; c.classList.add('hop'); setTimeout(() => c.classList.remove('hop'), 950);
}
// Tap a moth (the logo on Pictures, or the companion in the top bar) and it takes a little flight and lands back
// where it was, a different move each time. A tap while it's flying waits for it to land, then it goes again
// once; more taps than that are dropped, and a timer always lands it, so it can't get stuck. It earns nothing.
const MOTH_MOVES = ['mt-loop', 'mt-dart', 'mt-hop'], MOTH_MS = 1150;
const mothTaps = { logo: { n: 0 }, comp: { n: 0 } };
function mothStill(img, st) {
  clearTimeout(st.t); st.t = 0; st.on = st.queued = false;
  if (img) img.classList.remove('mt', ...MOTH_MOVES);
}
function mothTap(img, st) {
  if (!img || calm()) return;
  if (st.on) { st.queued = true; return; }
  st.on = true; img.classList.add('mt', MOTH_MOVES[st.n++ % MOTH_MOVES.length]);
  st.t = setTimeout(() => { const again = st.queued; mothStill(img, st); if (again) mothTap(img, st); }, MOTH_MS);
}
$('logo').addEventListener('click', (e) => mothTap(e.currentTarget, mothTaps.logo));
// the companion only answers while it sits in its place: never mid-flight to a Find
$('comp').addEventListener('click', (e) => { const c = e.currentTarget; if (comp.busy || !c.classList.contains('on')) return; mothTap(c.querySelector('img'), mothTaps.comp); });
let storageWarned = false;
function storageFull() { if (!storageWarned && store.ok) { storageWarned = true; toast('This device is out of room to save. Back up in Settings to be safe.'); } }

// ============================================================ home / gallery
function thumb(pic, order, w = pic.w, h = pic.h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); if (!x) return c;
  const img = x.createImageData(w, h), filled = new Uint8Array(pic.cells.length);
  order.forEach((i) => (filled[i] = 1));
  const tints = pic.colors.map((col) => rgb(mix(col, '#ffffff', 0.68))), full = pic.colors.map(rgb);
  for (let i = 0; i < pic.cells.length; i++) {
    const k = pic.cells[i]; if (k < 0) continue;
    const v = filled[i] ? full[k] : tints[k];
    img.data.set([v[0], v[1], v[2], 255], i * 4);
  }
  x.putImageData(img, 0, 0); return c;
}
// sections of the pictures screen: quick ones and the next step up as rows of tiles, the big ones as cards.
// No time estimates: Fill and hold to drag make them wrong, so each line says what sets the section apart.
const SECTIONS = [
  { tier: 0, name: 'Quick ones', sub: 'Small and simple', row: true },
  { tier: 1, name: 'Getting good', sub: 'A bit more detail', row: true },
  { tier: 2, name: 'Big ones', sub: 'Lots of detail' },
  { tier: 3, name: 'Masterpieces', sub: 'The most detail' },
  { tier: 4, name: 'Your pictures', sub: 'Made from your photos', row: true },
];
const allCells = (pic) => [...Array(pic.cells.length).keys()];
let homeTab = 'pictures';
function renderHome() {
  syncUser();
  const p = player();
  const who = $('who');
  who.style.display = p ? '' : 'none';
  if (p) { who.querySelector('img').src = spriteURL(p.av, 8); who.setAttribute('aria-label', `${p.name}: players and settings`); }
  jarUI();
  const prog = {};
  PICS.forEach((pic) => { prog[pic.id] = loadProgress(pic); });
  const finished = PICS.filter((pic) => prog[pic.id].done);
  $('tab-gal').textContent = finished.length ? `Gallery · ${finished.length}` : 'Gallery';
  ['pics', 'gal'].forEach((t) => $('tab-' + t).setAttribute('aria-selected', (t === 'pics') === (homeTab === 'pictures')));
  const onPics = homeTab === 'pictures';
  $('cont').hidden = $('gal').hidden = !onPics; $('galw').hidden = onPics;
  $('mk').style.display = p ? '' : 'none';
  if (onPics) renderPictures(p, prog); else renderGallery(p, prog, finished);
}
function renderPictures(p, prog) {
  // keep going: the picture coloured most recently and not finished
  let best = null;
  PICS.forEach((pic) => { const g = prog[pic.id]; if (!g.done && g.order.length && (!best || g.t > prog[best.id].t)) best = pic; });
  const cont = $('cont'); cont.innerHTML = '';
  if (best) {
    const g = prog[best.id], pct = Math.floor((g.order.length / paintable(best)) * 100);
    cont.innerHTML = `<button class="continue" data-id="${best.id}" aria-label="Keep going: ${esc(best.name)}, ${pct}%"><div class="th"></div><div class="tx"><small>Keep going</small><b>${esc(best.name)}</b><div class="pr"><div class="bar"><i style="width:${pct}%"></i></div>${pct}%</div></div><span class="go">Continue</span></button>`;
    cont.querySelector('.th').appendChild(thumb(best, g.order));
  }
  // today's picture
  if (p) {
    const dp = dailyPicture(p.id), dg = prog[dp.id] || loadProgress(dp);
    const done = dg.done && (dg.t && dayKey(new Date(dg.t)) === dayKey());
    const pct = Math.floor((dg.order.length / paintable(dp)) * 100);
    cont.insertAdjacentHTML('beforeend', `<button class="continue daily" data-id="${dp.id}" aria-label="Today's picture: ${esc(dp.name)}${done ? ', finished' : ''}"><div class="th"></div><div class="tx"><small>${done ? 'Done for today' : 'Today’s picture'}</small><b>${esc(dp.name)}</b><small class="sub">${done ? 'A new one comes tomorrow' : `${ICON('dust')}+${ER.daily} Moondust`}</small></div><span class="go">${done ? ICON('check') : pct ? 'Continue' : 'Start'}</span></button>`);
    cont.querySelector('.daily .th').appendChild(thumb(dp, dg.done || !dg.order.length ? allCells(dp) : dg.order));
  }
  if (p) cont.insertAdjacentHTML('beforeend', eventsHTML(p.id));
  // once, after Fills changed: say what came back
  if (p) { const back = eco.takeFillRefund(p.id); if (back) toast(`Fills are now ${ER.fillFree} free a day, then ${ER.fill} Moondust each. ${back} Moondust back for your extra Fills`, 4200); }
  const gal = $('gal'); gal.innerHTML = '';
  // your own pictures always come first, in one row, so the way to make one never moves
  const order = [SECTIONS[4], ...SECTIONS.slice(0, 4)];
  order.forEach((sec) => {
    const pics = PICS.filter((x) => x.tier === sec.tier);
    if (sec.tier === 4 && !p) return;
    if (!pics.length && sec.tier !== 4) return;
    const el = document.createElement('section');
    el.innerHTML = `<div class="tier"><h2>${sec.name}</h2><span>${sec.sub}</span></div><div class="${sec.row ? 'row' : 'grid'}${sec.tier === 4 ? ' mine' : ''}"></div>`;
    const box = el.lastChild;
    // the way to make another is always the first card, not only while there are none
    if (sec.tier === 4) box.insertAdjacentHTML('beforeend', `<button class="tile make" id="mk3" aria-label="From a photo: make a picture from a photo"><div class="th">${ICON('photo')}</div><b>From a photo</b></button>`);
    pics.forEach((pic) => {
      const g = prog[pic.id], n = g.order.length, tot = paintable(pic), pct = Math.floor((n / tot) * 100);
      const status = g.done ? 'Finished' : n ? `${pct}% done` : `${pic.colors.length} colours`;
      const fresh = p && !n && !g.done && isNew(pic, p.id);
      const locked = !pay.canContinue(pic, n > 0 || g.done);
      const b = document.createElement('button');
      b.className = (sec.row ? 'tile' : 'card') + (locked ? ' locked' : ''); b.dataset.id = pic.id;
      b.setAttribute('aria-label', `${fresh ? 'New: ' : ''}${pic.name}, ${sec.name}, ${status}${locked ? ', with Tilemoth Plus' : ''}`);
      const marks = `${g.done ? `<span class="ok">${ICON('check')}</span>` : ''}${locked ? `<span class="plus-tag">${ICON('lock')}Plus</span>` : ''}`;
      // a row tile: the picture, then its name, and a thin bar while it's on the go
      if (sec.row) b.innerHTML = `<div class="th">${fresh ? '<span class="new">NEW</span>' : ''}${marks}</div><b>${esc(pic.name)}</b>${n && !g.done ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}`;
      else b.innerHTML = `${fresh ? '<span class="new">NEW</span>' : ''}<div class="th"></div><div class="meta"><b>${esc(pic.name)}</b><small class="${g.done ? 'fin' : ''}">${status}</small>${n && !g.done ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}</div>${marks}`;
      // a picture not started yet shows in full colour, so you can see what you'll make
      const t = thumb(pic, g.done || !n ? allCells(pic) : g.order);
      b.querySelector('.th').prepend(t);
      box.appendChild(b);
    });
    gal.appendChild(el);
  });
}
// finished pictures, newest first, by when they were finished
function renderGallery(p, prog, finished) {
  const box = $('galw'), id = p && p.id;
  if (!p) { box.innerHTML = ''; return; }
  const w = eco.wallet(id), list = finished.slice().sort((a, b) => prog[b.id].t - prog[a.id].t);
  const sq = list.reduce((a, pic) => a + paintable(pic), 0), found = list.filter((pic) => w.cards.includes(pic.id)).length;
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const when = (t) => { const d = Math.round((t0 - new Date(t).setHours(0, 0, 0, 0)) / 864e5); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? new Date(t).toLocaleDateString('en-AU', { weekday: 'long' }) : new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }); };
  const recent = list.filter((pic) => t0 - prog[pic.id].t < 6 * 864e5), older = list.filter((pic) => !recent.includes(pic));
  const tiles = (arr) => `<div class="ggrid">${arr.map((pic) => `<button class="gt" data-view="${pic.id}" aria-label="${esc(pic.name)}, finished ${when(prog[pic.id].t)}"><div class="th">${w.cards.includes(pic.id) ? `<span class="mt"><img src="${mothURL('classic', 3)}" alt=""></span>` : ''}</div><b>${esc(pic.name)}</b><small>${when(prog[pic.id].t)}</small></button>`).join('')}</div>`;
  box.innerHTML = `<div class="ghead"><h2>${esc(p.name)}’s gallery</h2><p>${list.length} finished · ${sq.toLocaleString()} squares · ${found} moth${found === 1 ? '' : 's'} found</p></div>
    ${list.length ? `${recent.length ? `<div class="gsec">This week</div>${tiles(recent)}` : ''}${older.length ? `<div class="gsec">Earlier</div>${tiles(older)}` : ''}`
      : `<div class="empty"><img src="${mothURL('classic', 6)}" alt="">Finished pictures land here, ready to replay and share.</div>`}
    <button class="mbook" id="mbook"><img src="${mothURL('classic', 4)}" alt=""><span><b>Mothbook · ${w.cards.length} of ${BASE.length} found</b><small>A moth tag means you found its moth</small></span>${ICON('next')}</button>`;
  box.querySelectorAll('[data-view]').forEach((b) => b.querySelector('.th').appendChild(thumb(picById(b.dataset.view), allCells(picById(b.dataset.view)))));
  box._list = list.map((pic) => pic.id); box._when = (pid2) => when(prog[pid2].t);
}
// photo pictures this device keeps for each player; at the limit we say so, and never drop one quietly
const MAX_PHOTOS = 24;
// two colours closer than this (in OKLab, where about 0.02 is the smallest step most eyes can see) become one
const SAME_COLOUR = 0.02;
// near black, on a phone screen, colours that far apart still look the same
const DARK = 0.35, SAME_DARK = 0.03;
// a lone square in a detailed photo picture this close to the squares around it takes their colour
const NEAR_COLOUR = 0.05;
const userList = () => { try { return JSON.parse(store.get(ukey()) || '[]') || []; } catch (err) { return []; } };
function photosFullSheet() {
  openSheet(`<p class="mk-sub">You’ve kept ${MAX_PHOTOS} photo pictures, which is as many as this device holds for each player.</p>
    <p class="hint">To make room, open one under Your pictures and choose Delete this photo picture in its settings.</p>
    <button class="btn pri" id="pf-ok">OK</button>`, (sh) => sh.querySelector('#pf-ok').addEventListener('click', closeSheet), { title: 'No room for a new photo' });
}
const photoPick = () => {
  const made = userList().length;
  if (!pay.photoAllowed(made)) { plusSheet('photo'); return; }
  if (made >= MAX_PHOTOS) { photosFullSheet(); return; }
  if (camOK()) { camOpen(); return; }
  $('photo').value = ''; $('photo').click();
};
$('home').addEventListener('click', (e) => {
  if (e.target.closest('#mk, #mk3')) { photoPick(); return; }
  if (e.target.closest('#mbook')) { shopSheet(); return; }
  const v = e.target.closest('[data-view]'); if (v) { openViewer(v.dataset.view); return; }
  const b = e.target.closest('[data-id]'); if (b) { sound.unlock(); if (b.classList.contains('locked')) { plusSheet('picture'); return; } go(b.dataset.id); }
});
$('tab-pics').addEventListener('click', () => { homeTab = 'pictures'; renderHome(); $('home').scrollTop = 0; });
$('tab-gal').addEventListener('click', () => { homeTab = 'gallery'; renderHome(); $('home').scrollTop = 0; });
$('home').addEventListener('scroll', () => document.querySelector('#home .top').classList.toggle('edge', $('home').scrollTop > 4), { passive: true });
$('who').addEventListener('click', () => settingsSheet());
$('jar').addEventListener('click', () => shopSheet());
$('jar2').addEventListener('click', () => shopSheet());
$('gear2').addEventListener('click', settingsSheet);

// ============================================================ play state
let G = null; // current game
const cv = $('cv'), stage = $('stage');
let ctx = null, dpr = 1, VW = 0, VH = 0;
const view = { s: 20, ox: 0, oy: 0 };
let saveTimer = 0;

function openPicture(id, fresh) {
  const pic = picById(id); if (!pic) return go('');
  if (!pay.canContinue(pic, loadProgress(pic).order.length > 0)) { go(''); setTimeout(() => plusSheet('picture'), 60); return; }
  if (G && G.pic.id !== id) flushSave();
  if (player()) markSeen(pic, player().id);
  const prog = fresh ? { order: [], helped: [], done: false } : loadProgress(pic);
  const n = pic.cells.length;
  const filled = new Uint8Array(n);
  prog.order.forEach((i) => (filled[i] = 1));
  const helped = new Uint8Array(n);
  prog.helped.forEach((i) => (helped[i] = 1));
  const remain = pic.counts.slice();
  prog.order.forEach((i) => remain[pic.cells[i]]--);
  G = {
    pic, filled, helped, order: prog.order.slice(), remain, left: remain.reduce((a, b) => a + b, 0), done: prog.done || false,
    sel: 0, greys: greysFor(pic), anims: [], ring: null, hold: null, gridA: 1, brush: null, sparks: [], stroke: [],
    art: document.createElement('canvas'), dirty: true, lastFind: -1,
    // the chosen colour's squares, one pixel each, light and deep violet; and the number tiles (see draw)
    selL: document.createElement('canvas'), selD: document.createElement('canvas'), selK: -1,
    nt: { s: 0, key: '', tc: 0, tiles: new Map(), seenS: 0, zoomT: 0 },
  };
  if (G.left === 0) G.done = true;
  G.daily = !!(player() && !pic.user && dailyPicture(player().id).id === pic.id);
  G.moth = pic.user ? -1 : TM_ECO.mothCell(pic); G.own = 0; G.mothHit = false;
  G.art.width = pic.w; G.art.height = pic.h; G.actx = G.art.getContext('2d');
  // a photo picture also keeps a white wash layer: white over each unpainted square, drawn once the numbers show
  G.wash = null; if (pic.user) { G.wash = document.createElement('canvas'); G.wash.width = pic.w; G.wash.height = pic.h; G.wctx = G.wash.getContext('2d'); }
  G.sel = Math.max(0, remain.findIndex((r) => r > 0));
  rebuildArt();
  G.msg = null; $('play').classList.remove('finished'); $('play').setAttribute('aria-label', pic.name);
  buildSwatches(); updateProgressUI(); jarUI(); compUI(); findUI(); fillUI(); closePower();
  if (G.done) { showFinish(false); return; }
  show('play');
  resize();
  openView();
  // first time: say how colouring works; the first three pictures: say whether Fill is on (it sits beside the picture, so not every time)
  if (!settings.seenColour) { settings.seenColour = true; saveSettings(); toast(`Tap or drag across every ${G.sel + 1} to paint it`, 3200); }
  $('tip').classList.remove('on');
  if (!G.coached && (settings.fillTips || 0) < 3) { G.coached = true; settings.fillTips = (settings.fillTips || 0) + 1; saveSettings(); tipUI(2600); }
}
function rebuildArt() {
  const { pic, actx } = G; G.selK = -1; G.nt.tiles.clear(); if (!actx) return;
  const img = actx.createImageData(pic.w, pic.h);
  const full = pic.colors.map(rgb), gr = G.greys.map(rgb);
  for (let i = 0; i < pic.cells.length; i++) {
    const k = pic.cells[i]; if (k < 0) continue;
    const v = G.filled[i] ? full[k] : gr[k];
    img.data.set([v[0], v[1], v[2], 255], i * 4);
  }
  actx.putImageData(img, 0, 0);
  if (G.wctx) {
    const wi = G.wctx.createImageData(pic.w, pic.h);
    for (let i = 0; i < pic.cells.length; i++) if (pic.cells[i] >= 0 && !G.filled[i]) wi.data.set([255, 255, 255, 219], i * 4);
    G.wctx.putImageData(wi, 0, 0);
  }
}
function paintArtCell(i, filled) {
  const { pic, actx } = G; if (!actx) return;
  actx.fillStyle = filled ? pic.colors[pic.cells[i]] : G.greys[pic.cells[i]];
  actx.fillRect(i % pic.w, (i / pic.w) | 0, 1, 1);
  const x = i % pic.w, y = (i / pic.w) | 0;
  if (G.wctx) { if (filled) G.wctx.clearRect(x, y, 1, 1); else { G.wctx.fillStyle = 'rgba(255,255,255,.86)'; G.wctx.fillRect(x, y, 1, 1); } }
  if (pic.cells[i] === G.selK) [[G.selL, SEL_LIGHT], [G.selD, SEL_DEEP]].forEach(([c, col]) => { const m = c.getContext('2d'); if (!m) return; if (filled) m.clearRect(x, y, 1, 1); else { m.fillStyle = col; m.fillRect(x, y, 1, 1); } });
  if (G.nt.tc) G.nt.tiles.delete(`${(x / G.nt.tc) | 0},${(y / G.nt.tc) | 0}`);
}
// the chosen colour's unpainted squares, as two one-pixel-a-square layers (light, and deep for when numbers fade)
const SEL_LIGHT = '#dcd4ff', SEL_DEEP = '#7a62f3';
function buildSelMask() {
  const { pic } = G; G.selK = G.sel;
  for (const [c, col] of [[G.selL, SEL_LIGHT], [G.selD, SEL_DEEP]]) {
    c.width = pic.w; c.height = pic.h; const m = c.getContext('2d'); if (!m) continue;
    const img = m.createImageData(pic.w, pic.h), v = rgb(col);
    for (let i = 0; i < pic.cells.length; i++) if (pic.cells[i] === G.sel && !G.filled[i]) img.data.set([v[0], v[1], v[2], 255], i * 4);
    m.putImageData(img, 0, 0);
  }
}
// Numbers and the grid are drawn into tiles of squares, each tile once, then reused as the picture moves: there can
// be thousands of numbers on screen, and drawing each every frame made panning slow. Painting a square redraws only
// its tile. While the picture zooms, the tiles from the last size are stretched to fit, and redrawn sharp at the
// new size once it holds still for a moment.
const NT_PX = 256, NT_SETTLE = 150;
function numTile(tx, ty) {
  const { pic } = G, nt = G.nt, s = nt.s, tc = nt.tc, c = document.createElement('canvas');
  c.width = c.height = Math.ceil(tc * s * dpr); const x = c.getContext('2d'); if (!x) return c;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cx0 = tx * tc, cy0 = ty * tc, cx1 = Math.min(pic.w, cx0 + tc), cy1 = Math.min(pic.h, cy0 + tc);
  // a fine outline round each square still to paint; painted colour reads as one flat area
  x.strokeStyle = 'rgba(42,36,51,.07)'; x.lineWidth = 1; x.beginPath();
  for (let y = cy0; y < cy1; y++) for (let X = cx0; X < cx1; X++) { const i = y * pic.w + X; if (!G.filled[i] && pic.cells[i] >= 0) x.rect((X - cx0) * s + 0.5, (y - cy0) * s + 0.5, s - 1, s - 1); }
  x.stroke();
  // each number is drawn once per size, then copied onto whole device pixels so small digits stay sharp
  const gs = pic.colors.map((_, k) => glyph(k + 1, Math.round(numPx(k + 1, s) * dpr), k === G.sel ? 'hl' : 'n'));
  for (let y = cy0; y < cy1; y++) for (let X = cx0; X < cx1; X++) {
    const i = y * pic.w + X, k = pic.cells[i]; if (k < 0 || G.filled[i]) continue;
    const g = gs[k], sz = g.width / dpr;
    x.drawImage(g, Math.round(((X - cx0) * s + (s - sz) / 2) * dpr) / dpr, Math.round(((y - cy0) * s + (s - sz) / 2) * dpr) / dpr, sz, sz);
  }
  return c;
}

// ============================================================ colour bar, label and buttons
// the soft squircle, on a 44-square, grown by o on each side
const SQ = (o = 0) => { const a = -o, b = 44 + o; return `M22 ${a}Q${b} ${a} ${b} 22Q${b} ${b} 22 ${b}Q${a} ${b} ${a} 22Q${a} ${a} 22 ${a}Z`; };
function buildSwatches() {
  const { pic } = G;
  $('sw').innerHTML = pic.colors.map((c, k) => `<button class="s${k >= 9 ? ' two' : ''}" data-k="${k}" style="color:${inkOn(c)}" aria-label="${k + 1}, ${esc(pic.names[k])}"></button>`).join('');
  updateSwatches(true);
}
function chipSVG(k, sel) {
  const c = G.pic.colors[k], dark = inkOn(c) === '#ffffff', pct = 100 - (G.remain[k] / G.pic.counts[k]) * 100;
  return `<svg viewBox="-8 -8 60 60" aria-hidden="true"><path d="${SQ()}" fill="${c}" stroke="rgba(42,36,51,.22)" stroke-width="1.5"/>${sel ? `<path d="${SQ(5)}" fill="none" stroke="var(--accent)" stroke-width="3"/>` : ''}${pct > 0.5 ? `<path d="${SQ(-4.5)}" fill="none" stroke="${dark ? 'rgba(255,255,255,.3)' : 'rgba(42,36,51,.14)'}" stroke-width="3"/><path d="${SQ(-4.5)}" fill="none" stroke="${dark ? '#fff' : '#2a2433'}" stroke-width="3" stroke-linecap="round" pathLength="100" stroke-dasharray="${pct.toFixed(1)} 100"/>` : ''}</svg>`;
}
function updateSwatches(scroll) {
  $('sw').querySelectorAll('.s').forEach((b) => {
    const k = +b.dataset.k, done = G.remain[k] === 0, sel = k === G.sel && !done;
    // a finished colour shrinks out of the bar, so the rest are easy to reach
    b.classList.toggle('gone', done); b.disabled = done;
    b.setAttribute('aria-pressed', sel);
    if (!done) b.innerHTML = `${chipSVG(k, sel)}<span>${k + 1}</span>`;
  });
  labelUI(); fitSw(); setTimeout(fitSw, 350);
  if (scroll) { const s = $('sw').querySelector(`[data-k="${G.sel}"]`); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm() ? 'auto' : 'smooth' }); }
}
// the soft edges hint that the bar scrolls; when every chip fits they would only cut into the first and last
function fitSw() {
  const s = $('sw'); if (!s || typeof s.scrollWidth !== 'number') return;
  s.classList.toggle('fits', s.scrollWidth <= s.clientWidth + 1);
}
$('sw').addEventListener('click', (e) => {
  const b = e.target.closest('.s'); if (!b || b.disabled) return;
  sound.unlock(); G.sel = +b.dataset.k; updateSwatches(true); flashColour(); requestDraw();
});
function wiggle(k) {
  const b = $('sw').querySelector(`[data-k="${k}"]`); if (!b) return;
  b.classList.remove('wiggle'); void b.offsetWidth; b.classList.add('wiggle');
  if (b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm() ? 'auto' : 'smooth' });
}
// the label says what you're colouring, or a short message in violet
// The label only shows for a moment: a message, or the colour's name when you pick it.
// The rings on the colour chips already show what's left.
function labelUI() {
  if (!G) return;
  const el = $('pill'), t = now(), m = G.msg && G.msg.until > t ? G.msg.text : '', f = !m && G.flash && G.flash.until > t ? G.flash.text : '';
  el.classList.toggle('msg', !!m); el.classList.toggle('on', !!(m || f));
  if (m || f) el.textContent = m || f;
}
let flashT = 0;
function flashColour() {
  G.flash = { text: `${G.sel + 1} · ${G.pic.names[G.sel]}`, until: now() + 1200 };
  labelUI(); clearTimeout(flashT); flashT = setTimeout(labelUI, 1220);
}
function updateProgressUI() {
  const tot = paintable(G.pic), pct = Math.floor(((tot - G.left) / tot) * 100);
  cv.setAttribute('aria-label', `${G.pic.name}, ${pct}% coloured`);
  $('pring').setAttribute('stroke-dasharray', `${pct} 100`); $('ppct').textContent = pct + '%';
  $('back').setAttribute('aria-label', `Back to pictures. ${G.pic.name} is ${pct}% coloured`);
}
// Fill on or off, said beside the button for a moment
let tipT = 0;
function tipUI(ms) {
  const t = $('tip'); t.textContent = fillOn() ? 'Fill on' : 'Fill off'; t.classList.add('on');
  clearTimeout(tipT); tipT = setTimeout(() => t.classList.remove('on'), ms);
}

// ============================================================ filling
let strokeN = 0;
// Fill: one tap paints a whole patch. On unless turned off, and remembered.
const fillOn = () => settings.fill !== false;
// Fill uses free Fills, then 1 Moondust a tap: the badge shows free Fills left, or the price once they run out
function fillUI() {
  const b = $('bucket'), n = $('filln'), id = pid(), left = id ? eco.fillsLeft(id) : null;
  b.setAttribute('aria-pressed', fillOn());
  if (!n) return;
  if (left == null) { n.textContent = ''; b.setAttribute('aria-label', 'Fill: one tap paints a whole patch'); return; }
  n.className = 'cnt' + (left ? '' : ' cost');
  n.innerHTML = left ? String(left) : `${ICON('dust')}${ER.fill}`;
  b.setAttribute('aria-label', left ? `Fill: one tap paints a whole patch. ${left} free Fills left` : `Fill: one tap paints a whole patch for ${ER.fill} Moondust`);
}
$('bucket').addEventListener('click', () => {
  const id = pid();
  // with no free Fills and no Moondust, Fill stays off and says how to get more; otherwise turning it on is the
  // person's agreement to spend 1 Moondust a patch once the free ones are gone
  if (!fillOn() && id && eco.fillCost(id).short) {
    toast(`Fill costs ${ER.fill} Moondust now. ${ER.fillFree} free Fills come tomorrow; tap or drag across your colour to paint`, 3400);
    const bb = $('bucket'); bb.classList.remove('wiggle'); void bb.offsetWidth; bb.classList.add('wiggle');
    return;
  }
  settings.fill = !fillOn(); saveSettings(); fillUI(); tipUI(1400);
  if (fillOn() && id && eco.fillsLeft(id) <= 0 && !settings.toldFillCost) { settings.toldFillCost = true; saveSettings(); toast(`Each Fill costs ${ER.fill} Moondust until tomorrow's free ones`, 3000); }
  if (!fillOn() && !settings.toldHold) { settings.toldHold = true; saveSettings(); toast('Fill off. Tap paints one square, or drag across your colour', 3200); }
});
// a Fill tap paints the whole patch and uses a free Fill, or 1 Moondust; a patch of one square needs neither.
// With neither, Fill turns itself off and the tap paints the one square, so the picture never stops.
function fillTap(i) {
  const id = pid();
  if (patchOf(i).length < 2 || !id) return floodFrom(i);
  const r = eco.useFill(id);
  if (r.ok) { if (r.via === 'dust') { earnFx(-r.dust); jarUI(); } const n = floodFrom(i); fillUI(); return n; }
  settings.fill = false; saveSettings(); fillUI();
  toast('Out of Moondust for Fill. Tap or drag across your colour to paint', 3200);
  return fillCell(i) ? 1 : 0;
}
fillUI();
function fillCell(i, animate = true) {
  if (G.filled[i] || G.pic.cells[i] !== G.sel) return false;
  G.filled[i] = 1; G.order.push(i); G.remain[G.sel]--; G.left--;
  // by hand, every square is a tap's worth of effort; a fill counts once (see floodFrom)
  if (!G.helped[i] && !G.flooding) G.own++;
  if (i === G.moth) G.mothHit = true;
  paintArtCell(i, true);
  if (animate && !calm()) G.anims.push({ i, t: now() });
  G.stroke.push(i);
  sound.tick(strokeN++);
  return true;
}
function afterFill() {
  updateProgressUI(); scheduleSave();
  const id = pid();
  if (id && G.own) {
    const r = eco.onTiles(id, G.pic.id, G.own);
    if (r.dust) earnFx(r.dust, r.week7 ? 'Every day this week!' : r.week ? 'Weekly goal done!' : '');
  }
  G.own = 0;
  if (G.mothHit) { G.mothHit = false; mothFound(); }
  // a few sparkles twinkle over what was just painted
  if (!calm() && G.stroke.length) {
    const st = G.stroke, n = Math.min(st.length > 3 ? 5 : 2, st.length), t = now();
    for (let k = 0; k < n; k++) G.sparks.push({ i: st[(Math.random() * st.length) | 0], t: t + k * 90, r: 0.3 + Math.random() * 0.25 });
  }
  G.stroke = [];
  if (G.remain[G.sel] === 0) {
    if (id) eco.onColourDone(id, G.pic.id, G.sel, G.pic.counts[G.sel], ownShare(G.sel));
    jarUI();
    if (G.left === 0) return complete();
    sound.chord(); compHop();
    // auto-advance to the next unfinished colour
    const n = G.pic.colors.length;
    for (let d = 1; d <= n; d++) { const k = (G.sel + d) % n; if (G.remain[k] > 0) { G.sel = k; break; } }
    updateSwatches(true);
  } else updateSwatches(false);
  findUI();
  requestDraw();
}
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
// the unpainted squares of one colour joined to square i: what one tap with Fill paints
function patchOf(i) {
  const { pic } = G, W = pic.w, k = pic.cells[i], seen = new Uint8Array(pic.cells.length), q = [i]; seen[i] = 1;
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi], x = c % W, y = (c / W) | 0;
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= pic.h) continue;
      const j = ny * W + nx; if (seen[j] || pic.cells[j] !== k || G.filled[j]) continue;
      seen[j] = 1; q.push(j);
    }
  }
  return q;
}
function patchCount(k) {
  const seen = new Uint8Array(G.pic.cells.length); let n = 0;
  for (let i = 0; i < G.pic.cells.length; i++) if (G.pic.cells[i] === k && !G.filled[i] && !seen[i]) { n++; patchOf(i).forEach((j) => (seen[j] = 1)); }
  return n;
}
function floodFrom(i) {
  let n = 0, own = false;
  G.flooding = true;
  for (const c of patchOf(i)) { if (!G.helped[c]) own = true; if (fillCell(c, false)) n++; }
  G.flooding = false;
  if (own && n) G.own++;
  if (!calm()) G.anims.push({ flood: i, t: now() });
  return n;
}
// the part of a colour (or of the whole picture) painted without a power-up's help, counted in patches,
// as a tap is the effort: one Find on a big patch costs that one patch, not all its squares
function patchLabels(pic) {
  if (pic._patch) return pic._patch;
  const W = pic.w, id = new Int32Array(pic.cells.length).fill(-1), colour = [];
  for (let i = 0; i < pic.cells.length; i++) {
    const k = pic.cells[i]; if (k < 0 || id[i] >= 0) continue;
    const n = colour.length; colour.push(k); id[i] = n; const q = [i];
    for (let qi = 0; qi < q.length; qi++) {
      const c = q[qi], x = c % W, y = (c / W) | 0;
      for (const [dx, dy] of N8) { const nx = x + dx, ny = y + dy, j = ny * W + nx; if (nx < 0 || ny < 0 || nx >= W || ny >= pic.h || id[j] >= 0 || pic.cells[j] !== k) continue; id[j] = n; q.push(j); }
    }
  }
  return (pic._patch = { id, colour });
}
function ownShare(k) {
  const { id, colour } = patchLabels(G.pic), hit = new Uint8Array(colour.length);
  for (let i = 0; i < G.helped.length; i++) if (G.helped[i] && id[i] >= 0) hit[id[i]] = 1;
  let all = 0, own = 0;
  colour.forEach((c, n) => { if (k != null && c !== k) return; all++; if (!hit[n]) own++; });
  return all ? own / all : 1;
}
const helpedList = () => { const out = []; for (let i = 0; i < G.helped.length; i++) if (G.helped[i]) out.push(i); return out; };

// ============================================================ save
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 500); }
function flushSave() {
  clearTimeout(saveTimer); saveTimer = 0;
  if (!G || !player()) return;
  const ok = saveProgress(G.pic, G.order, G.done, helpedList());
  // saving is silent; only a failed save says something (a toast, away from the top bar)
  if (!ok) storageFull();
}

// ============================================================ view
function resize() {
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const big = Math.min(innerWidth, innerHeight) >= 700;
  dpr = Math.min(window.devicePixelRatio || 1, big ? 2 : 3);
  const cx = G ? (VW / 2 - view.ox) / view.s : 0, cy = G ? (VH / 2 - view.oy) / view.s : 0, had = VW > 0;
  VW = r.width; VH = r.height;
  // the whole picture fits between the top buttons and the colour bar, as wide as the screen allows
  const top = $('back').getBoundingClientRect().bottom - r.top + 14, bot = $('cbar').getBoundingClientRect().top - r.top - 14;
  AREA = top > 0 && bot - top > 120 ? { x: 12, y: top, w: VW - 24, h: bot - top } : { x: 20, y: 20, w: VW - 40, h: VH - 40 };
  // Fill and Find sit in the bottom-right corner: the whole picture keeps clear of them when it can
  const t = $('bucket').getBoundingClientRect();
  TOOLS = t.width ? { x: t.left - r.left - 18, y: t.top - r.top - 18 } : null; // room for the picture's frame
  cv.width = Math.round(VW * dpr); cv.height = Math.round(VH * dpr);
  ctx = cv.getContext('2d');
  if (G && had) { view.ox = VW / 2 - cx * view.s; view.oy = VH / 2 - cy * view.s; clampView(); }
  requestDraw();
}
let AREA = { x: 20, y: 20, w: 300, h: 300 }, TOOLS = null;
// The whole picture, as big as the free area allows. If it can stay clear of Fill and Find for at most
// 15% less size, it does: above them (wide pictures on a phone) or left of them (tall ones on an iPad).
function fitBox() {
  const W = G.pic.w, H = G.pic.h, fit = (w, h) => Math.max(1, Math.min(w / W, h / H));
  const s = fit(AREA.w, AREA.h), box = { s, ox: AREA.x + (AREA.w - W * s) / 2, oy: AREA.y + (AREA.h - H * s) / 2 };
  if (!TOOLS || box.ox + W * s <= TOOLS.x || box.oy + H * s <= TOOLS.y) return box;
  const cx = AREA.x + AREA.w / 2, aboveH = TOOLS.y - AREA.y, leftW = 2 * (TOOLS.x - cx), sideW = TOOLS.x - AREA.x;
  const above = aboveH > 0 ? fit(AREA.w, aboveH) : 0, left = leftW > 0 ? fit(leftW, AREA.h) : 0;
  if (above >= s * 0.85 && above >= left) {
    // a wide picture moves down towards the middle of the screen as far as the tools allow, not pressed to the top
    const mid = AREA.y + (AREA.h - H * above) / 2, top = AREA.y + (aboveH - H * above) / 2;
    return { s: above, ox: AREA.x + (AREA.w - W * above) / 2, oy: Math.max(top, Math.min(mid, TOOLS.y - 8 - H * above)) };
  }
  if (left >= s * 0.85) return { s: left, ox: cx - (W * left) / 2, oy: AREA.y + (AREA.h - H * left) / 2 };
  // a tall picture on a phone: use the whole column left of the tools, so nothing sits under Fill, Find and +
  const side = sideW > 0 ? fit(sideW, AREA.h) : 0;
  if (side >= s * 0.78) return { s: side, ox: AREA.x + (sideW - W * side) / 2, oy: AREA.y + (AREA.h - H * side) / 2 };
  return box;
}
const fitScale = () => fitBox().s;
const minScale = () => Math.min(fitScale() * 0.85, 6);
const maxScale = () => Math.max(64, fitScale());
const zoomedIn = () => !!G && view.s > fitScale() * 1.3;
function fitView() { Object.assign(view, fitBox()); }
// A picture bigger than the screen can pan until its edge reaches the middle of the free area,
// so every square, even one in a corner, can sit clear of the buttons and the colour bar.
function clampView() {
  const W = G.pic.w * view.s, H = G.pic.h * view.s, m = 60, cx = AREA.x + AREA.w / 2, cy = AREA.y + AREA.h / 2;
  view.ox = W + 2 * 20 <= VW ? clamp(view.ox, 20 - W * 0.25, VW - 20 - W * 0.75) : clamp(view.ox, Math.min(VW - W - m, cx - W), Math.max(m, cx));
  view.oy = H + 2 * 20 <= VH ? clamp(view.oy, 20 - H * 0.25, VH - 20 - H * 0.75) : clamp(view.oy, Math.min(VH - H - m, cy - H), Math.max(m, cy));
}
function zoomAt(s, px, py) {
  s = clamp(s, minScale(), maxScale());
  const wx = (px - view.ox) / view.s, wy = (py - view.oy) / view.s;
  view.s = s; view.ox = px - wx * s; view.oy = py - wy * s; clampView(); requestDraw();
}
// put square (cx, cy) in the middle of the free area
function centreOn(cx, cy, s, animate) { moveTo({ s, ox: AREA.x + AREA.w / 2 - (cx + 0.5) * s, oy: AREA.y + AREA.h / 2 - (cy + 0.5) * s }, animate); }
function moveTo(tgt, animate) {
  // a jump also stops any camera move still running, or the move would pull the view back
  if (!animate || calm()) { G.cam = null; Object.assign(view, tgt); clampView(); requestDraw(); return; }
  G.cam = { from: { ...view }, to: tgt, t: now(), dur: 320 };
  requestDraw();
}
// every picture opens whole; tapping zooms in where you tap
function openView() { fitView(); requestDraw(); }

// ============================================================ Find and power-ups
// Find shows the nearest square of this colour that's off screen. The patch it shows earns no Moondust,
// and showing the same square again is free.
function findNext() {
  if (!G || G.left === 0) return;
  sound.unlock(); closePower();
  const all = G.left <= 5, W = G.pic.w;
  const again = G.lastFind >= 0 && !G.filled[G.lastFind] && (all || G.pic.cells[G.lastFind] === G.sel);
  let i = G.lastFind;
  if (!again) {
    const cand = [];
    for (let j = 0; j < G.pic.cells.length; j++) if (!G.filled[j] && G.pic.cells[j] >= 0 && (all || G.pic.cells[j] === G.sel)) cand.push(j);
    if (!cand.length) return;
    const cx = (VW / 2 - view.ox) / view.s, cy = (VH / 2 - view.oy) / view.s;
    const vis = (j) => { const x = (j % W) * view.s + view.ox, y = ((j / W) | 0) * view.s + view.oy; return x > 0 && y > 0 && x + view.s < VW && y + view.s < VH && view.s >= 14; };
    let pool = cand.filter((j) => !vis(j));
    if (!pool.length) pool = cand;
    pool.sort((a, b) => Math.hypot(a % W - cx, ((a / W) | 0) - cy) - Math.hypot(b % W - cx, ((b / W) | 0) - cy));
    i = pool[0];
    const id = pid();
    if (id) {
      const r = eco.spendFind(id);
      if (!r.ok) { toast(`A Find costs ${ER.find} Moondust. Free Finds come back tomorrow`); const f = $('find'); f.classList.remove('wiggle'); void f.offsetWidth; f.classList.add('wiggle'); findUI(); return; }
      if (r.via === 'dust') earnFx(-r.dust);
      toast(r.via === 'dust' ? `Here’s a ${G.pic.cells[i] + 1} for ${r.dust} Moondust` : eco.availableFinds(id) === 0 ? `Here’s a ${G.pic.cells[i] + 1}. That was today’s last free Find` : `Here’s a ${G.pic.cells[i] + 1}`, 2000);
    }
    G.lastFind = i;
    patchOf(i).forEach((j) => (G.helped[j] = 1));
    scheduleSave();
  } else toast(`Here’s that ${G.pic.cells[i] + 1} again`, 2000);
  if (G.pic.cells[i] !== G.sel) { G.sel = G.pic.cells[i]; updateSwatches(true); }
  findUI();
  centreOn(i % W, (i / W) | 0, Math.max(view.s, 30), true);
  G.ring = { i, t: now() + (calm() ? 0 : 320) };
  requestDraw();
  // the moth flies over and lands just above the square, then goes back
  const fs = Math.max(view.s, 30); setTimeout(() => compFly(VW / 2, VH / 2 - fs * 0.5, 900), calm() ? 0 : 330);
}
// a free count on Find, or its price once today's free ones are used
function findUI() {
  const n = $('findn'); if (!n || !G) return;
  const id = pid(); if (!id) { n.textContent = ''; return; }
  const c = eco.findCost(id), avail = eco.availableFinds(id);
  n.className = 'cnt' + (c.via === 'dust' ? ' cost' : '');
  n.innerHTML = c.via === 'dust' ? `${ICON('dust')}${c.dust}` : String(avail);
  $('find').setAttribute('aria-label', c.via === 'dust' ? `Find, costs ${c.dust} Moondust` : `Find, ${avail} free left today`);
  if ($('power').classList.contains('on')) powerUI();
}
// Brush, Bomb, Lantern and Wand sit behind the + on Find, or a long press on Find
function powerUI() {
  const id = pid(), w = id ? eco.wallet(id) : { dust: 0 }, k = G.sel + 1, wc = TM_ECO.wandCost(patchCount(G.sel)), fc = id ? eco.findCost(id) : { via: 'free' };
  // a row you can't afford says so: grey words and "Need 6", not a full-ink row that fails on tap
  const row = (cls, icon, name, sub, cost, short, free) => {
    const tag = free != null ? `<em class="free">${free} free</em>` : (short ? `<em>Need ${cost}</em>` : `<em>${ICON('dust')}${cost}</em>`);
    const label = free != null ? `${name}, ${free} free left today` : `${name}, costs ${cost} Moondust, you have ${w.dust}`;
    return `<button class="pw ${cls}${short ? ' short' : ''}" data-pw="${cls}" role="menuitem" aria-label="${label}"><span class="ic">${ICON(icon)}</span><span><b>${name}</b><small>${sub}</small></span>${tag}</button>`;
  };
  $('power').innerHTML = `<div class="pw-h"><b>Power-ups</b><span class="dpill">${ICON('dust')}${w.dust.toLocaleString()}</span></div>
    ${row('find', 'find', 'Find', 'Shows a missed square', ER.find, fc.short, fc.via === 'dust' ? null : (id ? eco.availableFinds(id) : 0))}
    ${row('brush', 'brush', 'Brush', `Any colours, up to ${ER.brushMax}`, ER.brush, w.dust < ER.brush)}
    ${row('bomb', 'bomb', 'Bomb', `All colours, ${ER.bombR} squares out`, ER.bomb, w.dust < ER.bomb)}
    ${row('lantern', 'lantern', 'Lantern', `Lights up all the ${k}s`, ER.lantern, w.dust < ER.lantern)}
    ${row('wand', 'wand', 'Wand', `Paints all the ${k}s left`, wc, w.dust < wc)}
    ${w.dust < Math.max(ER.lantern, wc) ? `<p class="pw-f">${ICON('dust')}Earn Moondust by colouring by hand</p>` : ''}`;
}
function openPower() {
  if (!G || G.left === 0) return;
  sound.unlock(); powerUI();
  $('power').classList.add('on'); $('pveil').classList.add('on'); $('more').setAttribute('aria-expanded', 'true');
}
function closePower() { $('power').classList.remove('on'); $('pveil').classList.remove('on'); $('more').setAttribute('aria-expanded', 'false'); }
$('more').addEventListener('click', () => { if (G && G.armed) { disarm(true); return; } if ($('power').classList.contains('on')) closePower(); else openPower(); });
$('pveil').addEventListener('pointerdown', (e) => { e.preventDefault(); closePower(); });
$('power').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pw]'); if (!b) return;
  const what = b.dataset.pw; closePower();
  if (what === 'find') findNext(); else if (what === 'lantern') lantern(); else if (what === 'wand') wand(); else arm(what);
});
// Find: a tap finds, holding it opens the power-ups. How long the finger was down decides, not which
// timer ran first, so a busy moment can't turn a quick tap into a hold.
(() => {
  const f = $('find'), HOLD = 420; let held = 0, fired = false, downT = 0, upT = 0;
  f.addEventListener('pointerdown', (e) => { fired = false; downT = e.timeStamp; upT = 0; clearTimeout(held); held = setTimeout(() => { fired = true; openPower(); }, HOLD); });
  f.addEventListener('pointerup', (e) => { upT = e.timeStamp; clearTimeout(held); });
  ['pointerleave', 'pointercancel'].forEach((ev) => f.addEventListener(ev, () => clearTimeout(held)));
  f.addEventListener('click', (e) => {
    const quick = upT && upT - downT < HOLD;
    if (fired && !quick) { e.preventDefault(); fired = false; return; }
    if (fired) { fired = false; closePower(); }
    findNext();
  });
  f.addEventListener('contextmenu', (e) => e.preventDefault());
})();
function spendDust(cost, what) {
  const id = pid(); if (!G || G.left === 0 || !id) return false;
  if (!eco.spend(id, cost)) { toast(`The ${what} costs ${cost} Moondust here. You earn it by colouring.`); return false; }
  earnFx(-cost); return true;
}
// Lantern: zooms out and lights up every square left in this colour. They earn nothing when painted.
function lantern() {
  if (!spendDust(ER.lantern, 'Lantern')) return;
  sound.unlock();
  for (let i = 0; i < G.pic.cells.length; i++) if (G.pic.cells[i] === G.sel && !G.filled[i]) G.helped[i] = 1;
  scheduleSave(); zoomFit();
  G.lantern = { t: now() + (calm() ? 0 : 320), k: G.sel };
  toast(`Every ${G.sel + 1} is glowing`, 2400); requestDraw();
}
// Wand: paints every square left in this colour. 5 Moondust plus 1 for each patch it saves you tapping.
function wand() {
  const k = G.sel, cost = TM_ECO.wandCost(patchCount(k));
  if (!spendDust(cost, 'Wand')) return;
  sound.unlock(); strokeN = 0;
  const W = G.pic.w, cx = (VW / 2 - view.ox) / view.s, cy = (VH / 2 - view.oy) / view.s, list = [];
  for (let i = 0; i < G.pic.cells.length; i++) if (G.pic.cells[i] === k && !G.filled[i]) list.push(i);
  // nearest first, so the paint spreads out from the middle of the screen
  list.sort((a, b) => Math.hypot(a % W - cx, ((a / W) | 0) - cy) - Math.hypot(b % W - cx, ((b / W) | 0) - cy));
  list.forEach((i) => { G.helped[i] = 1; });
  G.flooding = true; list.forEach((i) => fillCell(i, list.length < 400)); G.flooding = false;
  afterFill();
}
// Brush and Bomb wait for the next swipe or tap on the picture. They cost Moondust only once they paint,
// and what they paint (every colour, each square its own) earns nothing.
const ARM = {
  brush: { name: 'Brush', say: 'Swipe across the picture to paint' },
  bomb: { name: 'Bomb', say: 'Tap where the bomb should land' },
};
function arm(what) {
  const id = pid(); if (!G || G.left === 0 || !id) return;
  const cost = ER[what];
  if (eco.wallet(id).dust < cost) { toast(`The ${ARM[what].name} costs ${cost} Moondust here. You earn it by colouring.`); return; }
  sound.unlock(); G.armed = what; armUI();
}
function disarm(said) { if (!G || !G.armed) return; const n = ARM[G.armed].name; G.armed = null; armUI(); if (said) toast(`${n} put away`, 1400); }
function armUI() {
  const a = G && G.armed, m = $('more');
  m.classList.toggle('armed', !!a);
  m.innerHTML = ICON(a || 'plus');
  m.setAttribute('aria-label', a ? `Put the ${ARM[a].name} away` : 'Power-ups');
  if (a) G.msg = { text: ARM[a].say, until: Infinity }; else if (G && G.msg && G.msg.until === Infinity) G.msg = null;
  labelUI();
}
// paint the given squares in their own colours; a colour this finishes counts as done
function paintAny(list) {
  const was = G.sel, done = []; let n = 0;
  G.flooding = true;
  for (const i of list) {
    const k = G.pic.cells[i]; if (k < 0 || G.filled[i]) continue;
    G.helped[i] = 1; G.sel = k;
    if (fillCell(i, list.length < 200)) { n++; if (G.remain[k] === 0 && k !== was) done.push(k); }
  }
  G.flooding = false; G.sel = was;
  const id = pid(); if (id) done.forEach((k) => eco.onColourDone(id, G.pic.id, k, G.pic.counts[k], ownShare(k)));
  return n;
}
// the unpainted squares within r squares of a point on the picture, nearest first
function squaresNear(cx, cy, r) {
  const { w: W, h: H, cells } = G.pic, out = [];
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const i = y * W + x; if (cells[i] < 0 || G.filled[i]) continue;
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d <= r) out.push([d, i]);
  }
  return out.sort((a, b) => a[0] - b[0]).map((e) => e[1]);
}
function dropBomb(p) {
  const cx = (p.x - view.ox) / view.s, cy = (p.y - view.oy) / view.s;
  if (cx < -ER.bombR || cy < -ER.bombR || cx > G.pic.w + ER.bombR || cy > G.pic.h + ER.bombR) return;
  const list = squaresNear(cx, cy, ER.bombR);
  if (!list.length) { toast('Nothing left to paint there', 1400); return; }
  if (!spendDust(ER.bomb, 'Bomb')) { disarm(); return; }
  disarm(); strokeN = 0; paintAny(list);
  const c = cellAt(p.x, p.y); if (!calm()) G.anims.push({ flood: c >= 0 ? c : list[0], t: now() });
  if (navigator.vibrate) try { navigator.vibrate(20); } catch (err) {}
  afterFill();
}
// one Brush stroke paints a band three squares wide, until the stroke ends or it has painted brushMax squares
function brushLine(a, b) {
  const st = gest.brush, steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (view.s / 3)));
  for (let k = 1; k <= steps && st.n < ER.brushMax; k++) {
    const x = a.x + ((b.x - a.x) * k) / steps, y = a.y + ((b.y - a.y) * k) / steps;
    const list = squaresNear((x - view.ox) / view.s, (y - view.oy) / view.s, 1.6).slice(0, ER.brushMax - st.n);
    if (list.length && !st.paid) { if (!spendDust(ER.brush, 'Brush')) { disarm(); return; } st.paid = true; }
    st.n += paintAny(list);
  }
  if (st.n >= ER.brushMax) { disarm(); toast('The Brush ran dry', 1400); }
}
function zoomFit() { if (G) moveTo(fitBox(), true); }
$('fit').addEventListener('click', zoomFit);
$('back').addEventListener('click', () => { flushSave(); go(''); });

// ============================================================ drawing
let rafId = 0;
function requestDraw() { if (!rafId) rafId = requestAnimationFrame(draw); }
const glyphCache = new Map();
let glyphFont = '';
function glyph(num, px, style) {
  const key = `${num}|${px}|${style}`;
  let g = glyphCache.get(key); if (g) return g;
  if (glyphCache.size > 400) glyphCache.clear();
  g = document.createElement('canvas');
  const size = Math.ceil(px * 1.6); g.width = g.height = size;
  const x = g.getContext('2d'); if (!x) return g;
  if (!glyphFont) { const f = getComputedStyle(document.body).fontFamily || ''; glyphFont = f && !f.includes('var(') ? f : 'ui-rounded,"SF Pro Rounded",system-ui,-apple-system,"Segoe UI",sans-serif'; }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  // the chosen number in deep violet on its tint, the rest in soft ink
  if (style === 'hl') { x.font = `900 ${px}px ${glyphFont}`; x.fillStyle = '#4a2fd6'; }
  else { x.font = `800 ${px}px ${glyphFont}`; x.fillStyle = '#4f4859'; }
  x.fillText(String(num), size / 2, size / 2 + px * 0.04);
  glyphCache.set(key, g); return g;
}
// the hold cue: a ring round the finger, a little bigger than a thumb (about 100px across), so it shows all the
// way round it. k is how far the hold has filled (0 to 1); pop is how far the start-of-painting pop has gone.
// While dragging, a thinner ring follows the finger. It may run off a screen edge; the part you can see still reads.
function holdCue(fx, fy, k, pop, drag) {
  const col = G.pic.colors[G.sel], R = 50 + (pop > 0 && pop < 1 ? 14 * Math.sin(pop * Math.PI) : 0);
  const lw = drag ? 5 : 9, alpha = pop > 0 && pop < 1 && !drag ? 1 - pop * 0.3 : 1;
  G.cueAt = { x: fx, y: fy, r: R, k, t: now() };
  ctx.save(); ctx.globalAlpha = alpha; ctx.lineCap = 'round';
  // a faint full track first, so the ring's size shows from the start, then the fill in the chosen colour,
  // each with a white edge either side so it reads on any picture
  const ring = (a0, a1, w, c) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(fx, fy, R, a0, a1); ctx.stroke(); };
  const top = -Math.PI / 2, end = drag ? top + Math.PI * 2 : top + k * Math.PI * 2;
  if (!drag) { ring(0, Math.PI * 2, lw + 4, 'rgba(255,255,255,.75)'); ring(0, Math.PI * 2, lw, 'rgba(42,36,51,.18)'); }
  if (end > top) { ring(top, end, lw + 4, '#ffffff'); ring(top, end, lw, col); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(42,36,51,.35)'; ctx.beginPath(); ctx.arc(fx, fy, R + lw / 2 + 2, top, end); ctx.stroke(); }
  ctx.restore();
}
function draw() {
  rafId = 0;
  if (!G || !ctx) return;
  const t = now(); let more = false;
  if (G.cam) {
    const k = clamp((t - G.cam.t) / G.cam.dur, 0, 1), e = 1 - (1 - k) ** 3;
    ['s', 'ox', 'oy'].forEach((p) => (view[p] = G.cam.from[p] + (G.cam.to[p] - G.cam.from[p]) * e));
    if (k >= 1) { G.cam = null; clampView(); } else more = true;
  }
  $('play').classList.toggle('zoomed', zoomedIn());
  compPlace();
  const { pic } = G, s = view.s, W = pic.w, H = pic.h;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = backdrop();
  ctx.fillRect(0, 0, VW, VH);
  const ox = Math.round(view.ox * dpr) / dpr, oy = Math.round(view.oy * dpr) / dpr;
  const pw = W * s, ph = H * s;
  // white mat round the picture. Zoomed in, the picture is far bigger than the screen, and a blurred shadow on a
  // rectangle thousands of pixels across is slow to draw, so the mat is cut to the screen (plus a margin that
  // hides the cut edges); when the picture covers the whole screen the mat can't be seen and isn't drawn.
  const mat = clamp(s * 1.2, 4, 10), M = 60;
  if (ox - mat > 0 || oy - mat > 0 || ox + pw + mat < VW || oy + ph + mat < VH) {
    const l = Math.max(ox - mat, -M), t0 = Math.max(oy - mat, -M), r = Math.min(ox + pw + mat, VW + M), b = Math.min(oy + ph + mat, VH + M);
    ctx.save(); ctx.shadowColor = 'rgba(42,36,51,.18)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#ffffff'; roundRect(l, t0, r - l, b - t0, 12); ctx.fill(); ctx.restore();
  }
  ctx.imageSmoothingEnabled = false;
  // visible range
  const x0 = clamp(Math.floor(-ox / s), 0, W), x1 = clamp(Math.ceil((VW - ox) / s), 0, W);
  const y0 = clamp(Math.floor(-oy / s), 0, H), y1 = clamp(Math.ceil((VH - oy) / s), 0, H);
  // only the squares on screen are drawn from the picture (and its white wash, for a photo picture at the numbers)
  const art = (src) => { if (x1 > x0 && y1 > y0) ctx.drawImage(src, x0, y0, x1 - x0, y1 - y0, ox + x0 * s, oy + y0 * s, (x1 - x0) * s, (y1 - y0) * s); };
  art(G.art);
  // how strongly the numbers show: fully from numFull() pixels a square, fading out to nothing by NUM_GONE
  const na = G.left > 0 ? numAlpha(s) * G.gridA : 0;
  // a photo picture at its numbers: unpainted squares wash to white so dark greys don't hide the numbers
  if (G.wash && na > 0) { ctx.globalAlpha = na; art(G.wash); ctx.globalAlpha = 1; }
  // pop animation for freshly filled cells
  if (G.anims.length) {
    G.anims = G.anims.filter((a) => t - a.t < 220);
    for (const a of G.anims) {
      if (a.flood !== undefined) continue;
      const k = clamp((t - a.t) / 160, 0, 1), sc = 0.55 + 0.45 * (1 - (1 - k) ** 2) + Math.sin(k * Math.PI) * 0.12;
      const cx = a.i % W, cy = (a.i / W) | 0;
      ctx.fillStyle = G.greys[pic.cells[a.i]]; ctx.fillRect(ox + cx * s, oy + cy * s, s, s);
      ctx.fillStyle = pic.colors[pic.cells[a.i]];
      const d = (s * sc); ctx.fillRect(ox + cx * s + (s - d) / 2, oy + cy * s + (s - d) / 2, d, d);
    }
    if (G.anims.length) more = true;
  }
  if (G.left > 0) {
    // the squares of the chosen number get a violet tint; as the numbers fade out it deepens, so the squares
    // still to paint stand out on the grey picture when the numbers are too small to read
    if (G.selK !== G.sel) buildSelMask();
    art(G.selL);
    if (na < 1) { ctx.globalAlpha = 1 - na; art(G.selD); ctx.globalAlpha = 1; }
  }
  // the Lantern: every square left in its colour pulses violet for a few seconds
  if (G.lantern) {
    const L = G.lantern, k = (t - L.t) / 2800;
    if (k >= 1 || L.k !== G.sel || G.remain[L.k] === 0) G.lantern = null;
    else {
      if (k >= 0) {
        ctx.fillStyle = `rgba(91,61,240,${clamp(0.55 + 0.45 * Math.sin((t - L.t) / 160), 0, 1)})`;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; if (!G.filled[i] && pic.cells[i] === L.k) ctx.fillRect(ox + x * s - 0.5, oy + y * s - 0.5, s + 1, s + 1); }
      }
      more = true;
    }
  }
  // the grid and the numbers, from tiles (see numTile)
  if (na > 0) {
    const nt = G.nt, key = `${pic.id}|${G.sel}|${settings.big ? 1 : 0}|${dpr}`;
    if (key !== nt.key) { nt.key = key; nt.tiles.clear(); nt.s = 0; }
    if (s !== nt.seenS) { nt.seenS = s; nt.zoomT = t; }
    const zooming = t - nt.zoomT < NT_SETTLE, r = nt.s ? s / nt.s : 0;
    if (s !== nt.s && !(zooming && r > 0.6 && r < 1.6)) { nt.s = s; nt.tc = Math.max(4, Math.round(NT_PX / s)); nt.tiles.clear(); }
    if (s !== nt.s) more = true; // redraw sharp once the zoom holds still
    const k = s / nt.s, ts = nt.tc * s, tx0 = (x0 / nt.tc) | 0, tx1 = Math.ceil(x1 / nt.tc), ty0 = (y0 / nt.tc) | 0, ty1 = Math.ceil(y1 / nt.tc);
    ctx.globalAlpha = na; if (k !== 1) ctx.imageSmoothingEnabled = true;
    for (let ty = ty0; ty < ty1; ty++) for (let tx = tx0; tx < tx1; tx++) {
      const id = `${tx},${ty}`; let c = nt.tiles.get(id);
      if (!c) { c = numTile(tx, ty); nt.tiles.set(id, c); }
      ctx.drawImage(c, Math.round((ox + tx * ts) * dpr) / dpr, Math.round((oy + ty * ts) * dpr) / dpr, (c.width / dpr) * k, (c.height / dpr) * k);
    }
    ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = false;
    // keep only the tiles near the screen
    if (nt.tiles.size > 60) for (const id of nt.tiles.keys()) { const [a, b] = id.split(',').map(Number); if (a < tx0 - 1 || a > tx1 || b < ty0 - 1 || b > ty1) nt.tiles.delete(id); }
  }
  // sparkles over freshly painted cells
  if (G.sparks.length) {
    G.sparks = G.sparks.filter((p) => t - p.t < 650);
    for (const p of G.sparks) {
      const k = (t - p.t) / 650; if (k < 0) continue;
      const a = Math.sin(k * Math.PI), r = s * p.r * (0.6 + 0.8 * a) + 2;
      const cx = ox + (p.i % W + 0.62) * s, cy = oy + (((p.i / W) | 0) + 0.38) * s;
      ctx.globalAlpha = a; ctx.fillStyle = '#ffffff'; ctx.beginPath();
      ctx.moveTo(cx, cy - r); ctx.quadraticCurveTo(cx, cy, cx + r, cy); ctx.quadraticCurveTo(cx, cy, cx, cy + r); ctx.quadraticCurveTo(cx, cy, cx - r, cy); ctx.quadraticCurveTo(cx, cy, cx, cy - r); ctx.fill();
    }
    ctx.globalAlpha = 1; if (G.sparks.length) more = true;
  }
  // brush ring: follows the finger while painting, in the colour being painted (hold painting has its own, bigger ring)
  if (G.brush && !(G.brush.hold && !G.brush.up)) {
    const b = G.brush, k = b.up ? clamp((t - b.up) / 300, 0, 1) : 0;
    if (k < 1) {
      const r = clamp(s * 0.9, 22, 34) * (1 + k * 0.35);
      ctx.globalAlpha = 1 - k; ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(42,36,51,.35)';
      ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, 7); ctx.stroke();
      ctx.lineWidth = 5; ctx.strokeStyle = pic.colors[b.k]; ctx.stroke();
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.arc(b.x, b.y, r - 3.5, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, 7); ctx.fillStyle = pic.colors[b.k]; ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 1; if (b.up) more = true;
    } else G.brush = null;
  }
  // press and hold: a ring round the finger, bigger than a thumb, fills during the hold, pops when painting starts and follows the drag
  if (G.hold && G.hold.show) { holdCue(G.hold.x, G.hold.y, clamp((t - G.hold.t - 150) / 300, 0, 1), 0, false); more = true; }
  else if (G.brush && !G.brush.up && G.brush.hold) { const k = (t - G.brush.hold) / 220; holdCue(G.brush.x, G.brush.y, 1, k, k >= 1); if (k < 1) more = true; }
  // find ring
  if (G.ring) {
    // a violet frame pulses round the square Find chose
    const k = (t - G.ring.t) / 1800;
    if (k < 1 && !G.filled[G.ring.i]) {
      if (k >= 0) {
        const x0r = ox + (G.ring.i % W) * s, y0r = oy + ((G.ring.i / W) | 0) * s, pu = 1 + 0.12 * Math.sin(k * Math.PI * 6);
        ctx.globalAlpha = 1 - Math.max(0, k - 0.8) * 5; ctx.strokeStyle = '#5b3df0'; ctx.lineWidth = 4;
        roundRect(x0r - 7 * pu, y0r - 7 * pu, s + 14 * pu, s + 14 * pu, 12); ctx.stroke(); ctx.globalAlpha = 1;
      }
      more = true;
    } else G.ring = null;
  }
  // wrong-tap nudge
  if (G.nope) {
    const k = (t - G.nope.t) / 260;
    if (k < 1) {
      const dx = Math.sin(k * Math.PI * 4) * 3 * (1 - k);
      ctx.strokeStyle = 'rgba(42,36,51,.55)'; ctx.lineWidth = 2;
      ctx.strokeRect(ox + (G.nope.i % W) * s + dx + 1, oy + ((G.nope.i / W) | 0) * s + 1, s - 2, s - 2);
      more = true;
    } else G.nope = null;
  }
  if (G.gridFade) {
    const k = clamp((t - G.gridFade) / 600, 0, 1); G.gridA = 1 - k;
    if (k < 1) more = true; else G.gridFade = 0;
  }
  if (more) requestDraw();
}
let backdropC = '';
const backdrop = () => backdropC || (backdropC = getComputedStyle(document.documentElement).getPropertyValue('--backdrop').trim() || '#ede6da');
if (window.matchMedia) { const mq = matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', () => { backdropC = ''; requestDraw(); }); }
// Numbers read clearly from 8 pixels a square (11 with Big numbers, which draws them larger), as small as
// a phone's colour-by-number shows them, so a detailed photo picture can be coloured without zooming in
// square by square. Below that they fade out, and are gone by NUM_GONE, where they'd only be texture.
const NUM_GONE = 4.5;
const numFull = () => (settings.big ? 11 : 8);
const numAlpha = (s) => clamp((s - NUM_GONE) / (numFull() - NUM_GONE), 0, 1);
// how big a number is drawn: about half the square tall (more on small squares), and never wider than 74% of it
const glyphW = new Map();
function numPx(num, s) {
  const d = String(num).length;
  if (!glyphW.has(d)) { const c = document.createElement('canvas').getContext('2d'); let w = 0.62 * d; if (c) { c.font = `800 100px ${glyphFont || 'system-ui'}`; const m = c.measureText('8'.repeat(d)).width; if (m > 0) w = m / 100; } glyphW.set(d, w); }
  // small squares give the number a larger share of the square, so it still reads at 8px
  const share = (settings.big ? 0.62 : 0.52) + 0.1 * clamp((14 - s) / 6, 0, 1);
  const px = Math.min(s * share, (s * 0.74) / glyphW.get(d), settings.big ? 24 : 20);
  return Math.round(px * dpr) / dpr;
}
function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

// ============================================================ input
const ptrs = new Map();
let mode = null; // 'paint' | 'pending' | 'pan' | 'pinch'
let lastTwoTap = -1e9;
let gest = null;
const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const cellAt = (x, y) => {
  const cx = Math.floor((x - view.ox) / view.s), cy = Math.floor((y - view.oy) / view.s);
  if (cx < 0 || cy < 0 || cx >= G.pic.w || cy >= G.pic.h) return -1;
  return cy * G.pic.w + cx;
};
const matches = (i) => i >= 0 && !G.filled[i] && G.pic.cells[i] === G.sel;
function snapCell(x, y, radius = 22) {
  const r = Math.ceil(radius / view.s), c0 = Math.floor((x - view.ox) / view.s), r0 = Math.floor((y - view.oy) / view.s);
  let best = -1, bd = Infinity;
  for (let cy = r0 - r; cy <= r0 + r; cy++) for (let cx = c0 - r; cx <= c0 + r; cx++) {
    if (cx < 0 || cy < 0 || cx >= G.pic.w || cy >= G.pic.h) continue;
    const i = cy * G.pic.w + cx; if (!matches(i)) continue;
    const px = clamp(x, view.ox + cx * view.s, view.ox + (cx + 1) * view.s), py = clamp(y, view.oy + cy * view.s, view.oy + (cy + 1) * view.s);
    const d = Math.hypot(px - x, py - y); if (d <= radius && d < bd) { bd = d; best = i; }
  }
  return best;
}
function paintLine(a, b) {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (view.s / 3)));
  let any = false;
  for (let k = 1; k <= steps; k++) {
    const x = a.x + ((b.x - a.x) * k) / steps, y = a.y + ((b.y - a.y) * k) / steps;
    let i = cellAt(x, y);
    if (!matches(i)) i = snapCell(x, y, Math.min(view.s * 0.7, 18));
    if (i >= 0 && fillCell(i)) any = true;
  }
  return any;
}
const HOLD_PAINT = 400; // the ring under the finger fills in the same time
// A finger that lands on an unpainted square of the chosen colour paints as soon as it drags: no hold.
// One rule for when: wherever the numbers can be read. Smaller than that, a fingertip covers many squares
// you can't read, so landing on your colour is luck, and press and hold is still how painting starts.
// a pinch's second finger usually lands within this time of the first, so a drag waits this long
// before it paints, and a pinch never leaves paint behind
const PINCH_GRACE = 150;
const canAim = () => view.s >= numFull();
// drag painting from a finger that landed on its colour: paint the way it has come so far, then follow it
function startDirectPaint() {
  if (mode !== 'pending' || !G || !gest || !gest.direct || ptrs.size > 1) return;
  clearTimeout(gest.graceT); clearTimeout(gest.holdT); gest.graceT = gest.holdT = 0;
  mode = 'paint'; gest.n = 0; G.brush = { x: gest.last.x, y: gest.last.y, k: G.sel, up: 0 };
  if (!G.toldDrag) { G.toldDrag = true; toast(`Painting ${G.sel + 1}s: drag over them`, 1800); }
  const path = gest.path; let a = path[0];
  for (const b of path) { if (paintLine(a, b)) gest.n++; a = b; }
  gest.path = null; updateProgressUI(); requestDraw();
}
// the hold has lasted long enough: drag painting starts where the finger is
function startHoldPaint() {
  if (mode !== 'pending' || !G || !gest) { if (G) G.hold = null; return; }
  if (gest.holdT) clearTimeout(gest.holdT);
  gest.holdT = 0; G.hold = null; mode = 'paint'; gest.n = 0; G.brush = { x: gest.last.x, y: gest.last.y, k: G.sel, up: 0, hold: now() };
  // a buzz where the phone allows it (Android); iPhone browsers can't vibrate from a web page, so a soft sound and the pop show it
  if (navigator.vibrate) try { navigator.vibrate(20); } catch (err) {}
  sound.hold();
  if (!G.toldDrag) { G.toldDrag = true; toast(`Painting ${G.sel + 1}s: drag over them`, 1800); }
  if (paintLine(gest.last, gest.last)) { gest.n++; updateProgressUI(); }
  requestDraw();
}
function cancelHold() { if (gest && gest.holdT) { clearTimeout(gest.holdT); gest.holdT = 0; } if (gest && gest.graceT) { clearTimeout(gest.graceT); gest.graceT = 0; } if (G) G.hold = null; }
function startPinch() {
  cancelHold();
  const [a, b] = [...ptrs.values()];
  mode = 'pinch';
  gest = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s0: view.s, ox0: view.ox, oy0: view.oy, t0: now() };
}
cv.addEventListener('pointerdown', (e) => {
  if (!G) return;
  e.preventDefault();
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  const p = local(e); ptrs.set(e.pointerId, p);
  G.cam = null; sound.unlock();
  if (ptrs.size === 2) { G.brush = null; if (mode === 'paint' && gest.n) afterFill(); if (mode === 'brush' && gest.brush.n) { disarm(); afterFill(); } startPinch(); return; }
  if (ptrs.size > 2) return;
  strokeN = 0;
  const i = cellAt(p.x, p.y);
  // an armed Brush paints from the first touch; an armed Bomb waits for a tap (a drag still pans)
  if (G.armed === 'brush' && G.left > 0) {
    mode = 'brush'; gest = { start: p, last: p, brush: { n: 0, paid: false } }; G.brush = { x: p.x, y: p.y, k: G.sel, up: 0 };
    brushLine(p, p); updateProgressUI(); requestDraw();
    return;
  }
  if (G.armed === 'bomb') { mode = 'pending'; gest = { start: p, last: p, i }; return; }
  // One finger: a tap paints (the whole patch with Fill on, one square with it off).
  // A drag that starts on an unpainted square of the chosen colour paints every square of that colour it
  // passes over; a drag from anywhere else moves the picture, and press and hold starts painting there.
  // Two fingers always move and zoom the picture. Drag painting is free, like tapping.
  if (G.left > 0 && e.button !== 2 && canAim() && matches(i)) {
    mode = 'pending'; gest = { start: p, last: p, i, t0: now(), direct: true, path: [p] };
    const g = gest;
    gest.graceT = setTimeout(() => { if (gest === g && gest.moved) startDirectPaint(); }, PINCH_GRACE);
    // held still, it paints just that square, never a whole patch, as a hold does anywhere
    gest.holdT = setTimeout(() => { if (gest === g) startDirectPaint(); }, HOLD_PAINT);
    return;
  }
  if (G.left > 0 && e.button !== 2) {
    mode = 'pending'; gest = { start: p, last: p, i, t0: now() };
    gest.holdT = setTimeout(startHoldPaint, HOLD_PAINT);
    // a ring fills under the finger while you hold, so you can see the hold working
    // (only for this touch: a quick tap followed by another touch must not show the ring at the old place)
    const g = gest;
    setTimeout(() => { if (mode === 'pending' && gest === g && gest.holdT && G) { G.hold = { x: p.x, y: p.y, t: now() - 150, show: true }; requestDraw(); } }, 100);
    return;
  }
  mode = 'pending'; gest = { start: p, last: p, i };
});
cv.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId) || !G) return;
  const p = local(e); ptrs.set(e.pointerId, p);
  if (mode === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const s = clamp(gest.s0 * (d / gest.d0), minScale(), maxScale());
    const wx = (gest.m0.x - gest.ox0) / gest.s0, wy = (gest.m0.y - gest.oy0) / gest.s0;
    view.s = s; view.ox = m.x - wx * s; view.oy = m.y - wy * s; clampView(); requestDraw();
  } else if (mode === 'brush') {
    if (G.armed === 'brush') brushLine(gest.last, p);
    gest.last = p; if (G.brush) { G.brush.x = p.x; G.brush.y = p.y; }
    updateProgressUI(); requestDraw();
  } else if (mode === 'paint') {
    if (Math.hypot(p.x - gest.start.x, p.y - gest.start.y) > 10) cancelHold();
    if (paintLine(gest.last, p)) { gest.n++; updateProgressUI(); }
    if (G.brush) { G.brush.x = p.x; G.brush.y = p.y; } requestDraw();
    gest.last = p;
  } else if (mode === 'pending' && gest.direct) {
    gest.path.push(p); gest.last = p;
    if (!gest.moved && Math.hypot(p.x - gest.start.x, p.y - gest.start.y) > 6) gest.moved = true;
    if (gest.moved && now() - gest.t0 >= PINCH_GRACE) startDirectPaint();
  } else if (mode === 'pending') {
    // a busy phone can run the hold timer late: if the finger has been down long enough, the hold wins over a pan
    if (gest.holdT && now() - gest.t0 >= HOLD_PAINT) { startHoldPaint(); if (paintLine(gest.last, p)) { gest.n++; updateProgressUI(); } if (G.brush) { G.brush.x = p.x; G.brush.y = p.y; } gest.last = p; requestDraw(); }
    else if (Math.hypot(p.x - gest.start.x, p.y - gest.start.y) > 10) { cancelHold(); mode = 'pan'; gest.last = p; }
  } else if (mode === 'pan') {
    view.ox += p.x - gest.last.x; view.oy += p.y - gest.last.y; gest.last = p; clampView(); requestDraw();
  }
});
function endPointer(e, cancelled) {
  if (!ptrs.has(e.pointerId) || !G) return;
  ptrs.delete(e.pointerId);
  if (!cancelled) sound.unlock();
  if (mode === 'pinch') {
    // a quick two-finger tap, twice, zooms out to the whole picture
    if (!gest.tapped && now() - gest.t0 < 260 && Math.abs(view.s / gest.s0 - 1) < 0.08) {
      gest.tapped = true;
      if (now() - lastTwoTap < 400) { lastTwoTap = -1e9; zoomFit(); } else lastTwoTap = now();
    }
    if (ptrs.size === 1) { const p = [...ptrs.values()][0]; mode = 'pan'; gest = { last: p, start: p, tapped: true }; }
    else if (!ptrs.size) mode = null;
    return;
  }
  if (ptrs.size) return;
  // a quick swipe across your colour, lifted before the pinch wait was up, still paints
  if (mode === 'pending' && gest.direct && gest.moved && !cancelled) startDirectPaint();
  cancelHold(); // a tap that lifts before the hold time leaves no ring behind
  if (mode === 'paint') { if (G.brush) G.brush.up = now(); if (gest.n) afterFill(); else requestDraw(); }
  else if (mode === 'brush') { if (G.brush) G.brush.up = now(); if (gest.brush.n) { disarm(); afterFill(); } else requestDraw(); }
  else if (mode === 'pending' && !cancelled && G.armed === 'bomb') dropBomb(gest.start);
  else if (mode === 'pending' && !cancelled && G.left > 0) {
    // a tap paints at any zoom; zoomed out it only snaps to a square right under the finger
    const p = gest.start, i = snapCell(p.x, p.y, clamp(view.s, 6, 22));
    if (i >= 0) { strokeN = 0; G.brush = { x: p.x, y: p.y, k: G.sel, up: now() }; if (fillOn()) fillTap(i); else fillCell(i); afterFill(); }
    else {
      const c = gest.i;
      if (c >= 0 && !G.filled[c] && G.pic.cells[c] >= 0) { G.nope = { i: c, t: now() }; wiggle(G.pic.cells[c]); sound.nope(); requestDraw(); }
    }
  }
  mode = null; gest = null;
}
cv.addEventListener('pointerup', (e) => endPointer(e, false));
cv.addEventListener('pointercancel', (e) => endPointer(e, true));
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('wheel', (e) => {
  if (!G) return; e.preventDefault();
  const p = local(e);
  if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX) * 2 && !e.shiftKey) zoomAt(view.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), p.x, p.y);
  else { view.ox -= e.deltaX; view.oy -= e.deltaY; clampView(); requestDraw(); }
}, { passive: false });
addEventListener('keydown', (e) => {
  if (!G || !$('play').classList.contains('on') || $('veil').classList.contains('on')) return;
  if (/^[1-9]$/.test(e.key)) { const k = +e.key - 1; if (G.remain[k] > 0) { G.sel = k; updateSwatches(true); requestDraw(); } }
  else if (e.key === 'f') findNext();
  else if (e.key === '+' || e.key === '=') zoomAt(view.s * 1.25, VW / 2, VH / 2);
  else if (e.key === '-') zoomAt(view.s / 1.25, VW / 2, VH / 2);
});
if (window.ResizeObserver) new ResizeObserver(() => { if ($('play').classList.contains('on')) { resize(); fitSw(); } }).observe(stage);
else addEventListener('resize', () => { if (G) { resize(); fitSw(); } });

// ============================================================ hidden moth
function mothFound() {
  const id = pid(); if (!id) return;
  const r = eco.onMoth(id, G.pic.id, G.pic.tier, !G.helped[G.moth]);
  if (!r.card && !r.dust) return;
  const i = G.moth, x = view.ox + (i % G.pic.w + 0.5) * view.s, y = view.oy + (((i / G.pic.w) | 0) + 0.5) * view.s;
  if (!calm()) {
    const sr = stage.getBoundingClientRect(), m = document.createElement('img');
    m.className = 'flyer'; m.src = mothURL('classic', 6); m.alt = '';
    m.style.left = (sr.left + x - 24) + 'px'; m.style.top = (sr.top + y - 24) + 'px';
    document.body.appendChild(m); setTimeout(() => m.remove(), 1800);
  }
  sound.chord();
  toast(r.hunt ? `Moth hunt done: 3 this week! +${r.dust} Moondust` : r.dust ? `You found the hidden moth! +${r.dust} Moondust` : 'You found the hidden moth! It’s in your Mothbook.');
  jarUI();
}

// ============================================================ finishing, the finished screen and the gallery viewer
function complete() {
  // the tools and the emptied colour bar fade away as the last colour finishes
  G.done = true; $('play').classList.add('finished'); flushSave(); updateSwatches(false); updateProgressUI(); closePower();
  const id = pid();
  const share = ownShare(null);
  G.payout = id ? eco.onPictureDone(id, G.pic.id, G.pic.user ? 4 : G.pic.tier, G.daily, share) : null;
  if (G.payout) G.payout.helped = Math.round(100 * (1 - share));
  jarUI();
  sound.fanfare();
  zoomFit(); G.gridFade = now(); requestDraw();
  if (!calm()) { confetti(G.pic.colors); setTimeout(compHop, 350); }
  const pic = G.pic;
  setTimeout(() => { if (G && G.pic === pic && G.done && $('play').classList.contains('on')) showFinish(true); }, calm() ? 300 : 1300);
}
// a picture drawn square by square into a canvas: greys first, then the colours in the order they were painted
function artCanvas(pic, scale) {
  const c = document.createElement('canvas'); c.width = pic.w * scale; c.height = pic.h * scale;
  c.style.aspectRatio = `${pic.w} / ${pic.h}`;
  const x = c.getContext('2d'); if (x) { x.imageSmoothingEnabled = false; x.drawImage(thumb(pic, allCells(pic)), 0, 0, c.width, c.height); }
  return c;
}
function replayInto(c, pic, order, done) {
  const x = c.getContext('2d'); if (!x || c._replay) return;
  const sc = c.width / pic.w, greys = greysFor(pic), seq = order.length ? order : allCells(pic).filter((i) => pic.cells[i] >= 0);
  for (let i = 0; i < pic.cells.length; i++) { const k = pic.cells[i]; if (k < 0) continue; x.fillStyle = greys[k]; x.fillRect((i % pic.w) * sc, ((i / pic.w) | 0) * sc, sc, sc); }
  const t0 = now(), dur = calm() ? 1 : 3000; let k0 = 0; c._replay = true;
  const step = () => {
    const upto = Math.min(seq.length, Math.ceil(((now() - t0) / dur) * seq.length));
    for (; k0 < upto; k0++) { const i = seq[k0]; x.fillStyle = pic.colors[pic.cells[i]]; x.fillRect((i % pic.w) * sc, ((i / pic.w) | 0) * sc, sc, sc); }
    if (k0 < seq.length && c.isConnected) requestAnimationFrame(step); else { c._replay = false; done && done(); }
  };
  requestAnimationFrame(step);
}
// Save: the share sheet where there is one (Save Image on iPhone), otherwise a download
// Share opens the share sheet with the picture (on iPhone it includes Save Image); where files can't be shared it downloads
async function savePicture(pic) {
  const url = finishedPNG(pic); if (!url) return;
  const name = `${pic.name.replace(/[^\w -]/g, '')}.png`;
  try {
    const blob = await (await fetch(url)).blob(), file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: pic.name }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
function finishedPNG(pic) {
  const S = Math.max(8, Math.min(24, Math.floor(720 / Math.max(pic.w, pic.h))));
  try { return artCanvas(pic, S).toDataURL('image/png'); } catch (e) { return ''; }
}
function nextPicture() {
  const i = PICS.indexOf(G.pic);
  for (let d = 1; d <= PICS.length; d++) { const p = PICS[(i + d) % PICS.length]; if (!loadProgress(p).done) return p; }
  return null;
}
function showFinish(fresh) {
  const pic = G.pic, nx = nextPicture(), pay0 = fresh && G.payout, earned = pay0 ? pay0.finish + pay0.daily : 0;
  const el = $('done');
  el.innerHTML = `<button class="x cap" id="d-x" aria-label="Back to pictures"><i class="cbg"></i>${ICON('close')}</button>
    <p class="kick">FINISHED</p><h1>${esc(pic.name)}</h1><p class="dfacts">${pic.colors.length} colours · ${paintable(pic).toLocaleString()} squares</p>
    <div class="mat"><img class="mo-on" src="${pid() ? mothURL(eco.wallet(pid()).comp, 6) : spriteURL('moth', 6)}" alt=""></div>
    ${earned ? `<div class="pills"><span class="dpill">${ICON('dust')}+${earned} Moondust</span></div>` : ''}
    ${pay0 && pay0.helped ? `<p class="helped">${pay0.helped >= 100 ? 'Painted with power-ups, so no Moondust this time' : `${pay0.helped}% painted with power-ups, so it earned a bit less`}</p>` : ''}
    ${pay0 && pay0.daily ? '<p class="helped">With today’s picture bonus</p>' : ''}
    <div class="dbtns">
      ${nx ? `<button class="btn pri" id="d-next"><span>Next: ${esc(nx.name)}</span>${ICON('next')}</button>` : `<button class="btn pri" id="d-home">${ICON('grid')}All pictures</button>`}
      <div class="row2"><button class="btn" id="d-share">${ICON('share')}Share</button><button class="btn" id="d-replay">${ICON('replay')}Watch replay</button></div>
    </div>`;
  const art = artCanvas(pic, Math.max(2, Math.ceil(600 / Math.max(pic.w, pic.h))));
  el.querySelector('.mat').prepend(art);
  show('done');
  el.querySelector('#d-x').addEventListener('click', () => go(''));
  if (nx) el.querySelector('#d-next').addEventListener('click', () => go(nx.id, true)); else el.querySelector('#d-home').addEventListener('click', () => go(''));
  el.querySelector('#d-share').addEventListener('click', () => savePicture(pic));
  const rb = el.querySelector('#d-replay'), order = G.order.slice();
  const replay = () => { rb.innerHTML = `${ICON('replay')}Replaying…`; replayInto(art, pic, order, () => { rb.innerHTML = `${ICON('replay')}Watch replay`; }); };
  rb.addEventListener('click', replay);
  if (fresh && !calm()) replay();
}
// the gallery viewer: one finished picture at a time, swipe for the next
const viewer = { list: [], i: 0 };
function openViewer(id) {
  const box = $('galw'); viewer.list = box._list && box._list.includes(id) ? box._list.slice() : [id]; viewer.when = box._when || (() => '');
  viewer.i = Math.max(0, viewer.list.indexOf(id)); renderViewer(); show('view');
}
function renderViewer() {
  const el = $('view'), id = viewer.list[viewer.i], pic = picById(id); if (!pic) { show('home'); return; }
  const w = pid() ? eco.wallet(pid()) : { cards: [] }, n = viewer.list.length, when = viewer.when(id);
  el.innerHTML = `<button class="x cap" id="v-x" aria-label="Close"><i class="cbg"></i>${ICON('close')}</button><div class="vtop">${viewer.i + 1} of ${n}</div>
    <div class="vtrack" id="v-track"><div class="vbox"><div></div></div></div>
    ${n > 1 ? `<div class="dots" aria-hidden="true">${viewer.list.map((_, j) => `<i class="${j === viewer.i ? 'on' : ''}"></i>`).join('')}</div>` : ''}
    <div class="vinfo"><h2>${esc(pic.name)}</h2><p>Finished ${when ? (/^(Today|Yesterday)$/.test(when) ? when.toLowerCase() : 'on ' + when) : ''} · ${pic.colors.length} colours · ${paintable(pic).toLocaleString()} squares</p>
      ${w.cards.includes(id) ? `<span class="mtag"><img src="${mothURL('classic', 3)}" alt="">You found the hidden moth</span>` : ''}</div>
    <div class="vbtns"><div class="row2"><button class="btn" id="v-share">${ICON('share')}Share</button><button class="btn pri" id="v-replay">${ICON('replay')}Watch replay</button></div>
      <button class="again" id="v-again">Colour it again</button></div>`;
  const art = artCanvas(pic, Math.max(2, Math.ceil(600 / Math.max(pic.w, pic.h))));
  el.querySelector('.vbox>div').appendChild(art);
  el.querySelector('#v-x').addEventListener('click', () => { show('home'); renderHome(); });
  const rb = el.querySelector('#v-replay');
  rb.addEventListener('click', () => { rb.innerHTML = `${ICON('replay')}Replaying…`; replayInto(art, pic, loadProgress(pic).order, () => { rb.innerHTML = `${ICON('replay')}Watch replay`; }); });
  el.querySelector('#v-share').addEventListener('click', () => savePicture(pic));
  armed(el.querySelector('#v-again'), 'Tap again to start it over', () => { store.del(pkey(pic.id)); go(pic.id); });
  // swipe sideways for the next or previous picture
  const tr = el.querySelector('#v-track'); let sx = null, dx = 0;
  tr.addEventListener('pointerdown', (e) => { sx = e.clientX; dx = 0; tr.style.transition = 'none'; });
  tr.addEventListener('pointermove', (e) => { if (sx == null) return; dx = e.clientX - sx; tr.style.transform = `translateX(${dx}px)`; });
  const end = () => { if (sx == null) return; sx = null; tr.style.transition = 'transform .2s'; tr.style.transform = '';
    if (Math.abs(dx) > 60) { const j = viewer.i + (dx < 0 ? 1 : -1); if (j >= 0 && j < n) { viewer.i = j; renderViewer(); } } };
  tr.addEventListener('pointerup', end); tr.addEventListener('pointercancel', end); tr.addEventListener('pointerleave', end);
}
addEventListener('keydown', (e) => {
  if (!$('view').classList.contains('on')) return;
  if (e.key === 'Escape') { show('home'); renderHome(); }
  const j = viewer.i + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0);
  if (j !== viewer.i && j >= 0 && j < viewer.list.length) { viewer.i = j; renderViewer(); }
});
function confetti(colors) {
  const fx = $('fx'), x = fx.getContext('2d'); if (!x) return;
  const w = innerWidth, h = innerHeight, d = Math.min(devicePixelRatio || 1, 2);
  fx.width = w * d; fx.height = h * d;
  const bits = Array.from({ length: 110 }, () => ({
    x: w / 2 + (Math.random() - 0.5) * 80, y: h * 0.45, vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 15 - 6,
    s: 6 + Math.random() * 7, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: colors[(Math.random() * colors.length) | 0],
  }));
  const t0 = now();
  const step = () => {
    const k = (now() - t0) / 1800;
    x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
    if (k >= 1) return;
    x.globalAlpha = Math.min(1, (1 - k) * 2);
    for (const b of bits) {
      b.vy += 0.45; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.r += b.vr;
      x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.fillStyle = b.c; x.fillRect(-b.s / 2, -b.s / 2, b.s, b.s); x.restore();
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}


// ============================================================ moths and Moondust sheet
// ============================================================ this week: colour every day, and the moth hunt
// Both run Monday to Sunday. Nothing is lost by missing a day except that week's reward.
// a calm line, not a ticking countdown: the week starts again on Monday
const resetText = (d = new Date()) => (d.getDay() === 0 ? 'Resets tonight' : 'Resets Monday');
function weekDots(days) {
  const mon = new Date(); mon.setHours(12, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  return 'MTWTFSS'.split('').map((d, j) => { const t = new Date(mon); t.setDate(mon.getDate() + j); const on = days.includes(dayKey(t)), today = dayKey(t) === dayKey(); return `<span${today ? ' class="today"' : ''}><i class="${on ? 'on' : ''}${today ? ' today' : ''}">${on ? ICON('check') : ''}</i>${d}</span>`; }).join('');
}
function weekGoalText(k) {
  const n = k.days.length, goal = ER.weekGoal;
  const idx = (new Date().getDay() + 6) % 7, today = k.days.includes(dayKey()), canAll = n + (7 - idx - (today ? 1 : 0)) >= 7;
  if (!k.goalPaid) return `${goal - n} more day${goal - n === 1 ? '' : 's'}: +${ER.weekDust}`;
  if (!k.allPaid && canAll) return `All 7 days: +${ER.week7Dust}`;
  return k.allPaid ? 'Every day this week' : 'Weekly goal done';
}
function eventsHTML(id) {
  const k = eco.week(id), cd = resetText();
  const streak = k.streak ? `${k.streak} day${k.streak === 1 ? '' : 's'} in a row` : 'Colour today to start';
  const slots = Array.from({ length: ER.huntGoal }, (_, j) => `<i class="${j < k.moths ? 'on' : ''}"><img src="${mothURL('classic', 2)}" alt=""></i>`).join('');
  const hunt = k.huntPaid ? `All ${ER.huntGoal} found` : `+${ER.huntDust} for ${ER.huntGoal}`;
  return `<div class="events">
    <button class="ev" id="ev-week" aria-label="This week: ${k.days.length} of 7 days coloured, ${streak}. ${weekGoalText(k)}. ${cd}"><small>This week<span data-cd>${cd}</span></small><div class="week">${weekDots(k.days)}</div><b>${streak}</b><em>${ICON('dust')}${weekGoalText(k)}</em></button>
    <button class="ev" id="ev-hunt" aria-label="Moth hunt: ${k.moths} of ${ER.huntGoal} hidden moths found this week, hidden in any picture. ${hunt}. ${cd}"><small>Moth hunt<span>Any picture</span></small><div class="slots">${slots}</div><b>${Math.min(k.moths, ER.huntGoal)} of ${ER.huntGoal} moths</b><em>${ICON('dust')}${hunt}</em></button>
  </div>`;
}
$('cont').addEventListener('click', (e) => { if (e.target.closest('#ev-week, #ev-hunt')) shopSheet(); });
setInterval(() => { if ($('home').classList.contains('on')) { const t = resetText(); document.querySelectorAll('[data-cd]').forEach((el) => { el.textContent = t; }); } }, 30e3);

function shopSheet() {
  const id = pid(); if (!id) { playerSheet(false); return; }
  const w = eco.wallet(id), goal = ER.weekGoal;
  const perDay = ((player() || {}).gentle ? ER.gentleFinds : ER.freeFinds) + (pay.plus() ? ER.plusFinds : 0);
  const moths = TM_ECO.MOTHS.map((m) => {
    const own = w.moths.includes(m.id), cur = w.comp === m.id;
    const btn = cur ? '<span class="tag">With you</span>' : own ? `<button class="chip take" data-m="${m.id}">Take along</button>`
      : `<button class="chip ${w.dust < m.price ? 'short' : ''}" data-m="${m.id}" aria-label="Get ${esc(m.name)} for ${m.price} Moondust">${ICON('dust')}${m.price}</button>`;
    return `<div class="mo ${cur ? 'cur' : ''}"><img src="${mothURL(m.id, 4)}" alt=""><b>${esc(m.name)}</b>${btn}</div>`;
  }).join('');
  openSheet(`
    <div class="dhead">${ICON('dust')}<div><b>${w.dust.toLocaleString()}</b><small>Earned by your own colouring. Never sold.</small></div><img src="${mothURL(w.comp, 4)}" alt=""></div>
    <div class="dgrid">
      <div class="dcard"><small>Free Finds</small><div class="big">${eco.availableFinds(id)}<span>left</span></div><p>${perDay} more a day. Then ${ER.find} Moondust a Find</p></div>
      <div class="dcard"><small>Free Fills</small><div class="big">${eco.fillsLeft(id)}<span>left</span></div><p>${ER.fillFree} more a day. Then ${ER.fill} Moondust a Fill</p></div>
    </div>
    <div class="dsec">Moths</div>
    <div class="moths">${moths}</div>
    <button class="mbook" id="sh-mb" style="margin-top:12px"><img src="${mothURL('classic', 4)}" alt=""><span><b>Mothbook · ${w.cards.length} of ${BASE.length} found</b><small>Every picture hides one moth on a single square</small></span></button>
    <details class="how"><summary>How Moondust works</summary><ul>
      <li>1 for every ${ER.effortPerDust} taps that paint</li>
      <li>${ER.colourDust} for finishing a colour of ${ER.colourMin}+ squares</li>
      <li>Finishing a picture: ${ER.finish.join(', ')} from Quick ones up to Masterpieces</li>
      <li>${ER.moth} for a hidden moth (${ER.mothMaster} in a Masterpiece)</li>
      <li>${ER.daily} for today’s picture, ${ER.weekDust} for colouring on ${goal} days in a week, ${ER.week7Dust} more for all 7</li>
      <li>${ER.huntDust} for finding ${ER.huntGoal} hidden moths yourself in a week</li>
      <li>${ER.fillFree} free Fills a day (saved up to ${ER.fillCap}), then ${ER.fill} Moondust a Fill. Tapping single squares and dragging across your colour are always free</li>
      <li>${perDay} free Finds a day, then ${ER.find} each. Brush ${ER.brush}. Bomb ${ER.bomb}. Lantern ${ER.lantern}. Wand ${ER.wandBase} plus 1 per patch it paints (${ER.wandMin} to ${ER.wandMax})</li>
    </ul><p>Squares a power-up showed or painted don’t earn Moondust, and bonuses count only what you painted yourself. Moondust can’t be bought, and nothing is random.</p></details>
  `, (s) => {
    s.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => {
      const r = eco.buyMoth(id, b.dataset.m), m = TM_ECO.MOTHS.find((x) => x.id === b.dataset.m);
      if (!r.ok) { toast(`${m.name} needs ${r.short} more Moondust`); return; }
      if (r.bought) { sound.fanfare(); toast(`${m.name} is coming with you!`); }
      jarUI(); compUI(); shopSheet();
    }));
  }, { title: 'Moondust' });
}
// Tilemoth Plus: only reachable when payments are switched on
function plusSheet(reason) {
  if (!pay.enabled()) return;
  const why = { picture: 'This picture is part of Tilemoth Plus.', photo: 'You’ve used your free photo picture.', players: 'Free Tilemoth has room for 2 players.' }[reason] || '';
  const can = pay.canBuy();
  openSheet(`
    <img class="moth" src="${spriteURL('moth', 8)}" alt="">
    <h3>Tilemoth Plus</h3>
    ${why ? `<p>${why}</p>` : ''}
    <ul class="plus-list">
      <li>Every picture, with new packs every two weeks</li>
      <li>Unlimited photo pictures with the detail slider</li>
      <li>Up to 8 players on this device</li>
      <li>10 extra Finds and ${ER.plusFills} extra Fills a day</li>
    </ul>
    ${TM_PAY.PLANS.map((p) => `<button class="btn ${p.trialDays ? 'pri' : ''}" data-plan="${p.id}" ${can ? '' : 'disabled'}>${p.label}: ${p.price.AUD}/${p.per}${p.trialDays ? ` · ${p.trialDays} days free` : ''}</button>`).join('')}
    <p class="hint">${can ? 'Renews automatically until you cancel. You can cancel any time, and you’ll be told the price before you pay.' : 'Plus isn’t on sale yet.'} No ads, ever. Moondust and Finds are never sold.</p>
    <button class="btn" id="pl-restore" ${can ? '' : 'disabled'}>Restore a purchase</button>
  `, (s) => {
    s.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => grownUp(() => pay.purchase(b.dataset.plan).then((e) => { if (e) { closeSheet(); renderHome(); toast('Welcome to Tilemoth Plus!'); } }).catch(() => toast('That didn’t go through. Nothing was charged.')))));
    s.querySelector('#pl-restore').addEventListener('click', () => pay.restore().then((e) => { toast(e ? 'Plus restored' : 'No purchase found'); if (e) { closeSheet(); renderHome(); } }).catch(() => toast('Couldn’t check right now')));
  }, { done: 'Close' });
}
// a quick grown-up check before any purchase
function grownUp(then) {
  const a = 6 + ((Math.random() * 4) | 0), b = 6 + ((Math.random() * 4) | 0);
  openSheet(`
    <h3>Ask a grown-up</h3>
    <p>What is ${a} × ${b}?</p>
    <input type="text" inputmode="numeric" id="gu-in" aria-label="Answer" autocomplete="off">
    <button class="btn pri" id="gu-go">Continue</button>
  `, (s) => {
    const go = () => { if (+s.querySelector('#gu-in').value.trim() === a * b) { closeSheet(); then(); } else toast('Not quite. Ask a grown-up to help.'); };
    s.querySelector('#gu-go').addEventListener('click', go);
    s.querySelector('#gu-in').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }, { cancel: true });
}

// ============================================================ pictures from photos (made and kept on this device)
const ukey = () => 'tm:u:' + (player() ? player().id : '');
let userSig = null;
function syncUser() {
  const raw = store.get(ukey()) || '';
  const sig = ukey() + '|' + raw.length + '|' + raw.slice(-24);
  if (sig === userSig) return;
  userSig = sig;
  let list = []; try { list = JSON.parse(raw || '[]'); } catch (e) {}
  PICS = FEED.concat(BASE, list.map(unpackPic).filter(Boolean));
}
// published pictures arrive from src/feed.js: first the ones saved on this device, then any new ones
let feedRaw = [], feedDay = '';
function feedPictures(list) {
  feedRaw = list; feedDay = dayKey();
  const today = feedDay, base = new Set(BASE.map((p) => p.id));
  FEED = list.filter((p) => p.date <= today && !base.has(p.id)).map((p) => {
    try { return Object.assign(unpackScene(p), { feed: true, date: p.date }); } catch (e) { return null; }
  }).filter(Boolean).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.tier - b.tier));
  userSig = null; syncUser();
  if (G) return; // never change the screen under someone who is colouring
  if (location.hash && player()) route(); // a link or reload that named a published picture
  else if ($('home').classList.contains('on')) renderHome();
}
// tomorrow's picture is often saved already; it joins when the date turns over
document.addEventListener('visibilitychange', () => { if (!document.hidden && feedDay && feedDay !== dayKey()) feedPictures(feedRaw); });
function unpackPic(u) {
  try {
    const cells = new Int8Array(u.w * u.h);
    for (let i = 0; i < cells.length; i++) { const ch = u.d[i]; cells[i] = ch === '-' ? -1 : parseInt(ch, 36); }
    return buildPic(u.id, u.name, u.w, u.h, cells, u.cols);
  } catch (e) { return null; }
}
function buildPic(id, name, w, h, cells, cols) {
  const counts = cols.map(() => 0);
  let hash = 0;
  for (let i = 0; i < cells.length; i++) { if (cells[i] >= 0) counts[cells[i]]++; hash = (hash * 31 + cells[i] + 2) >>> 0; }
  return { id, name, tier: 4, w, h, cells, colors: cols, names: nameColours(cols), counts, hash: hash.toString(36), user: true };
}
function nameColours(cols) {
  const seen = {};
  return cols.map((c) => {
    const [r, g, b] = rgb(c).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let hue = 0;
    if (d) hue = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hue *= 60;
    let n;
    if (sat < 0.14 || d < 0.06) n = l > 0.88 ? 'White' : l > 0.62 ? 'Light grey' : l > 0.32 ? 'Grey' : l > 0.13 ? 'Dark grey' : 'Black';
    else {
      n = hue < 14 || hue >= 345 ? 'Red' : hue < 40 ? 'Orange' : hue < 66 ? 'Yellow' : hue < 165 ? 'Green' : hue < 195 ? 'Teal' : hue < 252 ? 'Blue' : hue < 290 ? 'Purple' : 'Pink';
      if ((n === 'Orange' || n === 'Red' || n === 'Yellow') && l < 0.42 && sat < 0.75) n = 'Brown';
      if (n === 'Orange' && l > 0.7) n = 'Peach';
      n = (l > 0.66 ? 'Light ' + n.toLowerCase() : l < 0.34 ? 'Dark ' + n.toLowerCase() : n);
    }
    seen[n] = (seen[n] || 0) + 1;
    return seen[n] > 1 ? `${n} ${seen[n]}` : n;
  });
}
// quantise RGBA pixels to k colours (k-means), tidy lone cells, number colours by size
// A photo becomes a picture: colours chosen by k-means in OKLab (a colour space where equal steps look equal),
// seeded k-means++ style so common colours get numbers before rare outliers. Big pictures keep single squares,
// because that is where fur, grass and hair live; small ones tidy them away.
function makeFromPixels(data, w, h, k, name, id) {
  const n = w * h, lab = new Float32Array(n * 3), alive = new Uint8Array(n);
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  for (let i = 0; i < n; i++) {
    alive[i] = data[i * 4 + 3] > 100 ? 1 : 0;
    const r = lin(data[i * 4]), g = lin(data[i * 4 + 1]), b = lin(data[i * 4 + 2]);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    lab[i * 3] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    lab[i * 3 + 1] = (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s) * 1.1; // a touch more colour
    lab[i * 3 + 2] = (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s) * 1.1;
  }
  const live = []; for (let i = 0; i < n; i++) if (alive[i]) live.push(i);
  if (live.length < 16) return null;
  const d2 = (i, c) => { const a = lab[i * 3] - c[0], b = lab[i * 3 + 1] - c[1], e = lab[i * 3 + 2] - c[2]; return a * a + b * b + e * e; };
  // seeding: k-means++ with a fixed random sequence, so the same photo always gives the same picture
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const C = [[...lab.subarray(live[0] * 3, live[0] * 3 + 3)]];
  { let sx = 0, sy = 0, sz = 0; for (const i of live) { sx += lab[i * 3]; sy += lab[i * 3 + 1]; sz += lab[i * 3 + 2]; } C[0] = [sx / live.length, sy / live.length, sz / live.length]; }
  const md = new Float32Array(n).fill(Infinity);
  while (C.length < k) {
    let tot = 0; const last = C[C.length - 1];
    for (const i of live) { md[i] = Math.min(md[i], d2(i, last)); tot += md[i]; }
    if (tot <= 1e-9) break;
    let r = rnd() * tot, pick = live[live.length - 1];
    for (const i of live) { r -= md[i]; if (r <= 0) { pick = i; break; } }
    C.push([lab[pick * 3], lab[pick * 3 + 1], lab[pick * 3 + 2]]);
  }
  const asg = new Int16Array(n).fill(-1);
  for (let it = 0; it < 14; it++) {
    const sum = C.map(() => [0, 0, 0, 0]); let moved = 0;
    for (const i of live) {
      let best = 0, bd = Infinity;
      for (let j = 0; j < C.length; j++) { const d = d2(i, C[j]); if (d < bd) { bd = d; best = j; } }
      if (asg[i] !== best) moved++;
      asg[i] = best; const t = sum[best]; t[0] += lab[i * 3]; t[1] += lab[i * 3 + 1]; t[2] += lab[i * 3 + 2]; t[3]++;
    }
    for (let j = 0; j < C.length; j++) if (sum[j][3]) C[j] = [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]];
    if (moved < live.length * 0.002) break;
  }
  // colours that look the same get one number: noisy fur or grass otherwise splits into many near-identical
  // blacks or greens, and the picture turns into a speckle of numbers that all paint the same colour
  {
    const cnt = C.map(() => 0); for (const i of live) cnt[asg[i]]++;
    const into = C.map((_, j) => j), top = (j) => { while (into[j] !== j) j = into[j]; return j; };
    for (;;) {
      let bi = -1, bj = -1, bd = 1;
      for (let a = 0; a < C.length; a++) if (cnt[a]) for (let b = a + 1; b < C.length; b++) if (cnt[b]) {
        const x = C[a][0] - C[b][0], y = C[a][1] - C[b][1], z = C[a][2] - C[b][2], lim = (C[a][0] + C[b][0]) / 2 < DARK ? SAME_DARK : SAME_COLOUR;
        const d = (x * x + y * y + z * z) / (lim * lim); // below 1: they look the same
        if (d < bd) { bd = d; bi = a; bj = b; }
      }
      if (bi < 0) break;
      const t = cnt[bi] + cnt[bj];
      C[bi] = C[bi].map((v, q) => (v * cnt[bi] + C[bj][q] * cnt[bj]) / t);
      cnt[bi] = t; cnt[bj] = 0; into[bj] = bi;
    }
    for (const i of live) asg[i] = top(asg[i]);
  }
  // a small picture tidies every lone square; a detailed one keeps those that stand out, because that's the
  // fur and the grass, and tidies those that are nearly their neighbours' colour, which only look like speckle
  const small = Math.max(w, h) <= 48, near = (a, b) => { const x = C[a][0] - C[b][0], y = C[a][1] - C[b][1], z = C[a][2] - C[b][2]; return x * x + y * y + z * z < NEAR_COLOUR * NEAR_COLOUR; };
  for (let pass = 0; pass < 2; pass++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (asg[i] < 0) continue;
    const cnt = {}; let same = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const v = asg[ny * w + nx]; if (v === asg[i]) same = true; else if (v >= 0) cnt[v] = (cnt[v] || 0) + 1;
    }
    if (!same) { const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]; if (top !== undefined && (small || near(asg[i], +top))) asg[i] = +top; }
  }
  const used = C.map(() => 0); for (let i = 0; i < n; i++) if (asg[i] >= 0) used[asg[i]]++;
  const order = C.map((_, j) => j).filter((j) => used[j] > 0).sort((a, b) => used[b] - used[a]);
  const remap = {}; order.forEach((j, x) => (remap[j] = x));
  const cells = new Int8Array(n); for (let i = 0; i < n; i++) cells[i] = asg[i] < 0 ? -1 : remap[asg[i]];
  // back to sRGB, without the extra colour
  const toHex = (c) => {
    const L = c[0], A = c[1] / 1.1, B = c[2] / 1.1;
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const rl = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, gl = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    const g = (v) => { v = clamp(v, 0, 1); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); };
    return '#' + [rl, gl, bl].map((v) => g(v).toString(16).padStart(2, '0')).join('');
  };
  const cols = order.map((j) => toHex(C[j]));
  return buildPic(id || 'my-' + Math.random().toString(36).slice(2, 8), name, w, h, cells, cols);
}
// saves a photo picture; returns false (and keeps every saved one) when there's no room
function saveUserPic(pic) {
  let list = userList();
  const d = Array.from(pic.cells, (c) => (c < 0 ? '-' : c.toString(36))).join('');
  const had = list.some((u) => u.id === pic.id);
  if (!had && list.length >= MAX_PHOTOS) return false;
  list = list.filter((u) => u.id !== pic.id);
  list.push({ id: pic.id, name: pic.name, w: pic.w, h: pic.h, d, cols: pic.colors });
  const ok = store.set(ukey(), JSON.stringify(list));
  userSig = null; syncUser();
  return ok;
}
function deleteUserPic(id) {
  const list = userList();
  store.set(ukey(), JSON.stringify(list.filter((u) => u.id !== id))); store.del(pkey(id));
  userSig = null; syncUser();
}
// one slider from Easy to Hard sets both how many squares across and how many colours
const photoLevel = (t) => ({ long: 32 + Math.round((t * 96) / 8) * 8, k: Math.round(8 + t * 22) });
// the next free number, so names don't repeat after a delete
const nextPhotoName = () => `Photo ${userList().reduce((n, u) => { const m = /^Photo (\d+)$/.exec(u.name || ''); return m ? Math.max(n, +m[1]) : n; }, 0) + 1}`;
// a picture from a photo or a camera frame (anything drawImage takes): Square takes the largest square,
// where cx and cy put it; Whole keeps the photo's shape
function photoPic(img, IW, IH, opt, name) {
  const { long, k } = opt;
  const cw = opt.square ? Math.min(IW, IH) : IW, ch = opt.square ? Math.min(IW, IH) : IH;
  const sx0 = Math.round((IW - cw) * opt.cx), sy0 = Math.round((IH - ch) * opt.cy);
  const sc = long / Math.max(cw, ch);
  const w = Math.max(8, Math.round(cw * sc)), h = Math.max(8, Math.round(ch * sc));
  // shrink in steps so the small picture keeps its detail
  let src = document.createElement('canvas'); src.width = cw; src.height = ch; src.getContext('2d').drawImage(img, sx0, sy0, cw, ch, 0, 0, cw, ch);
  let sw = cw, sh = ch;
  while (sw / 2 > w * 2) {
    const c = document.createElement('canvas'); c.width = Math.round(sw / 2); c.height = Math.round(sh / 2);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
    src = c; sw = c.width; sh = c.height;
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
  return makeFromPixels(x.getImageData(0, 0, w, h).data, w, h, k, name);
}
// the photo picked from the library: into the camera screen when it's open, otherwise the photo sheet
$('photo').addEventListener('change', () => {
  const f = $('photo').files && $('photo').files[0]; if (!f) return;
  if (!player()) { toast('Add a player first'); return; }
  const url = URL.createObjectURL(f), img = new Image();
  img.onerror = () => { URL.revokeObjectURL(url); toast('That photo couldn’t be opened. Try another one.'); };
  img.onload = () => {
    URL.revokeObjectURL(url);
    if (cam.on) { camStill(img, img.naturalWidth, img.naturalHeight, false); return; }
    // Fine tune has detail and colours on their own. The preview follows as they move.
    // A new photo starts at full detail and square, like the photo apps people compare us with;
    // Easy is one slide away.
    const START = 1, opt = Object.assign(photoLevel(START), { square: true, cx: 0.5, cy: 0.5 }), level = photoLevel;
    let made = null, buildT = 0;
    const name = nextPhotoName();
    const build = () => {
      made = photoPic(img, img.naturalWidth, img.naturalHeight, opt, name);
      const prev = $('sheet').querySelector('.mk-prev');
      if (prev && made) {
        const t = thumb(made, [...Array(made.cells.length).keys()]); prev.width = t.width; prev.height = t.height; prev.getContext('2d').drawImage(t, 0, 0);
        // keep the photo's shape: as wide as fits, but never taller than the cap, so a portrait photo isn't squashed
        const a = made.w / made.h; prev.style.aspectRatio = `${made.w} / ${made.h}`; prev.style.width = `min(100%, 320px, calc(38dvh * ${a.toFixed(4)}))`;
      }
      const note = $('sheet').querySelector('#mk-note'); if (note && made) note.textContent = `${made.w} × ${made.h} squares · ${made.colors.length} colours`;
    };
    const rebuild = () => { clearTimeout(buildT); buildT = setTimeout(() => { try { build(); } catch (e) {} }, 90); };
    openSheet(`
      <p class="mk-sub">Your photo stays on this device.</p>
      <div class="seg mk-shape" role="radiogroup" aria-label="Shape"><button role="radio" aria-checked="${!opt.square}" data-sq="0">Whole photo</button><button role="radio" aria-checked="${opt.square}" data-sq="1">Square</button></div>
      <canvas class="mk-prev${opt.square && img.naturalWidth !== img.naturalHeight ? ' drag' : ''}"></canvas>
      <p class="hint" id="mk-note"></p>
      <label class="cam-rng mk-rng"><small aria-hidden="true">Easy</small><input type="range" id="mk-lvl" min="0" max="100" step="5" value="${START * 100}" aria-label="How hard, from easy to hard"><small aria-hidden="true">Hard</small></label>
      <details class="fine"><summary>Fine tune</summary>
        <label class="rng"><span>Detail</span><input type="range" id="mk-long" min="24" max="128" step="8" value="${opt.long}" aria-label="Detail"><small>Less</small><small>More</small></label>
        <label class="rng"><span>Colours</span><input type="range" id="mk-k" min="4" max="32" step="1" value="${opt.k}" aria-label="Colours"><small>Fewer</small><small>More</small></label>
      </details>
      <button class="btn pri" id="mk-go">${ICON('check')}Start colouring</button>
    `, (sh) => {
      sh.querySelector('#mk-lvl').addEventListener('input', (e) => {
        Object.assign(opt, level(+e.target.value / 100));
        sh.querySelector('#mk-long').value = opt.long; sh.querySelector('#mk-k').value = opt.k; rebuild();
      });
      sh.querySelector('#mk-long').addEventListener('input', (e) => { opt.long = +e.target.value; rebuild(); });
      sh.querySelector('#mk-k').addEventListener('input', (e) => { opt.k = +e.target.value; rebuild(); });
      // Whole photo or Square; in Square, drag the preview to choose which part of the photo
      const segs = sh.querySelectorAll('.mk-shape button'), prev = sh.querySelector('.mk-prev');
      segs.forEach((b) => b.addEventListener('click', () => {
        opt.square = b.dataset.sq === '1'; segs.forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        prev.classList.toggle('drag', opt.square && img.naturalWidth !== img.naturalHeight); rebuild();
      }));
      let dragAt = null;
      prev.addEventListener('pointerdown', (e) => { if (!opt.square) return; dragAt = { x: e.clientX, y: e.clientY, cx: opt.cx, cy: opt.cy }; try { prev.setPointerCapture(e.pointerId); } catch (err) {} });
      prev.addEventListener('pointermove', (e) => {
        if (!dragAt) return;
        const r = prev.getBoundingClientRect(), IW = img.naturalWidth, IH = img.naturalHeight, side = Math.min(IW, IH);
        // dragging the picture right shows more of the photo's left, like moving a photo under a frame
        if (IW > IH) opt.cx = clamp(dragAt.cx - ((e.clientX - dragAt.x) / r.width) * (side / (IW - side)), 0, 1);
        if (IH > IW) opt.cy = clamp(dragAt.cy - ((e.clientY - dragAt.y) / r.height) * (side / (IH - side)), 0, 1);
        rebuild();
      });
      ['pointerup', 'pointercancel'].forEach((ev) => prev.addEventListener(ev, () => { dragAt = null; }));
      sh.querySelector('#mk-go').addEventListener('click', () => {
        clearTimeout(buildT); try { build(); } catch (e) {}
        if (!keepPhotoPic(made)) return;
        closeSheet(); go(made.id);
      });
    }, { cancel: true, title: 'Make a picture' });
    try { build(); } catch (e) { closeSheet(); toast('That photo couldn’t be used. Try another one.'); }
  };
  img.src = url;
});

// keeps a new photo picture; says why when it can't
function keepPhotoPic(made) {
  if (!made) return false;
  if (userList().length >= MAX_PHOTOS) { photosFullSheet(); return false; }
  if (!saveUserPic(made) && store.ok) { toast('This device is out of room, so this picture couldn’t be kept. Delete an old photo picture and try again.'); return false; }
  return true;
}

// ============================================================ camera: a live view made of squares
// The photo button opens the camera, after that tap and not before. The view is the camera shrunk to the
// squares the slider sets, in its own colours; the shutter freezes it and shows the picture as it will
// be coloured, with the slider still live. A library photo uses the same view. Frames never leave the
// device, and the camera stops when the screen closes, after the shutter, and when the app is hidden.
// No hash change while the camera runs: an installed iPhone app forgets the camera permission on one.
const cam = { on: false, stream: null, facing: 'environment', state: 'live', t: 1, still: null, made: null, raf: 0, cx: 0.5, cy: 0.5, pushed: false, buildT: 0, hadLive: false, name: '' };
const camOK = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
let camMid = null;
function camOpen() {
  Object.assign(cam, { on: true, t: 1, still: null, made: null, state: 'live', hadLive: false, name: nextPhotoName() });
  $('cam-lvl').value = 100; $('cam').classList.add('on'); $('cam').setAttribute('aria-hidden', 'false');
  try { history.pushState({ cam: 1 }, ''); cam.pushed = true; } catch (e) { cam.pushed = false; }
  camUI(); camStart();
}
function camStop() {
  cancelAnimationFrame(cam.raf); cam.raf = 0;
  if (cam.stream) { cam.stream.getTracks().forEach((t) => t.stop()); cam.stream = null; }
  const v = $('cam-v'); if (v) v.srcObject = null;
}
function camHide() { cam.on = false; clearTimeout(cam.buildT); camStop(); $('cam').classList.remove('on'); $('cam').setAttribute('aria-hidden', 'true'); }
function camClose(fromBack) {
  if (!cam.on) return;
  camHide();
  if (cam.pushed && !fromBack) history.back();
  cam.pushed = false;
}
function camMsg(text, retry) {
  const m = $('cam-msg'); m.classList.toggle('on', !!text);
  const off = cam.state === 'off' || retry !== undefined;
  // the words go in a steady live region, so a screen reader hears only them, not the buttons again;
  // the privacy line shows here, before the camera is allowed and when it's off, where it answers the worry
  $('cam-say').textContent = text ? `${text} Your photo stays on this device.` : '';
  $('cam-acts').innerHTML = text && off ? `<button class="btn pri" id="cam-pick">${ICON('photo')}Choose a photo</button>${retry ? '<button class="btn" id="cam-retry">Try again</button>' : ''}` : '';
}
async function camStart() {
  if (!camOK()) { camOff('This browser can’t open the camera here. You can choose a photo instead.'); return; }
  cam.state = 'live'; camUI(); camMsg('Starting the camera…');
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: cam.facing }, width: { ideal: 1280 }, height: { ideal: 1280 } } });
    if (!cam.on || cam.state !== 'live' || document.hidden) { s.getTracks().forEach((t) => t.stop()); return; }
    cam.stream = s; cam.hadLive = true;
    const v = $('cam-v'); v.srcObject = s; try { await v.play(); } catch (e) {}
    camMsg(''); camUI(); camLoop(); camFlipCheck();
  } catch (e) {
    if (!cam.on) return;
    const n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') camOff('The camera is off for Tilemoth. You can choose a photo instead, or allow the camera in your phone’s settings.', true);
    else if (n === 'NotReadableError' || n === 'AbortError') camOff('Another app is using the camera. Close it and try again, or choose a photo.', true);
    else camOff('No camera was found. You can choose a photo instead.');
  }
}
function camOff(text, retry) { camStop(); cam.state = 'off'; camMsg(text, !!retry); camUI(); }
function camLoop() {
  cancelAnimationFrame(cam.raf);
  const step = () => { if (!cam.on || cam.state !== 'live') return; camDrawLive(); cam.raf = requestAnimationFrame(step); };
  cam.raf = requestAnimationFrame(step);
}
// a cheap downscale per frame: the middle square of the camera, mirrored for the selfie camera as on any camera
function camDrawLive() {
  const v = $('cam-v'); if (!v || v.readyState < 2 || !v.videoWidth) return;
  const { long } = photoLevel(cam.t), VW2 = v.videoWidth, VH2 = v.videoHeight, side = Math.min(VW2, VH2);
  if (!camMid) { camMid = document.createElement('canvas'); camMid.width = camMid.height = 256; }
  const m = camMid.getContext('2d'); m.save(); m.imageSmoothingQuality = 'high';
  if (cam.facing === 'user') { m.translate(256, 0); m.scale(-1, 1); }
  m.drawImage(v, (VW2 - side) / 2, (VH2 - side) / 2, side, side, 0, 0, 256, 256); m.restore();
  const cv = $('cam-cv'); if (cv.width !== long) { cv.width = long; cv.height = long; }
  const c = cv.getContext('2d'); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(camMid, 0, 0, long, long);
}
function camShoot() {
  const v = $('cam-v'); if (cam.state !== 'live' || !v.videoWidth) return;
  const side = Math.min(v.videoWidth, v.videoHeight), S = Math.min(side, 1024), c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'); if (cam.facing === 'user') { x.translate(S, 0); x.scale(-1, 1); }
  x.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, S, S);
  sound.unlock(); camStill(c, S, S, true);
}
// a frozen frame or a library photo: shows the picture as it will be coloured
function camStill(img, w, h, fromCam) {
  camStop(); camMsg('');
  cam.still = { img, w, h, fromCam }; cam.cx = 0.5; cam.cy = 0.5; cam.state = 'still'; cam.made = null;
  camUI(); camBuild();
}
function camBuild() {
  if (!cam.still) return;
  const { img, w, h } = cam.still;
  cam.made = photoPic(img, w, h, Object.assign(photoLevel(cam.t), { square: true, cx: cam.cx, cy: cam.cy }), cam.name);
  const cv = $('cam-cv'), made = cam.made; if (!made) return;
  const t = thumb(made, [...Array(made.cells.length).keys()]); cv.width = t.width; cv.height = t.height; cv.getContext('2d').drawImage(t, 0, 0);
  camNote(true);
}
function camRebuild() { clearTimeout(cam.buildT); cam.buildT = setTimeout(() => { try { camBuild(); } catch (e) {} }, 90); }
// the size, under the slider and spoken with it: exact once a still picture is made (exact), otherwise
// what the slider asks for, so it never speaks the size of the step before
function camNote(exact) {
  const { long, k } = photoLevel(cam.t), m = exact && cam.state === 'still' && cam.made;
  const [w, h, n, about] = m ? [m.w, m.h, m.colors.length, ''] : [long, long, k, 'about '];
  $('cam-lvl').setAttribute('aria-valuetext', `${w} by ${h} squares, ${about}${n} colours`);
  $('cam-size').textContent = `${w} × ${h} squares · ${about}${n} colours`;
  const pick = cam.state === 'still' && cam.still && cam.still.w !== cam.still.h;
  $('cam-hint').hidden = !pick; $('cam-pos').hidden = !pick;
  if (pick) { const wide = cam.still.w > cam.still.h, v = Math.round((wide ? cam.cx : cam.cy) * 100); $('cam-pos').value = v; $('cam-pos').setAttribute('aria-valuetext', v < 34 ? (wide ? 'Left' : 'Top') : v > 66 ? (wide ? 'Right' : 'Bottom') : 'Middle'); }
}
function camUI() {
  const el = $('cam'), st = cam.state;
  el.dataset.state = st;
  const shot = $('cam-shot'), back = $('cam-again');
  shot.disabled = st === 'off';
  shot.setAttribute('aria-label', st === 'still' ? 'Start colouring this picture' : 'Take the photo');
  shot.innerHTML = `<i>${st === 'still' ? ICON('check') : ''}</i>`;
  back.hidden = !(st === 'still' && cam.hadLive);
  $('cam-flip').hidden = st !== 'live' || cam.oneCam === true;
  $('cam-cv').classList.toggle('drag', st === 'still' && cam.still && cam.still.w !== cam.still.h);
  camNote(true);
}
async function camFlipCheck() {
  try { const d = await navigator.mediaDevices.enumerateDevices(); cam.oneCam = d.filter((x) => x.kind === 'videoinput').length < 2; } catch (e) { cam.oneCam = false; }
  camUI();
}
function camUse() {
  if (cam.state !== 'still') return;
  clearTimeout(cam.buildT); try { camBuild(); } catch (e) {}
  const made = cam.made; if (!keepPhotoPic(made)) return;
  camHide();
  // the camera's history step becomes the pictures screen, and the picture opens on top as usual
  if (cam.pushed) { try { history.replaceState(null, ''); } catch (e) {} cam.pushed = false; }
  go(made.id);
}
$('cam-x').addEventListener('click', () => camClose(false));
$('cam-shot').addEventListener('click', () => { if (cam.state === 'live') camShoot(); else if (cam.state === 'still') camUse(); });
$('cam-lib').addEventListener('click', () => { $('photo').value = ''; $('photo').click(); });
$('cam-again').addEventListener('click', () => { cam.still = null; cam.made = null; camStart(); });
$('cam-flip').addEventListener('click', () => { cam.facing = cam.facing === 'user' ? 'environment' : 'user'; camStop(); camStart(); });
$('cam-lvl').addEventListener('input', (e) => { cam.t = +e.target.value / 100; camNote(false); if (cam.state === 'still') camRebuild(); });
// which part of a photo that isn't square: for keyboards and screen readers, beside dragging and tapping
$('cam-pos').addEventListener('input', (e) => { if (!cam.still) return; const v = +e.target.value / 100; if (cam.still.w > cam.still.h) cam.cx = v; else cam.cy = v; camNote(false); camRebuild(); });
$('cam-msg').addEventListener('click', (e) => { if (e.target.closest('#cam-retry')) camStart(); else if (e.target.closest('#cam-pick')) { $('photo').value = ''; $('photo').click(); } });
// in a still library photo that isn't square, drag to choose which square of it to colour, or tap where it should centre
(() => {
  const cv = $('cam-cv'); let at = null;
  cv.addEventListener('pointerdown', (e) => { if (cam.state !== 'still' || !cam.still || cam.still.w === cam.still.h) return; at = { x: e.clientX, y: e.clientY, cx: cam.cx, cy: cam.cy, moved: false }; try { cv.setPointerCapture(e.pointerId); } catch (err) {} });
  cv.addEventListener('pointermove', (e) => {
    if (!at) return;
    if (!at.moved && Math.hypot(e.clientX - at.x, e.clientY - at.y) < 6) return;
    at.moved = true;
    const r = cv.getBoundingClientRect(), { w, h } = cam.still, side = Math.min(w, h);
    if (w > h) cam.cx = clamp(at.cx - ((e.clientX - at.x) / r.width) * (side / (w - side)), 0, 1);
    if (h > w) cam.cy = clamp(at.cy - ((e.clientY - at.y) / r.height) * (side / (h - side)), 0, 1);
    camRebuild();
  });
  cv.addEventListener('pointerup', (e) => {
    if (at && !at.moved) {
      // a tap: the tapped point becomes the middle of the square
      const r = cv.getBoundingClientRect(), { w, h } = cam.still, side = Math.min(w, h);
      if (w > h) cam.cx = clamp((at.cx * (w - side) + ((e.clientX - r.left) / r.width) * side - side / 2) / (w - side), 0, 1);
      if (h > w) cam.cy = clamp((at.cy * (h - side) + ((e.clientY - r.top) / r.height) * side - side / 2) / (h - side), 0, 1);
      camRebuild();
    }
    at = null;
  });
  cv.addEventListener('pointercancel', () => { at = null; });
})();
addEventListener('popstate', () => { if (cam.on) camClose(true); });
document.addEventListener('visibilitychange', () => { if (!cam.on) return; if (document.hidden) camStop(); else if (cam.state === 'live' && !cam.stream) camStart(); });
addEventListener('pagehide', () => { if (cam.on) camStop(); });
addEventListener('keydown', (e) => { if (cam.on && e.key === 'Escape') camClose(false); });

// ============================================================ routing
function show(id) { ['home', 'play', 'done', 'view'].forEach((s) => $(s).classList.toggle('on', s === id)); updShow(); }
let navDepth = 0;
// Opening a picture adds one history step, so Back on the device returns to the pictures.
// "Next" swaps the finished picture for the next one, so closing never steps back into it.
function go(id, swap) {
  if (id && swap && navDepth > 0 && location.hash) { if (location.hash !== '#' + id) location.replace('#' + id); else route(); }
  else if (id) { if (location.hash !== '#' + id) { navDepth++; location.hash = id; } else route(); }
  else if (navDepth > 0 && location.hash) { const n = navDepth; navDepth = 0; history.go(-n); }
  else { if (location.hash) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; return; } } route(); }
}
function route() {
  const id = decodeURIComponent(location.hash.slice(1));
  if (cam.on && id) camHide();
  if ($('veil').classList.contains('on') && !$('veil').dataset.lock) closeSheet();
  if (id && picById(id) && player()) openPicture(id);
  else { if (G) flushSave(); G = null; show('home'); renderHome(); }
  try { window.claude?.hot?.snapshot?.(() => ({ route: location.hash })); } catch (e) {}
}
addEventListener('hashchange', route);

// ============================================================ home screen app and updates
// Only the Cloudflare site sets TM_SW. The service worker caches the app for
// offline play and waits when a new version arrives; the banner below asks
// before swapping, and only on the pictures screen, so nobody loses a stroke.
function standalone() { return !!(matchMedia('(display-mode: standalone)').matches || navigator.standalone); }
const upd = { reg: null, ready: false, going: false };
function updShow() { const on = upd.ready && $('home').classList.contains('on') && !$('veil').classList.contains('on'); $('upd').classList.toggle('on', on); $('upd').setAttribute('aria-hidden', !on); }
function updOffer() { upd.ready = true; updShow(); }
function updApply() {
  if (upd.going) return; upd.going = true;
  if (G) flushSave();
  const reload = () => location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
  const w = upd.reg && upd.reg.waiting;
  if (w) w.postMessage({ type: 'SKIP_WAITING' });
  setTimeout(reload, 2000); // in case the new version never takes over
}
function pwaInit() {
  $('upd-go').addEventListener('click', updApply);
  if (!window.TM_SW || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register(window.TM_SW).then((r) => {
    upd.reg = r;
    const watch = (w) => w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) updOffer(); });
    if (r.waiting && navigator.serviceWorker.controller) updOffer();
    watch(r.installing);
    r.addEventListener('updatefound', () => watch(r.installing));
    const check = () => r.update().catch(() => {});
    setInterval(check, 2 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  }).catch(() => {});
}

// ============================================================ storage version and keeping data safe
// progress lives in localStorage under tm:*; updates never clear it. When the shape of saved data changes,
// a step is added here and runs once.
const STORE_VERSION = 5;
function migrate() {
  const v = +store.get('tm:v') || 1;
  if (v < 2) { /* v2 added wallets (tm:w:*) and known pictures (tm:k:*); both start fresh, nothing to convert */ }
  if (v < 3) { /* v3 wallets gain a days-in-a-row streak, the day 7 reward and the moth hunt; TM_ECO's upgrade() adds them when each wallet is first opened */ }
  if (v < 4) { /* v4 wallets gain Fills (Fill now uses them); TM_ECO's upgrade() gives each wallet a full stack when first opened */ }
  if (v < 5) { /* v5: 5 free Fills a day kept up to 10, then 1 Moondust a Fill; TM_ECO's upgrade() trims each v4 stack to 10 and gives the rest back as Moondust */ }
  if (v !== STORE_VERSION) store.set('tm:v', String(STORE_VERSION));
}
// ask the browser not to clear Tilemoth's data when space runs low (Safari honours this for Home Screen apps)
function keepData() { try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {} }
// if something breaks, save first, then say so once without stopping play
let errShown = false;
function onError(msg, err) {
  try { if (G) flushSave(); } catch (e) {}
  if (!errShown) { errShown = true; try { toast('Something went wrong. Your colouring is saved.'); } catch (e) {} }
  try { console.error('[tilemoth]', msg); } catch (e) {}
  TM_REPORT.send(msg, err && err.stack);
}
addEventListener('error', (e) => onError(e.message || e.error, e.error));
addEventListener('unhandledrejection', (e) => onError(e.reason && e.reason.message || 'rejection', e.reason));

// ============================================================ boot
function boot() {
  migrate();
  if (players.length) keepData();
  pwaInit();
  players.forEach((p) => markKnown(p.id));
  document.documentElement.classList.toggle('calm', !!settings.calm);
  const logo = spriteURL('moth', 6); $('logo').src = logo;
  // home-screen icon generated from the moth sprite
  const ic = spriteURL('moth', 12, '#fbf7f0', 2);
  if (ic && !document.querySelector('link[rel=apple-touch-icon]')) { const l = document.createElement('link'); l.rel = 'apple-touch-icon'; l.href = ic; document.head.appendChild(l); }
  if (ic && !document.querySelector('link[rel=icon]')) { const l = document.createElement('link'); l.rel = 'icon'; l.href = spriteURL('moth', 4, null, 1); document.head.appendChild(l); }
  if (!players.length) { show('home'); renderHome(); playerSheet(true); }
  else { if (!player()) curId = players[0].id; route(); }
  if (typeof TM_FEED !== 'undefined') TM_FEED.start(feedPictures);
  if (!store.ok) setTimeout(() => toast('Heads up: this browser won’t keep progress after closing.'), 800);
}
const safeBoot = () => {
  try { boot(); }
  catch (e) {
    console.error('[tilemoth] boot', e);
    TM_REPORT.send('boot: ' + (e && e.message), e && e.stack);
    document.body.insertAdjacentHTML('beforeend', '<div class="fail"><b>Tilemoth couldn’t start.</b><p>Your pictures are still saved on this device.</p><button>Try again</button></div>');
    document.querySelector('.fail button').addEventListener('click', () => location.reload());
  }
};
const hot = window.claude && window.claude.hot;
if (hot && hot.ready) hot.ready((d) => { if (d && d.route && !location.hash) location.hash = d.route; safeBoot(); });
else safeBoot();
// test hook
window.__tm = { mothTaps, compFly, get G() { return G; }, view, requestDraw, feedPictures, dailyPicture, AREA: () => AREA, numScale: numFull, numPx, numAlpha, get PICS() { return PICS; }, makeFromPixels, saveUserPic, store, openPicture, findNext, go, fillCell, afterFill, settings, centreOn, clampView, fitView, VW: () => VW, VH: () => VH, updateSwatches, eco, pay, earnFx, get jarRoll() { return jarRoll; }, get cam() { return cam; } };
}
