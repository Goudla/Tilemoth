// Whole player journeys in a real browser. Each bug Doug found by hand has a check here.
// Tags: @smoke also runs against the live site after a deploy, @ipad runs on the iPad,
// @sw runs in Chromium (service worker: offline and the update banner).
const { test, expect } = require('@playwright/test');

const DAY = new Date('2026-12-21T10:00:00');
const calm = { 'tm:settings': JSON.stringify({ seenColour: true, sound: false, calm: true }) };

// open the app, optionally with saved data put in place before the first load only
async function open(page, seed, path = '/') {
  await page.clock.setFixedTime(DAY);
  if (seed) await page.addInitScript((s) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v)); } }, seed);
  await page.goto(path);
}
async function addPlayer(page, name = 'Ava') {
  await page.locator('#pname').fill(name);
  await page.locator('#padd').click();
  await expect(page.locator('#home')).toHaveClass(/on/);
}
const settled = (page) => page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
async function fresh(page) { await open(page, calm); await addPlayer(page); await settled(page); }
async function openPic(page, id) {
  await page.evaluate((i) => window.__tm.go(i), id);
  await expect(page.locator('#play')).toHaveClass(/on/);
  // let fonts load and the layout settle, so square positions don't move between measuring and tapping
  await settled(page);
  await page.waitForTimeout(150);
}
// where square i is on screen, in page coordinates
const cellXY = (page, i) => page.evaluate((i) => {
  const T = window.__tm, v = T.view, W = T.G.pic.w, r = document.getElementById('cv').getBoundingClientRect();
  return { x: r.left + v.ox + ((i % W) + 0.5) * v.s, y: r.top + v.oy + (((i / W) | 0) + 0.5) * v.s, s: v.s };
}, i);
const state = (page) => page.evaluate(() => { const G = window.__tm.G; return { s: window.__tm.view.s, sel: G.sel, left: G.left, filled: [...G.filled].reduce((a, b) => a + b, 0) }; });
// the first unpainted square of the chosen colour that is clear of the buttons
const target = (page) => page.evaluate(() => {
  const T = window.__tm, G = T.G, v = T.view, a = T.AREA(), W = G.pic.w;
  for (let i = 0; i < G.pic.cells.length; i++) {
    if (G.pic.cells[i] !== G.sel || G.filled[i]) continue;
    const x = v.ox + ((i % W) + 0.5) * v.s, y = v.oy + (((i / W) | 0) + 0.5) * v.s;
    if (x > a.x + 4 && x < a.x + a.w - 64 && y > a.y + 4 && y < a.y + a.h - 4) return i;
  }
  return -1;
});
const wallet = (page) => page.evaluate(() => window.__tm.eco.wallet(localStorage.getItem('tm:cur')));
const rect = (page, sel) => page.locator(sel).first().boundingBox();
const overlaps = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('@smoke a fresh install asks for a name, then shows the pictures', async ({ page }) => {
  await open(page);
  await expect(page.locator('#pname')).toBeVisible();
  await addPlayer(page, 'Sam');
  await expect(page.locator('.tile').first()).toBeVisible();
  await expect(page.getByRole('tab', { name: /Gallery/ })).toBeVisible();
});

test('@smoke @ipad a tap paints the square under the finger, zoomed right out, and never zooms', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  const before = await state(page), i = await target(page), p = await cellXY(page, i);
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(400);
  const after = await state(page);
  expect(after.filled).toBeGreaterThan(before.filled);
  expect(await page.evaluate((i) => window.__tm.G.filled[i], i)).toBe(1);
  expect(after.s).toBeCloseTo(before.s, 3);
});

test('the Bomb paints every colour round a tap for 8 Moondust and puts itself away', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  const dust = () => page.evaluate(() => window.__tm.eco.wallet(JSON.parse(localStorage.getItem('tm:players'))[0].id).dust);
  await page.evaluate(() => { window.__tm.eco.wallet(JSON.parse(localStorage.getItem('tm:players'))[0].id).dust = 40; });
  await page.locator('#more').click();
  await page.locator('[data-pw=bomb]').click();
  await expect(page.locator('#more')).toHaveClass(/armed/);
  await expect(page.locator('#pill')).toContainText('Tap where the bomb');
  const before = await state(page), p = await cellXY(page, await target(page));
  await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(400);
  const after = await state(page);
  expect(after.filled - before.filled).toBeGreaterThan(10);
  expect(await page.evaluate(() => new Set(window.__tm.G.order.slice(-12).map((i) => window.__tm.G.pic.cells[i])).size)).toBeGreaterThan(1);
  expect(await dust()).toBe(32);
  await expect(page.locator('#more')).not.toHaveClass(/armed/);
  expect(after.s).toBeCloseTo(before.s, 3);
});

test('the pictures screen shows this week and the moth hunt, with time left, and opens Moondust', async ({ page }) => {
  await fresh(page);
  await expect(page.locator('#ev-week')).toContainText('This week');
  await expect(page.locator('#ev-week')).toContainText(/Resets (Monday|tonight)/);
  await expect(page.locator('#ev-hunt')).toContainText('0 of 3 moths');
  // the two cards sit side by side and are the same height
  const a = await page.locator('#ev-week').boundingBox(), b = await page.locator('#ev-hunt').boundingBox();
  expect(Math.abs(a.y - b.y)).toBeLessThan(1); expect(Math.abs(a.height - b.height)).toBeLessThan(1);
  await page.locator('#ev-hunt').click();
  await expect(page.locator('#sheet')).toContainText('Moondust');
});

// a small photo-like PNG: soft colour bands with a circle, made here so the test needs no file
function photoPNG(w = 120, h = 90) {
  const zlib = require('zlib'), raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3, inC = Math.hypot(x - w / 2, y - h / 2) < Math.round(Math.min(w, h) * 0.28); raw[o] = inC ? 240 : 40 + x; raw[o + 1] = inC ? 200 : 90 + y; raw[o + 2] = inC ? 40 : 200 - x; } }
  const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
for (const [kind, w, h] of [['portrait', 90, 160], ['square', 100, 100], ['wide', 160, 90]]) {
  test(`a ${kind} photo keeps its shape in the preview and the picture`, async ({ page }) => {
    await fresh(page);
    await page.locator('#photo').setInputFiles({ name: kind + '.png', mimeType: 'image/png', buffer: photoPNG(w, h) });
    await expect(page.locator('#mk-note')).toContainText('squares');
    await page.locator('.mk-shape [data-sq="0"]').click(); await page.waitForTimeout(300);
    for (const lvl of ['0', '30', '100']) {
      await page.locator('#mk-lvl').fill(lvl); await page.waitForTimeout(300);
      const m = (await page.locator('#mk-note').textContent()).match(/(\d+) × (\d+) squares/);
      const box = await page.locator('.mk-prev').boundingBox();
      // the picture has the photo's shape, and the preview shows it unsquashed
      expect(Math.abs(+m[1] / +m[2] - w / h) / (w / h)).toBeLessThan(0.08);
      expect(Math.abs(box.width / box.height - +m[1] / +m[2]) / (+m[1] / +m[2])).toBeLessThan(0.03);
    }
  });
}

test('@ipad a wide (16:9) photo picture moves down towards the middle, clear of the tools', async ({ page }) => {
  await fresh(page);
  await page.evaluate(() => { const T = window.__tm, d = new Uint8ClampedArray(128 * 72 * 4).map((v, i) => (i % 4 === 3 ? 255 : (i * 37) % 255)); const p = T.makeFromPixels(d, 128, 72, 12, 'Photo 1'); T.saveUserPic(p); T.go(p.id); });
  await expect(page.locator('#play')).toHaveClass(/on/); await page.waitForTimeout(300);
  const r = await page.evaluate(() => { const T = window.__tm, A = T.AREA(), v = T.view, P = T.G.pic, cv = document.getElementById('cv').getBoundingClientRect(); return { top: v.oy - A.y, bottom: A.y + A.h - (v.oy + P.h * v.s), picBottom: cv.top + v.oy + P.h * v.s }; });
  // it used to sit at the top with the gap all underneath; now it sits in the middle, or as low as the tools allow
  const toolTop = Math.min((await page.locator('#bucket').boundingBox()).y, (await page.locator('#find').boundingBox()).y);
  expect(r.picBottom).toBeLessThanOrEqual(toolTop);
  expect(Math.abs(r.top - r.bottom) < 4 || r.picBottom >= toolTop - 30).toBe(true);
  expect(r.top).toBeGreaterThan(r.bottom - 60);
});
test('a new photo starts square at full detail, and gets a name no other photo picture has', async ({ page }) => {
  await fresh(page);
  // two photo pictures already kept, after one was deleted: Photo 1 and Photo 3
  await page.evaluate(() => { const T = window.__tm, d = new Uint8ClampedArray(20 * 20 * 4).map((v, i) => (i % 4 === 3 ? 255 : (i * 37) % 255)); ['Photo 1', 'Photo 3'].forEach((n) => T.saveUserPic(T.makeFromPixels(d, 20, 20, 6, n))); });
  await page.locator('#photo').setInputFiles({ name: 'dog.png', mimeType: 'image/png', buffer: photoPNG(900, 1600) });
  const note = page.locator('#mk-note');
  await expect(note).toContainText('128 × 128 squares · 30 colours');
  await expect(page.locator('.mk-shape [data-sq="1"]')).toHaveAttribute('aria-checked', 'true');
  expect(await page.locator('#mk-lvl').inputValue()).toBe('100');
  await expect(page.locator('.mk-prev')).toHaveClass(/drag/);
  // Easy is one slide away
  await page.locator('#mk-lvl').fill('0'); await page.waitForTimeout(300);
  await expect(note).toContainText('32 × 32 squares');
  await page.locator('#mk-lvl').fill('100'); await page.waitForTimeout(300);
  await page.locator('#mk-go').click(); await expect(page.locator('#play')).toHaveClass(/on/);
  expect(await page.evaluate(() => window.__tm.G.pic.name)).toBe('Photo 4');
});

// ---------- the camera
const noCamera = (page) => page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); });
test('with the camera turned off, the camera screen says so plainly and a library photo works the same way', async ({ page }) => {
  await fresh(page); await noCamera(page);
  await page.locator('#mk').click();
  await expect(page.locator('#cam')).toHaveClass(/on/);
  await expect(page.locator('#cam-msg')).toContainText('The camera is off for Tilemoth');
  await expect(page.locator('#cam-shot')).toBeDisabled();
  // with the camera off, the shutter and the slider do nothing, so they're not shown; the message's buttons lead on
  for (const s of ['#cam-shot', '#cam-lvl', '#cam-lib']) await expect(page.locator(s), s).toBeHidden();
  await expect(page.locator('#cam-retry')).toBeVisible();
  await expect(page.locator('#cam-pick')).toBeVisible();
  // a portrait photo from the library: shown as the picture it will be, square, at full detail
  await page.locator('#photo').setInputFiles({ name: 'dog.png', mimeType: 'image/png', buffer: photoPNG(900, 1600) });
  await expect(page.locator('#cam')).toHaveAttribute('data-state', 'still');
  await expect(page.locator('#cam-lvl')).toHaveAttribute('aria-valuetext', /^128 by 128 squares/);
  await expect(page.locator('#cam-shot')).toHaveAttribute('aria-label', 'Start colouring this picture');
  await expect(page.locator('#cam-size')).toHaveText(/^128 × 128 squares · \d+ colours$/);
  // the slider still works, and the picture follows it; while the picture is being made the slider speaks the
  // size it asks for, never the size of the step before
  await page.locator('#cam-lvl').fill('0');
  await expect(page.locator('#cam-lvl')).toHaveAttribute('aria-valuetext', /^32 by 32 squares/);
  await page.waitForTimeout(300);
  await expect(page.locator('#cam-lvl')).toHaveAttribute('aria-valuetext', /^32 by 32 squares, \d+ colours$/);
  await expect(page.locator('#cam-size')).toHaveText(/^32 × 32 squares · \d+ colours$/);
  // which part of the photo: a tap puts the square's middle where you tap, and a slider does the same for a
  // keyboard or a screen reader (this photo is tall, so it moves up and down)
  await expect(page.locator('#cam-pos')).toHaveAttribute('aria-label', 'Which part of the photo');
  const t = await page.locator('#cam-cv').boundingBox();
  await page.locator('#cam-cv').dispatchEvent('pointerdown', { clientX: t.x + t.width / 2, clientY: t.y + 4, pointerId: 5 });
  await page.locator('#cam-cv').dispatchEvent('pointerup', { clientX: t.x + t.width / 2, clientY: t.y + 4, pointerId: 5 }); await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__tm.cam.cy)).toBeLessThan(0.5);
  await expect(page.locator('#cam-pos')).toHaveAttribute('aria-valuetext', /Top|Middle/);
  await page.locator('#cam-pos').fill('100'); await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__tm.cam.cy)).toBe(1);
  await expect(page.locator('#cam-pos')).toHaveAttribute('aria-valuetext', 'Bottom');
  await page.locator('#cam-pos').fill('50'); await page.waitForTimeout(300);
  // dragging the photo picks which square of it to colour
  const before = await page.evaluate(() => document.getElementById('cam-cv').toDataURL());
  const b = await page.locator('#cam-cv').boundingBox();
  await page.locator('#cam-cv').dispatchEvent('pointerdown', { clientX: b.x + b.width / 2, clientY: b.y + b.height / 2, pointerId: 4 });
  await page.locator('#cam-cv').dispatchEvent('pointermove', { clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 - 120, pointerId: 4 });
  await page.locator('#cam-cv').dispatchEvent('pointerup', { pointerId: 4 }); await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.getElementById('cam-cv').toDataURL())).not.toBe(before);
  await page.locator('#cam-lvl').fill('100'); await page.waitForTimeout(300);
  await page.locator('#cam-shot').click();
  await expect(page.locator('#play')).toHaveClass(/on/);
  await expect(page.locator('#cam')).not.toHaveClass(/on/);
  expect(await page.evaluate(() => { const p = window.__tm.G.pic; return [p.user, p.w, p.h, p.name]; })).toEqual([true, 128, 128, 'Photo 1']);
  // Back returns to the pictures, not to the camera
  await page.locator('#back').click(); await expect(page.locator('#home')).toHaveClass(/on/);
  await expect(page.locator('#cam')).not.toHaveClass(/on/);
});

test('@ipad the camera screen is one tidy column: the square fills the room, the slider lines up, the shutter is in thumb reach', async ({ page }) => {
  await fresh(page); await noCamera(page);
  await page.locator('#mk').click();
  await expect(page.locator('#cam-msg')).toContainText('The camera is off for Tilemoth');
  // the privacy line is in the message, where it answers the worry, not a line of its own
  await expect(page.locator('#cam-msg')).toContainText('Your photo stays on this device');
  await expect(page.locator('#cam > .cam-safe, #cam-note')).toHaveCount(0);
  for (const photo of [false, true]) {
    if (photo) { await page.locator('#photo').setInputFiles({ name: 'dog.png', mimeType: 'image/png', buffer: photoPNG(900, 1600) }); await expect(page.locator('#cam')).toHaveAttribute('data-state', 'still'); await expect(page.locator('#cam-hint')).toBeVisible(); }
    const vh = page.viewportSize().height, box = async (s) => page.locator(s).boundingBox();
    const stage = await box('.cam-stage'), track = await box('#cam-lvl'), easy = await box('.cam-rng small >> nth=0'), hard = await box('.cam-rng small >> nth=1'), shot = await box('#cam-shot');
    // Easy, the track and Hard sit on one line
    for (const b of [easy, hard]) expect(Math.abs(b.y + b.height / 2 - (track.y + track.height / 2))).toBeLessThan(3);
    // the picture sits in the middle of its room, close to the controls, and the shutter is near the bottom
    const top = await box('.cam-top'), above = stage.y - (top.y + top.height), below = track.y - (stage.y + stage.height);
    expect(below).toBeLessThan(Math.max(80, vh * 0.15)); expect(Math.abs(above - below)).toBeLessThan(40);
    expect(shot.y + shot.height).toBeGreaterThan(vh * 0.8);
    expect(shot.y + shot.height).toBeLessThanOrEqual(vh);
  }
});
test('@ipad Your pictures always comes first, in one row that starts with a way to make another', async ({ page }) => {
  await fresh(page);
  const order = () => page.evaluate(() => [...document.querySelectorAll('#gal section h2')].map((h) => h.textContent));
  // in the same place with no photo pictures yet, so it never moves when the first one is made
  expect((await order())[0]).toBe('Your pictures');
  await expect(page.locator('#gal section').first().locator('button')).toHaveCount(1);
  await expect(page.locator('#gal section').first().locator('button').first()).toHaveAttribute('id', 'mk3');
  for (const n of [1, 2, 5]) {
    await page.evaluate((k) => { const T = window.__tm, d = new Uint8ClampedArray(20 * 20 * 4).map((v, i) => (i % 4 === 3 ? 255 : (i * 37) % 255)); for (let j = 0; j < k; j++) T.saveUserPic(T.makeFromPixels(d, 20, 20, 6, 'Photo')); T.go(''); }, n - (await page.locator('#gal section').first().locator('[data-id^="my-"]').count()));
    await page.waitForTimeout(150);
    expect((await order())[0]).toBe('Your pictures');
    const sec = page.locator('#gal section').first();
    await expect(sec.locator('button').first()).toHaveAttribute('id', 'mk3');
    await expect(sec.locator('[data-id^="my-"]')).toHaveCount(n);
    // one row, however many: the pictures below don't get pushed down
    await expect(sec.locator('.row')).toHaveCount(1);
    expect((await sec.boundingBox()).height).toBeLessThan(260);
  }
  // section lines say what sets them apart, never a time
  for (const t of await page.locator('#gal .tier span').allTextContents()) expect(t).not.toMatch(/minute|hour|or so/);
  await page.locator('#mk3').click(); await expect(page.locator('#cam')).toHaveClass(/on/);
});
test('@cam the camera shows a live view made of squares, and the shutter makes the picture on screen', async ({ page }) => {
  await fresh(page);
  await page.locator('#mk').click();
  await expect(page.locator('#cam')).toHaveClass(/on/);
  await expect.poll(() => page.evaluate(() => !!window.__tm.cam.stream)).toBe(true);
  // the view is drawn from the camera at the slider's size: 128 across at Hard, 32 at Easy
  await expect.poll(() => page.evaluate(() => { const c = document.getElementById('cam-cv'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = new Set(); for (let i = 0; i < d.length; i += 16) s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return c.width === 128 && s.size > 8; })).toBe(true);
  await page.locator('#cam-lvl').fill('0');
  await expect.poll(() => page.evaluate(() => document.getElementById('cam-cv').width)).toBe(32);
  await expect(page.locator('#cam-lvl')).toHaveAttribute('aria-valuetext', /^32 by 32 squares/);
  // smooth enough: count frames for a second at Hard
  await page.locator('#cam-lvl').fill('100');
  const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); }; requestAnimationFrame(f); }));
  console.log('camera view frames in a second at 128 across:', fps);
  expect(fps).toBeGreaterThan(20);
  // the shutter freezes the frame, stops the camera and shows the picture as it will be coloured
  await page.locator('#cam-shot').click();
  await expect(page.locator('#cam')).toHaveAttribute('data-state', 'still');
  expect(await page.evaluate(() => [!!window.__tm.cam.stream, document.getElementById('cam-v').srcObject])).toEqual([false, null]);
  await expect(page.locator('#cam-lvl')).toHaveAttribute('aria-valuetext', /^128 by 128 squares/);
  await expect(page.locator('#cam-again')).toBeVisible();
  // the picture you colour is the one that was on screen
  const shown = await page.evaluate(() => document.getElementById('cam-cv').toDataURL());
  await page.locator('#cam-shot').click();
  await expect(page.locator('#play')).toHaveClass(/on/);
  const made = await page.evaluate(() => { const T = window.__tm, p = T.G.pic, c = document.createElement('canvas'); c.width = p.w; c.height = p.h; const x = c.getContext('2d'), im = x.createImageData(p.w, p.h); p.cells.forEach((k, i) => { const h = p.colors[k].slice(1); im.data.set([parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255], i * 4); }); x.putImageData(im, 0, 0); return c.toDataURL(); });
  expect(made).toBe(shown);
  // closing the camera, or the app going to the background, stops it
  await page.locator('#back').click(); await expect(page.locator('#home')).toHaveClass(/on/);
  await page.locator('#mk').click(); await expect.poll(() => page.evaluate(() => !!window.__tm.cam.stream)).toBe(true);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  expect(await page.evaluate(() => !!window.__tm.cam.stream)).toBe(false);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => page.evaluate(() => !!window.__tm.cam.stream)).toBe(true);
  await page.locator('#cam-x').click();
  await expect(page.locator('#cam')).not.toHaveClass(/on/);
  expect(await page.evaluate(() => [!!window.__tm.cam.stream, location.hash])).toEqual([false, '']);
});

test('Square crops a photo to a square you can drag', async ({ page }) => {
  await fresh(page);
  await page.locator('#photo').setInputFiles({ name: 'wide.png', mimeType: 'image/png', buffer: photoPNG(160, 90) });
  const note = page.locator('#mk-note');
  await expect(note).toContainText('squares');
  await page.locator('.mk-shape [data-sq="1"]').click(); await page.waitForTimeout(300);
  const m = (await note.textContent()).match(/(\d+) × (\d+) squares/);
  expect(+m[1]).toBe(+m[2]);
  const box = await page.locator('.mk-prev').boundingBox();
  expect(Math.abs(box.width - box.height)).toBeLessThan(2);
  // dragging the preview moves the square across the photo, so the picture changes
  const before = await page.evaluate(() => document.querySelector('.mk-prev').toDataURL());
  await page.locator('.mk-prev').dispatchEvent('pointerdown', { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerId: 3 });
  await page.locator('.mk-prev').dispatchEvent('pointermove', { clientX: box.x + box.width * 0.9, clientY: box.y + box.height / 2, pointerId: 3 });
  await page.locator('.mk-prev').dispatchEvent('pointerup', { pointerId: 3 });
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => document.querySelector('.mk-prev').toDataURL())).not.toBe(before);
});

test('a photo picture shows a clear greyscale zoomed out, and white squares with numbers zoomed in', async ({ page }) => {
  await fresh(page);
  await page.locator('#photo').setInputFiles({ name: 'garden.png', mimeType: 'image/png', buffer: photoPNG() });
  await expect(page.locator('#mk-note')).toContainText('squares');
  await page.locator('#mk-go').click(); await expect(page.locator('#play')).toHaveClass(/on/);
  await page.evaluate(() => window.__tm.fitView()); await page.waitForTimeout(500);
  // zoomed out: the unpainted squares span a wide range of greys, so the photo reads at a glance.
  // The old light-grey ramp could never span more than 64 steps, even from black to white.
  const spread = await page.evaluate(() => { const g = window.__tm.G.greys.map((h) => parseInt(h.slice(1, 3), 16)); return Math.max(...g) - Math.min(...g); });
  expect(spread).toBeGreaterThan(64);
  // zoomed in to the numbers: an unpainted square reads near white behind its number
  const px = await page.evaluate(async () => {
    const T = window.__tm, G = T.G, i = [...G.pic.cells].findIndex((k, j) => k !== G.sel && !G.filled[j] && parseInt(G.greys[k].slice(1, 3), 16) < 140);
    T.centreOn(i % G.pic.w, (i / G.pic.w) | 0, 40, false); await new Promise((r) => setTimeout(r, 400));
    const v = T.view, cv = document.getElementById('cv'), dpr = cv.width / cv.getBoundingClientRect().width;
    const x = (v.ox + (i % G.pic.w) * v.s + 3) * dpr, y = (v.oy + ((i / G.pic.w) | 0) * v.s + 3) * dpr;
    return [...cv.getContext('2d').getImageData(Math.round(x), Math.round(y), 1, 1).data];
  });
  expect(Math.min(px[0], px[1], px[2])).toBeGreaterThan(200);
});

test('a 128 x 128 photo picture pans, paints and finds quickly', async ({ page }) => {
  await fresh(page);
  const id = await page.evaluate(() => {
    const T = window.__tm, w = 128, h = 128, d = new Uint8ClampedArray(w * h * 4); let sd = 7; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < w * h; i++) { const n = (r() - 0.5) * 60; d.set([90 + n + (i % w), 120 + n, 60 + ((i / w) | 0), 255], i * 4); }
    const p = T.makeFromPixels(d, w, h, 30, 'Big'); T.saveUserPic(p); return p.id;
  });
  await page.evaluate((x) => window.__tm.go(x), id); await expect(page.locator('#play')).toHaveClass(/on/);
  // frame times while panning, measured as the gap between animation frames that each redraw the picture
  const frames = (scale) => page.evaluate(async (sc) => {
    const T = window.__tm, v = T.view;
    if (sc) T.centreOn(64, 64, sc, false); else T.fitView();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const times = []; let last = performance.now();
    for (let k = 0; k < 30; k++) { v.ox += k % 2 ? 3 : -3; T.clampView(); T.requestDraw(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); const t = performance.now(); times.push(t - last); last = t; }
    times.sort((a, b) => a - b); return { median: Math.round(times[15]), worst: Math.round(times[29]) };
  }, scale);
  const whole = await frames(0), zoomed = await frames(30);
  console.log('128 x 128 frame gaps in ms (CI software WebKit): whole', JSON.stringify(whole), 'zoomed', JSON.stringify(zoomed));
  // zoomed out to where the numbers are smallest (8pt, about 2,000 on screen) and where they fade (5pt),
  // panning and then pinching between the two
  const small = await frames(8), faint = await frames(5);
  const pinch = await page.evaluate(async () => {
    const T = window.__tm; T.centreOn(64, 64, 5, false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const times = []; let last = performance.now();
    for (let k = 0; k < 30; k++) { const f = 5 + 5 * Math.sin((k / 29) * Math.PI); T.centreOn(64, 64, f, false); T.requestDraw(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); const t = performance.now(); times.push(t - last); last = t; }
    times.sort((a, b) => a - b); return { median: Math.round(times[15]), worst: Math.round(times[29]) };
  });
  console.log('128 x 128 frame gaps in ms: 8pt', JSON.stringify(small), '5pt', JSON.stringify(faint), 'pinch 5 to 10pt', JSON.stringify(pinch));
  expect(small.median).toBeLessThan(1000); expect(faint.median).toBeLessThan(1000); expect(pinch.median).toBeLessThan(1000);
  // the same measure on a built-in picture (the lighthouse, 60 x 76), for comparison
  await page.evaluate(() => window.__tm.go('lighthouse-bay')); await page.waitForTimeout(600);
  const lw = await frames(0), lz = await frames(30);
  console.log('lighthouse frame gaps in ms: whole', JSON.stringify(lw), 'zoomed', JSON.stringify(lz));
  await page.evaluate((x) => window.__tm.go(x), id); await page.waitForTimeout(600);
  // Frame times on CI's shared, software-drawn runners swing from 25 to 200 ms between runs for the same picture,
  // so they can't be compared closely without failing at random. The numbers go to the log for a person to read;
  // the test fails only on a breakdown (a median frame over a second), which no runner noise reaches.
  expect(whole.median).toBeLessThan(1000); expect(zoomed.median).toBeLessThan(1000);
  expect(lw.median).toBeLessThan(1000); expect(lz.median).toBeLessThan(1000);
  const t = await page.evaluate(() => { const T = window.__tm, G = T.G, i = [...G.pic.cells].findIndex((k) => k === G.sel), t0 = performance.now(); T.fillCell(i); T.afterFill(); T.findNext(); return performance.now() - t0; });
  console.log('paint a square and Find on 128 x 128, ms:', t.toFixed(1));
  expect(t).toBeLessThan(500);
});

test('a photo becomes a picture, with one slider from Easy to Hard', async ({ page }) => {
  await fresh(page);
  await page.locator('#photo').setInputFiles({ name: 'garden.png', mimeType: 'image/png', buffer: photoPNG() });
  await expect(page.locator('#mk-lvl')).toBeVisible();
  await expect(page.locator('#sheet')).toContainText('Your photo stays on this device');
  const note = page.locator('#mk-note'), size = async () => { const m = (await note.textContent()).match(/(\d+) × (\d+) squares.*?(\d+) colours/); return { sq: +m[1] * +m[2], k: +m[3] }; };
  await expect(note).toContainText('squares');
  await page.locator('#mk-lvl').fill('0'); await page.waitForTimeout(300); const easy = await size();
  await page.locator('#mk-lvl').fill('100'); await page.waitForTimeout(300); const hard = await size();
  expect(hard.sq).toBeGreaterThan(easy.sq * 4); expect(hard.k).toBeGreaterThan(easy.k);
  // the fine-tune sliders follow the main one
  expect(await page.locator('#mk-long').inputValue()).toBe('128');
  await page.locator('#mk-lvl').fill('30'); await page.waitForTimeout(300);
  // no time estimate: Fill and hold to drag make any guess wrong
  await expect(note).not.toContainText('or so');
  await expect(note).not.toContainText('minute');
  await page.locator('#mk-go').click();
  await expect(page.locator('#play')).toHaveClass(/on/);
  expect(await page.evaluate(() => window.__tm.G.pic.user)).toBeTruthy();
  // a wide picture sits above Fill and Find, not under them
  await page.waitForTimeout(400);
  const pic = await page.evaluate(() => { const T = window.__tm, v = T.view, r = document.getElementById('cv').getBoundingClientRect(); return { bottom: r.top + v.oy + T.G.pic.h * v.s }; });
  expect(pic.bottom).toBeLessThanOrEqual((await page.locator('#bucket').boundingBox()).y);
});

test('the week cards: one countdown; the photo button sits in the header, clear of the pictures', async ({ page }) => {
  await fresh(page);
  await expect(page.locator('#ev-week [data-cd]')).toHaveCount(1);
  await expect(page.locator('#ev-hunt [data-cd]')).toHaveCount(0);
  await expect(page.locator('#ev-hunt')).toContainText('Any picture');
  // today is marked, so you can see where you are in the week
  await expect(page.locator('#ev-week .week i.today')).toHaveCount(1);
  // the photo button is in the top bar and opens the photo picker
  const mk = page.locator('#mk'), top = await page.locator('#home .top').boundingBox(), b = await mk.boundingBox();
  expect(b.y + b.height).toBeLessThanOrEqual(top.y + top.height);
  // it opens the camera screen; with the camera off, its Choose a photo button opens the photo picker
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })); });
  await mk.click(); await expect(page.locator('#cam')).toHaveClass(/on/);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#cam-pick').click()]);
  expect(chooser).toBeTruthy();
});

test('the picture in Keep going and Today\'s picture stays inside its tile, even a tall one', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  const p = await cellXY(page, await target(page)); await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(300);
  await page.locator('#back').click(); await expect(page.locator('#home')).toHaveClass(/on/);
  await expect(page.locator('.continue[data-id="lighthouse-bay"]')).toBeVisible();
  const out = await page.evaluate(() => [...document.querySelectorAll('.continue .th')].map((t) => {
    const a = t.getBoundingClientRect(), c = t.querySelector('canvas').getBoundingClientRect();
    return c.top >= a.top - 0.5 && c.bottom <= a.bottom + 0.5 && c.left >= a.left - 0.5 && c.right <= a.right + 0.5;
  }));
  expect(out.length).toBeGreaterThanOrEqual(2);
  expect(out.every(Boolean)).toBe(true);
});

test('Today\'s picture shows the picture in full colour before you start it', async ({ page }) => {
  await fresh(page);
  const pale = await page.evaluate(() => {
    const c = document.querySelector('.continue.daily .th canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0, w = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 10) continue; n++; if (d[i] > 225 && d[i + 1] > 225 && d[i + 2] > 225) w++; }
    return w / n;
  });
  expect(pale).toBeLessThan(0.35);
});

test('the whole view keeps a tall picture clear of Fill, Find and + on a phone', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  await page.evaluate(() => window.__tm.fitView());
  await page.waitForTimeout(600);
  const under = await page.evaluate(() => {
    const T = window.__tm, G = T.G, v = T.view, cv = document.getElementById('cv').getBoundingClientRect();
    const btns = ['bucket', 'find', 'more'].map((id) => document.getElementById(id)).filter((b) => b && b.offsetParent).map((b) => b.getBoundingClientRect());
    let n = 0;
    for (let i = 0; i < G.pic.cells.length; i++) {
      if (G.pic.cells[i] < 0) continue;
      const x = cv.left + v.ox + ((i % G.pic.w) + 0.5) * v.s, y = cv.top + v.oy + (((i / G.pic.w) | 0) + 0.5) * v.s;
      if (btns.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) n++;
    }
    return n;
  });
  expect(under).toBe(0);
});

test('Fill paints a whole patch with one tap; off, a tap paints one square', async ({ page }) => {
  await fresh(page); await openPic(page, 'lift-off');
  let b = await state(page), p = await cellXY(page, await target(page));
  await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(300);
  expect((await state(page)).filled - b.filled).toBeGreaterThan(1);
  await page.locator('#bucket').click();
  await expect(page.locator('#bucket')).toHaveAttribute('aria-pressed', 'false');
  b = await state(page); p = await cellXY(page, await target(page));
  await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(300);
  expect((await state(page)).filled - b.filled).toBe(1);
});

test('a long press then a drag paints square by square', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  // zoom in on a square of the chosen colour
  await page.evaluate(() => { const T = window.__tm, G = T.G, i = [...G.pic.cells].findIndex((k) => k === G.sel); T.centreOn(i % G.pic.w, (i / G.pic.w) | 0, 30, false); });
  const i = await target(page), p = await cellXY(page, i), b = await state(page);
  expect(i).toBeGreaterThanOrEqual(0);
  // Playwright's WebKit can tap but not drag a finger, so the drag is sent as touch pointer events
  const touch = (type, x, y) => page.evaluate(({ type, x, y }) => document.getElementById('cv').dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true })), { type, x, y });
  await touch('pointerdown', p.x, p.y); await page.waitForTimeout(500);
  // the hold timer can run late on CI's software WebKit while the ring animates; it must start within a second
  const held = await page.waitForFunction(() => !!window.__tm.G.brush, null, { timeout: 1000 }).then(() => true, () => false);
  for (let k = 1; k <= 6; k++) { await touch('pointermove', p.x + k * 5, p.y); await page.waitForTimeout(20); }
  await touch('pointerup', p.x + 30, p.y); await page.waitForTimeout(300);
  const a = await state(page);
  expect(held, 'the long press started painting').toBe(true);
  expect(a.filled).toBeGreaterThan(b.filled);
  expect(a.s).toBeCloseTo(b.s, 3);
});

test('the colouring top bar never overlaps: no Saved label, and the moth keeps clear of the buttons', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  expect(await page.locator('#saved').count()).toBe(0);
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 664 }); await page.waitForTimeout(300);
    for (const [pct, dust] of [['0%', '0'], ['100%', '9,999']]) {
      await page.evaluate(({ pct, dust }) => { document.getElementById('ppct').textContent = pct; document.querySelector('#jar2 span').textContent = dust; window.__tm.requestDraw(); }, { pct, dust });
      await page.waitForTimeout(150);
      const boxes = await page.evaluate(() => ['back', 'comp', 'jar2', 'gear2'].map((id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(), on = id !== 'comp' || (e.classList.contains('on') && getComputedStyle(e).display !== 'none'); return { id, on, l: r.left, r: r.right, t: r.top, b: r.bottom }; }).filter((x) => x.on));
      for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
        const A = boxes[a], B = boxes[b], hit = A.l < B.r - 0.5 && B.l < A.r - 0.5 && A.t < B.b - 0.5 && B.t < A.b - 0.5;
        expect(hit, `${A.id} and ${B.id} overlap at ${width}px with ${pct} and ${dust} Moondust`).toBe(false);
      }
    }
  }
});

test('Fill: 10 free to start, then 1 Moondust a patch, and with no Moondust a tap paints one square', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  await expect(page.locator('#filln')).toHaveText('10');
  await page.evaluate(() => { const T = window.__tm, G = T.G, i = [...G.pic.cells].findIndex((k) => k === G.sel); T.centreOn(i % G.pic.w, (i / G.pic.w) | 0, 24, false); });
  let p = await cellXY(page, await target(page)); await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(300);
  await expect(page.locator('#filln')).toHaveText('9');
  const pair = () => page.evaluate(() => { const T = window.__tm, G = T.G, W = G.pic.w; const i = [...G.pic.cells].findIndex((k, j) => k >= 0 && !G.filled[j] && (j % W) + 1 < W && G.pic.cells[j + 1] === k && !G.filled[j + 1]); G.sel = G.pic.cells[i]; T.updateSwatches(false); T.centreOn(i % W, (i / W) | 0, 24, false); return i; });
  // no free Fills, 3 Moondust: a Fill tap paints the patch for 1
  await page.evaluate(() => { const w = window.__tm.eco.wallet(localStorage.getItem('tm:cur')); w.fills = 0; w.dust = 3; });
  let i = await pair(), b = await state(page); p = await cellXY(page, i); await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(300);
  expect((await state(page)).filled - b.filled).toBeGreaterThan(1);
  expect(await page.evaluate(() => window.__tm.eco.wallet(localStorage.getItem('tm:cur')).dust)).toBe(2);
  await expect(page.locator('#filln')).toHaveClass(/cost/);
  // no Moondust either: the tap paints one square and Fill turns off; tapping Fill keeps it off
  await page.evaluate(() => { window.__tm.eco.wallet(localStorage.getItem('tm:cur')).dust = 0; });
  i = await pair(); b = await state(page); p = await cellXY(page, i); await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(300);
  expect((await state(page)).filled - b.filled).toBe(1);
  await expect(page.locator('#bucket')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#bucket').click();
  await expect(page.locator('#bucket')).toHaveAttribute('aria-pressed', 'false');
});

test('the press and hold ring is centred on the finger and bigger than a thumb, even at the screen edges', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  await page.evaluate(() => { const T = window.__tm, G = T.G, i = [...G.pic.cells].findIndex((k) => k === G.sel); T.centreOn(i % G.pic.w, (i / G.pic.w) | 0, 30, false); });
  const touch = (type, x, y) => page.evaluate(({ type, x, y }) => document.getElementById('cv').dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 9, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true })), { type, x, y });
  const cv = await page.locator('#cv').boundingBox();
  for (const [fx, fy] of [[cv.x + cv.width / 2, cv.y + cv.height * 0.6], [cv.x + 12, cv.y + 20]]) {
    // a hold on a square that isn't the chosen colour (on the chosen colour a drag paints with no hold)
    await page.evaluate(({ x, y }) => { const T = window.__tm, G = T.G, v = T.view, r = document.getElementById('cv').getBoundingClientRect(), cx = Math.floor((x - r.left - v.ox) / v.s), cy = Math.floor((y - r.top - v.oy) / v.s), k = cx >= 0 && cy >= 0 && cx < G.pic.w && cy < G.pic.h ? G.pic.cells[cy * G.pic.w + cx] : -1; if (k === G.sel) { G.sel = (k + 1) % G.pic.colors.length; T.updateSwatches(true); } G.cueAt = null; }, { x: fx, y: fy });
    await touch('pointerdown', fx, fy); await page.waitForTimeout(300);
    const cue = await page.evaluate(() => window.__tm.G.cueAt);
    await touch('pointerup', fx, fy); await page.waitForTimeout(200);
    expect(cue, 'the ring shows during the hold').toBeTruthy();
    // a thumb covers about 30 to 35px round the touch point; the ring sits further out, all the way round
    expect(Math.abs(cue.x - (fx - cv.x))).toBeLessThan(1); expect(Math.abs(cue.y - (fy - cv.y))).toBeLessThan(1);
    expect(cue.r).toBeGreaterThanOrEqual(48);
  }
});

test('how the hold ring looks under a thumb', async ({ page }) => {
  // its own test, with nothing painted first, so no sparkle or fading ring from an earlier stroke can show.
  // The page's clock is stopped and the ring is set full, so every run draws exactly the same frame.
  await fresh(page); await openPic(page, 'lighthouse-bay');
  await page.evaluate(() => { const T = window.__tm, G = T.G, i = [...G.pic.cells].findIndex((k) => k === G.sel); T.centreOn(i % G.pic.w, (i / G.pic.w) | 0, 30, false); });
  const cv = await page.locator('#cv').boundingBox();
  await page.evaluate(({ x, y }) => {
    const T = window.__tm, G = T.G, t0 = performance.now();
    performance.now = () => t0;
    G.cam = null; G.anims = []; G.sparks = []; G.brush = null;
    G.hold = { x, y, t: t0 - 10000, show: true }; T.requestDraw();
    const r = document.getElementById('cv').getBoundingClientRect(), b = document.createElement('div');
    b.style.cssText = `position:fixed;left:${x + r.left - 33}px;top:${y + r.top - 33}px;width:66px;height:66px;border-radius:50%;background:rgba(214,170,140,.92);pointer-events:none;z-index:99`;
    document.body.appendChild(b);
  }, { x: cv.width / 2, y: cv.height * 0.45 });
  // two frames, so the frozen frame is the one on screen; no fixed wait
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await page.evaluate(() => { const a = window.__tm.G.cueAt; return a && a.k; })).toBe(1);
  await expect(page).toHaveScreenshot('hold-ring.png', { clip: { x: cv.x + cv.width / 2 - 75, y: cv.y + cv.height * 0.45 - 75, width: 150, height: 150 } });
});

test('@ipad a drag from your colour paints straight away, a drag from another colour moves the picture, and zoomed out a hold starts painting', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  await page.locator('#bucket').click();
  await expect(page.locator('#bucket')).toHaveAttribute('aria-pressed', 'false');
  const touch = (type, x, y, id = 8) => page.evaluate(({ type, x, y, id }) => document.getElementById('cv').dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: id, pointerType: 'touch', isPrimary: id === 8, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true })), { type, x, y, id });
  const centre = (s) => page.evaluate((s) => { const T = window.__tm, G = T.G, W = G.pic.w, i = [...G.pic.cells].findIndex((k, j) => k === G.sel && !G.filled[j] && j % W < W - 3 && [1, 2, 3].every((d) => G.pic.cells[j + d] === G.sel && !G.filled[j + d])); T.centreOn(i % W, (i / W) | 0, s, false); return i; }, s);
  const ox = () => page.evaluate(() => window.__tm.view.ox);
  // a quick one-finger drag, run inside the page. A real finger's first moves come within a few milliseconds,
  // so they go in with the press: on CI a frame can take most of a second, and a finger that seems to have been
  // still that long rightly paints instead of moving the picture
  const swipe = (x, y, dx, n) => page.evaluate(({ x, y, dx, n }) => new Promise((r) => {
    const cv = document.getElementById('cv'), ev = (type, x) => cv.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 8, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }));
    ev('pointerdown', x); ev('pointermove', x + dx); ev('pointermove', x + 2 * dx); let k = 2;
    const step = () => { k++; ev(k <= n ? 'pointermove' : 'pointerup', x + Math.min(k, n) * dx); if (k <= n) setTimeout(step, 16); else setTimeout(r, 200); };
    setTimeout(step, 16);
  }), { x, y, dx, n });
  // zoomed in: a drag from a square of the chosen colour paints at once, with no hold, and the picture stays put
  let i = await centre(30), p = await cellXY(page, i), b = await state(page), o = await ox();
  await touch('pointerdown', p.x, p.y);
  for (let k = 1; k <= 8; k++) { await touch('pointermove', p.x + k * (p.s * 3) / 8, p.y); await page.waitForTimeout(25); }
  await touch('pointerup', p.x + p.s * 3, p.y); await page.waitForTimeout(250);
  expect((await state(page)).filled).toBeGreaterThanOrEqual(b.filled + 3);
  expect(await ox()).toBe(o);
  // a drag from another colour moves the picture and paints nothing
  // (a square away from the picture's edges, so the picture has room to move either way)
  const w = await page.evaluate(() => { const G = window.__tm.G, W = G.pic.w, H = G.pic.h; return [...G.pic.cells].findIndex((k, j) => k >= 0 && k !== G.sel && !G.filled[j] && j % W > W / 4 && j % W < (3 * W) / 4 && j / W > H / 4 && j / W < (3 * H) / 4); });
  expect(w).toBeGreaterThan(-1);
  await page.evaluate((w) => { const T = window.__tm; T.centreOn(w % T.G.pic.w, (w / T.G.pic.w) | 0, 30, false); }, w);
  p = await cellXY(page, w); b = await state(page); o = await ox();
  await swipe(p.x, p.y, 8, 6);
  expect((await state(page)).filled).toBe(b.filled);
  expect(await ox()).not.toBe(o);
  // a pinch whose first finger lands on the chosen colour zooms and leaves no paint
  i = await centre(30); p = await cellXY(page, i); b = await state(page);
  const s0 = await page.evaluate(() => window.__tm.view.s);
  // a real pinch: the second finger lands about 40ms after the first, which has already moved a little
  await page.evaluate(({ x, y }) => new Promise((r) => {
    const cv = document.getElementById('cv'), ev = (type, x, y, id) => cv.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: id, pointerType: 'touch', isPrimary: id === 8, button: 0, buttons: 1, bubbles: true, cancelable: true }));
    ev('pointerdown', x, y, 8); ev('pointermove', x + 10, y, 8); ev('pointermove', x + 18, y, 8);
    setTimeout(() => { ev('pointerdown', x + 120, y + 40, 9); r(); }, 40);
  }), p);
  for (let k = 1; k <= 5; k++) { await touch('pointermove', p.x + 120 + k * 12, p.y + 40 + k * 6, 9); await page.waitForTimeout(20); }
  await touch('pointerup', p.x + 180, p.y + 70, 9); await touch('pointerup', p.x + 18, p.y, 8); await page.waitForTimeout(250);
  expect((await state(page)).filled).toBe(b.filled);
  expect(await page.evaluate(() => window.__tm.view.s)).not.toBe(s0);
  // zoomed right out, below where numbers read (8pt), squares are too small to aim at: a quick drag moves the picture, a hold then drag paints
  i = await centre(6); p = await cellXY(page, i); b = await state(page); o = await ox();
  // (on a big screen the whole picture fits, so it may only have room to move one way)
  let moved = false;
  for (const dx of [8, -8]) {
    p = await cellXY(page, i); await swipe(p.x, p.y, dx, 6);
    if (await ox() !== o) { moved = true; break; }
  }
  expect((await state(page)).filled).toBe(b.filled);
  expect(moved).toBe(true);
  i = await centre(6); p = await cellXY(page, i); b = await state(page);
  await touch('pointerdown', p.x, p.y); await page.waitForTimeout(500);
  for (let k = 1; k <= 6; k++) { await touch('pointermove', p.x + k * 5, p.y); await page.waitForTimeout(20); }
  await touch('pointerup', p.x + 30, p.y); await page.waitForTimeout(300);
  expect((await state(page)).filled).toBeGreaterThan(b.filled);
});

test('the Moondust count rolls to its new number without changing width, and nothing floats over the screen', async ({ page }) => {
  await fresh(page); await page.evaluate(() => { window.__tm.settings.calm = false; }); await openPic(page, 'lift-off');
  await page.evaluate(() => { const T = window.__tm, w = T.eco.wallet(localStorage.getItem('tm:cur')); w.dust = 10; T.earnFx(0); });
  const widths = await page.evaluate(() => new Promise((r) => {
    const T = window.__tm, w = T.eco.wallet(localStorage.getItem('tm:cur')), j = document.getElementById('jar2'), out = [];
    w.dust = 19; T.earnFx(9);
    const t0 = performance.now(); const f = () => { out.push([j.getBoundingClientRect().width, j.querySelector('.dn').dataset.v]); if (performance.now() - t0 < 900) requestAnimationFrame(f); else r(out); }; requestAnimationFrame(f);
  }));
  const seen = [...new Set(widths.map((x) => x[1]))];
  expect(seen.length).toBeGreaterThan(2); // it rolled through numbers on the way
  expect(seen.at(-1)).toBe('19');
  expect(Math.max(...widths.map((x) => x[0])) - Math.min(...widths.map((x) => x[0]))).toBeLessThan(0.5);
  await expect(page.locator('.earn')).toHaveCount(0);
});

test('Find puts the square in the middle of the free area from three zooms, even at the picture edge', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  // leave only the bottom-right square's colour, with one square left in the last row
  const last = await page.evaluate(() => {
    const T = window.__tm, G = T.G, c = G.pic.cells; let k = -1; for (let i = c.length - 1; k < 0; i--) k = c[i];
    G.sel = k; const mine = [...c.keys()].filter((i) => c[i] === k), last = mine[mine.length - 1];
    mine.forEach((i) => { if (i !== last) T.fillCell(i, false); }); T.afterFill(); G.sel = k; return last;
  });
  for (const s of [0, 20, 48]) {
    await page.evaluate((s) => { const T = window.__tm; if (s) T.centreOn(0, 0, s, false); else T.fitView(); }, s);
    await page.locator('#find').click(); await page.waitForTimeout(800);
    // a quick tap is a Find, never a hold that opens Power-ups
    await expect(page.locator('#power')).not.toHaveClass(/on/);
    expect(await page.evaluate(() => window.__tm.G.lastFind)).toBe(last);
    const p = await cellXY(page, last), a = await page.evaluate(() => window.__tm.AREA()), r = await rect(page, '#cv');
    expect(Math.abs(p.x - (r.x + a.x + a.w / 2))).toBeLessThan(p.s);
    expect(Math.abs(p.y - (r.y + a.y + a.h / 2))).toBeLessThan(p.s);
  }
});

test('Wand and Lantern from the +: they cost what they say and their squares earn nothing', async ({ page }) => {
  await fresh(page); await openPic(page, 'lift-off');
  await page.evaluate(() => { const T = window.__tm; T.eco.wallet(localStorage.getItem('tm:cur')).dust = 100; });
  await page.locator('#more').click();
  await expect(page.locator('#power')).toBeVisible();
  await page.locator('[data-pw="lantern"]').click();
  expect((await wallet(page)).dust).toBe(90);
  const left = await page.evaluate(() => window.__tm.G.remain[window.__tm.G.sel]);
  await page.locator('#more').click();
  const price = +(await page.locator('[data-pw="wand"] em').innerText()).replace(/\D/g, '');
  await page.locator('[data-pw="wand"]').click(); await page.waitForTimeout(400);
  expect(left).toBeGreaterThan(0);
  expect((await wallet(page)).dust).toBe(90 - price);
});

test('finishing a picture: no message per colour, the bar fades, X goes to Pictures, the gallery badge sits on top', async ({ page }) => {
  await fresh(page); await openPic(page, 'lift-off');
  // paint all but one square of the last colour by hand, as the player would
  const last = await page.evaluate(() => {
    const T = window.__tm, G = T.G, c = G.pic.cells, n = G.pic.colors.length; let last = -1;
    for (let k = 0; k < n; k++) { G.sel = k; for (let i = 0; i < c.length; i++) if (c[i] === k) { if (k === n - 1 && last < 0) { last = i; continue; } T.fillCell(i, false); } T.afterFill(); }
    G.sel = n - 1; T.updateSwatches(false); return last;
  });
  await expect(page.locator('#pill')).not.toHaveClass(/\bon\b/);
  await expect(page.getByText(/ done$/)).toHaveCount(0);
  const p = await cellXY(page, last);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator('#play')).toHaveClass(/finished/);
  await page.waitForTimeout(350);
  expect(+(await page.locator('#dock').evaluate((d) => getComputedStyle(d).opacity))).toBeLessThan(0.05);
  await expect(page.locator('#done')).toHaveClass(/on/, { timeout: 3000 });
  await expect(page.locator('#d-share')).toHaveText(/Share/);
  await page.locator('#d-x').click();
  await expect(page.locator('#home')).toHaveClass(/on/);
  expect(await page.evaluate(() => location.hash)).toBe('');
  await page.getByRole('tab', { name: /Gallery/ }).click();
  const tile = page.locator('.gt[data-view="lift-off"]');
  await expect(tile).toBeVisible();
  // the moth badge only shows when the hidden moth was found, so check it when it's there
  const badge = tile.locator('.mt');
  if (await badge.count()) {
    const b = await badge.boundingBox();
    const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest('.mt') != null, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    expect(top).toBe(true);
    const th = await tile.locator('.th').boundingBox();
    // it sits on the tile's top-right corner (like the finished tick), clear of the art, and nothing clips it
    const art = await tile.locator('canvas').boundingBox();
    expect(Math.abs(b.x + b.width / 2 - (th.x + th.width)) < 8 && Math.abs(b.y + b.height / 2 - th.y) < 8, 'the badge sits on the tile corner').toBe(true);
    expect(b.x >= art.x + art.width - 0.5 || b.y + b.height <= art.y + 0.5, 'the badge does not cover the art').toBe(true);
    const seen = await page.evaluate(({ x, y, w, h }) => [[x + 5, y + 5], [x + w - 5, y + 5], [x + 5, y + h - 5], [x + w - 5, y + h - 5]].every(([px, py]) => { const e = document.elementFromPoint(px, py); return e && e.closest('.mt') != null; }), { x: b.x, y: b.y, w: b.width, h: b.height });
    expect(seen, 'all four corners of the badge show').toBe(true);
  }
});

test('after Next, closing goes to Pictures, not back to the finished picture', async ({ page }) => {
  await fresh(page); await openPic(page, 'lift-off');
  await page.evaluate(() => window.__tm.go('puff', true));
  await expect.poll(() => page.evaluate(() => window.__tm.G && window.__tm.G.pic.id)).toBe('puff');
  await page.locator('#back').click();
  await expect(page.locator('#home')).toHaveClass(/on/);
  expect(await page.evaluate(() => location.hash)).toBe('');
});

test('progress is still there after a reload', async ({ page }) => {
  await fresh(page); await openPic(page, 'lift-off');
  const p = await cellXY(page, await target(page));
  await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(300);
  const done = (await state(page)).filled;
  expect(done).toBeGreaterThan(0);
  await page.locator('#back').click();
  await page.reload();
  await expect(page.locator('.continue[data-id="lift-off"]')).toBeVisible();
  // its tile shows the name and how far along it is
  const tile = page.locator('.tile[data-id="lift-off"]');
  await expect(tile).toContainText('Lift-off');
  await expect(tile.locator('.bar i')).toBeVisible();
  expect((await tile.boundingBox()).width).toBeGreaterThanOrEqual(120);
  // every tile's picture box is square, whatever the picture's shape
  for (const b of await page.locator('.tile .th').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.width, r.height]))) expect(Math.abs(b[0] - b[1])).toBeLessThan(1);
  await openPic(page, 'lift-off');
  expect((await state(page)).filled).toBe(done);
});

test('a save from the 40-free-Fills days keeps 10 Fills and gets the rest back as Moondust, said once', async ({ page }) => {
  const pid = 'oldp4';
  await open(page, {
    ...calm, 'tm:v': '4', 'tm:players': JSON.stringify([{ id: pid, name: 'Four', av: 'fox' }]), 'tm:cur': pid,
    ['tm:w:' + pid]: JSON.stringify({ v: 4, dust: 7, fills: 120, finds: 3, day: '2026-12-21', dn: 20808, pics: {}, moths: ['classic'], comp: 'classic', cards: [], tiles: {}, week: { n: -1, days: [] }, weekPaid: -1, dailyPaid: '', mothDay: { d: '', n: 0 }, earned: 50 }),
  });
  await expect(page.locator('#home')).toHaveClass(/on/);
  const w = await wallet(page);
  expect(w.v).toBe(5); expect(w.fills).toBe(10); expect(w.dust).toBe(7 + 22);
  await expect(page.locator('#toast')).toContainText('22 Moondust back');
});

test('an old save opens with its Moondust and moths kept, Finds trimmed and a full stack of Fills', async ({ page }) => {
  const pid = 'oldp1';
  await open(page, {
    ...calm, 'tm:players': JSON.stringify([{ id: pid, name: 'Old', av: 'fox' }]), 'tm:cur': pid,
    ['tm:w:' + pid]: JSON.stringify({ v: 1, dust: 40, finds: 5, charge: 3, charged: 12, day: '', pics: {}, moths: ['classic', 'atlas'], comp: 'atlas', cards: ['lift-off'], tiles: {}, week: { n: -1, days: [] }, weekPaid: -1, dailyPaid: '', mothDay: { d: '', n: 0 }, earned: 300 }),
  });
  await expect(page.locator('#home')).toHaveClass(/on/);
  const w = await wallet(page);
  expect(w.v).toBe(5); expect(w.fills).toBe(10); expect(w.dust).toBe(40); expect(w.moths).toEqual(['classic', 'atlas']); expect(w.cards).toEqual(['lift-off']);
  expect(w.finds).toBeLessThanOrEqual(9);
  expect(w.charge).toBeUndefined();
});

test('zoomed in, the picture fades out under the top buttons and the colour bar', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  const fades = () => page.locator('#play').evaluate((el) => [getComputedStyle(el, '::before').opacity, getComputedStyle(el, '::after').opacity]);
  expect(await fades()).toEqual(['0', '0']);
  await page.evaluate(() => window.__tm.centreOn(30, 40, 30, false));
  await expect.poll(fades).toEqual(['1', '1']);
});

test('@ipad tapping either moth makes it fly and land back, and the companion has a 44pt tap area that takes no tap meant for a button or the picture', async ({ page }) => {
  await fresh(page); await page.evaluate(() => { window.__tm.settings.calm = false; });
  const logo = page.locator('#logo');
  await logo.click(); await expect(logo).toHaveClass(/mt-/);
  await expect(logo).not.toHaveClass(/mt/, { timeout: 3000 });
  await openPic(page, 'lighthouse-bay');
  await expect(page.locator('#comp')).toHaveClass(/on/);
  const m = await rect(page, '#comp'), a = await page.evaluate(() => window.__tm.AREA()), cv = await rect(page, '#cv');
  const hit = (x, y) => page.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return e ? (e.closest('#comp') ? 'comp' : (e.closest('[id]') || {}).id) : null; }, { x, y });
  const cx = m.x + m.width / 2, cy = m.y + m.height / 2;
  // about 44pt across and tall, all round its middle
  for (const [dx, dy] of [[-21, 0], [21, 0], [0, -21], [0, 21], [0, 0]]) expect(await hit(cx + dx, cy + dy), `${dx},${dy}`).toBe('comp');
  // and no further: Back, the Moondust count and the picture still get their own taps
  for (const b of ['#back', '#jar2']) { const r = await rect(page, b); expect(await hit(r.x + r.width / 2, r.y + r.height / 2), b).not.toBe('comp'); }
  expect(cy + 22).toBeLessThanOrEqual(cv.y + a.y);
  await page.locator('#comp').click({ position: { x: m.width / 2, y: m.height / 2 } });
  await expect(page.locator('#comp img')).toHaveClass(/mt-/);
  await expect(page.locator('#comp img')).not.toHaveClass(/mt/, { timeout: 3000 });
  // a tap while it flies to a Find does nothing, and it still lands back in its place
  await page.locator('#find').click();
  await page.evaluate(() => document.getElementById('comp').click());
  await expect(page.locator('#comp img')).not.toHaveClass(/mt/);
  await expect(page.locator('#comp')).not.toHaveClass(/fly/, { timeout: 4000 });
});

test('the moth stays off the picture and the buttons', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  for (const zoom of [false, true]) {
    if (zoom) await page.evaluate(() => { const T = window.__tm; T.centreOn(30, 40, 30, false); });
    await page.waitForTimeout(300);
    const m = await rect(page, '#comp'), a = await page.evaluate(() => window.__tm.AREA()), cv = await rect(page, '#cv');
    expect(m.y + m.height).toBeLessThanOrEqual(cv.y + a.y);
    for (const b of ['#back', '#jar2', '#gear2', '#bucket', '#find', '#more', '#fit', '#cbar']) expect(overlaps(m, await rect(page, b)), b).toBeFalsy();
    if (!zoom) {
      const pic = await page.evaluate(() => { const T = window.__tm, v = T.view, G = T.G; return { x: v.ox, y: v.oy, width: G.pic.w * v.s, height: G.pic.h * v.s }; });
      expect(overlaps({ ...m, x: m.x - cv.x, y: m.y - cv.y }, pic)).toBeFalsy();
    }
  }
});

// numbers on squares down to 8pt, with the same white wash and grid, then fading out over the grey picture
test('zoomed out, numbers read from 8pt squares and fade out below that', async ({ page }) => {
  await fresh(page);
  const id = await page.evaluate(() => {
    const T = window.__tm, w = 96, h = 96, d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const inC = Math.hypot(x - 48, y - 52) < 26, sky = y < 40; d.set(inC ? [235, 190 - y, 60, 255] : sky ? [90 + x, 150 + (y >> 1), 230, 255] : [40 + (x >> 1), 120 - (y >> 2), 50 + ((x * y) % 40), 255], (y * w + x) * 4); }
    const p = T.makeFromPixels(d, w, h, 20, 'Garden'); T.saveUserPic(p); return p.id;
  });
  await openPic(page, id);
  const at = (sc) => page.evaluate(async (s) => { const T = window.__tm, G = T.G; T.centreOn(G.pic.w / 2, G.pic.h / 2, s, false); T.requestDraw(); await new Promise((r) => setTimeout(r, 400)); }, sc);
  for (const sc of [9, 6]) { await at(sc); await expect(page).toHaveScreenshot(`numbers-photo-${sc}.png`); }
  // up close at the phone's own pixels, to check that the smallest digits are sharp
  const cv = await rect(page, '#cv'), close = { x: cv.x + cv.width / 2 - 60, y: cv.y + cv.height / 2 - 60, width: 120, height: 120 };
  await at(8); await expect(page).toHaveScreenshot('numbers-photo-8-close.png', { clip: close, scale: 'device' });
  await openPic(page, 'lighthouse-bay'); await at(9);
  await expect(page).toHaveScreenshot('numbers-lighthouse-9.png');
  await at(8); await expect(page).toHaveScreenshot('numbers-lighthouse-8-close.png', { clip: close, scale: 'device' });
  await page.emulateMedia({ colorScheme: 'dark' }); await at(9);
  await expect(page).toHaveScreenshot('numbers-dark-9.png');
});

test('two-digit numbers fit their squares at the smallest size they show', async ({ page }) => {
  await fresh(page); await openPic(page, 'lighthouse-bay');
  const worst = await page.evaluate(() => {
    const T = window.__tm, s = T.numScale(), c = document.createElement('canvas').getContext('2d'); let worst = 0;
    for (let n = 1; n <= T.G.pic.colors.length; n++) {
      const px = T.numPx(n, s); c.font = `800 ${px}px ${getComputedStyle(document.body).fontFamily}`;
      worst = Math.max(worst, c.measureText(String(n)).width / s);
    }
    return worst;
  });
  expect(worst).toBeLessThanOrEqual(0.75);
});

test('@ipad the colouring screen fits the iPad and Find works', async ({ page }) => {
  await fresh(page); await openPic(page, 'coral-reef');
  await page.locator('#find').click(); await page.waitForTimeout(700);
  expect((await state(page)).s).toBeGreaterThanOrEqual(28);
});

// ---------- accessibility: no serious or critical WCAG 2 A/AA problems on the main screens
const AxeBuilder = require('@axe-core/playwright').default;
async function a11y(page, where) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${where}: ${v.id} (${v.nodes.length}) ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}
test('the main screens pass an accessibility check', async ({ page }) => {
  await fresh(page); await a11y(page, 'pictures');
  await page.locator('#who').click(); await expect(page.locator('#sheet')).toBeVisible(); await a11y(page, 'settings');
  await page.keyboard.press('Escape');
  await openPic(page, 'lift-off'); await a11y(page, 'colouring');
  await page.evaluate(() => { const T = window.__tm, G = T.G; for (let k = 0; k < G.pic.colors.length; k++) { G.sel = k; for (let i = 0; i < G.pic.cells.length; i++) if (G.pic.cells[i] === k) T.fillCell(i, false); } T.afterFill(); });
  await expect(page.locator('#done')).toHaveClass(/on/, { timeout: 3000 }); await a11y(page, 'finished');
  await page.locator('#d-x').click(); await page.getByRole('tab', { name: /Gallery/ }).click(); await a11y(page, 'gallery');
});

// ---------- screenshots that fail on unexpected change
test.describe('screens look as expected', () => {
  // no service worker here, so an update banner can't land in a screenshot
  test.use({ serviceWorkers: 'block' });
  test('pictures', async ({ page }) => {
    await fresh(page);
    await expect(page).toHaveScreenshot('pictures.png');
  });
  test('colouring, whole picture and zoomed in', async ({ page }) => {
    await fresh(page); await openPic(page, 'lighthouse-bay');
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot('colouring-whole.png');
    await page.evaluate(() => { const T = window.__tm; T.G.sel = 9; T.updateSwatches(true); T.centreOn(30, 40, 26, false); });
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot('colouring-zoomed.png');
  });
  test('a photo picture of a dark dog on grass, whole and zoomed into its fur', async ({ page }) => {
    await fresh(page);
    // made-up dark fur with fine noise on noisy grass: the fur is one number, not a speckle of blacks
    const fur = await page.evaluate(() => {
      const T = window.__tm, W = 128, d = new Uint8ClampedArray(W * W * 4); let s = 11; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const inFur = (x, y) => ((x - W * 0.5) / (W * 0.3)) ** 2 + ((y - W * 0.6) / (W * 0.25)) ** 2 < 1;
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const n = (r() - 0.5) * 60, f = (r() - 0.5) * 10;
        const c = inFur(x, y) ? [34 + f, 30 + f, 28 + f] : [80 + n * 0.8, 130 + n, 55 + n * 0.5];
        d.set([...c.map((v) => Math.max(0, Math.min(255, Math.round(v)))), 255], (y * W + x) * 4); }
      const p = T.makeFromPixels(d, W, W, 30, 'Photo 1'); T.saveUserPic(p); T.go(p.id);
      const k = new Set(); for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (inFur(x, y)) k.add(p.cells[y * W + x]);
      return k.size;
    });
    expect(fur).toBe(1);
    await expect(page.locator('#play')).toHaveClass(/on/);
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot('photo-dog-whole.png');
    await page.evaluate(() => { const T = window.__tm; T.G.sel = T.G.pic.cells[77 * 128 + 64]; T.updateSwatches(true); T.centreOn(64, 77, 30, false); });
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot('photo-dog-zoomed.png');
  });
  test('a wide photo picture, whole', async ({ page }) => {
    await fresh(page);
    await page.evaluate(() => { const T = window.__tm, d = new Uint8ClampedArray(128 * 72 * 4).map((v, i) => (i % 4 === 3 ? 255 : (i * 37) % 255)); const p = T.makeFromPixels(d, 128, 72, 12, 'Photo 1'); T.saveUserPic(p); T.go(p.id); });
    await expect(page.locator('#play')).toHaveClass(/on/); await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot('photo-wide.png');
  });
  test('finished screen and gallery', async ({ page }) => {
    await fresh(page); await openPic(page, 'lift-off');
    await page.evaluate(() => { const T = window.__tm, G = T.G; for (let k = 0; k < G.pic.colors.length; k++) { G.sel = k; for (let i = 0; i < G.pic.cells.length; i++) if (G.pic.cells[i] === k) T.fillCell(i, false); } T.afterFill(); });
    await expect(page.locator('#done')).toHaveClass(/on/, { timeout: 3000 });
    // the same facts, in the same order, as the viewer: colours, then squares
    await expect(page.locator('#done .dfacts')).toHaveText('6 colours · 480 squares');
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot('finished.png');
    await page.locator('#d-x').click();
    await page.getByRole('tab', { name: /Gallery/ }).click();
    await page.waitForTimeout(300);
    // gallery tiles are two across, with the picture's name under each
    const gt = page.locator('.gt[data-view="lift-off"]');
    await expect(gt.locator('b')).toHaveText('Lift-off');
    expect((await gt.boundingBox()).width).toBeGreaterThan(160);
    // the moth tag sits on the tile's corner and never covers the art
    const tag = await gt.locator('.mt').boundingBox(), art = await gt.locator('canvas').boundingBox();
    expect(tag.x >= art.x + art.width - 0.5 || tag.y + tag.height <= art.y + 0.5).toBe(true);
    await expect(page).toHaveScreenshot('gallery.png');
    await page.locator('.gt[data-view="lift-off"]').click();
    await page.waitForTimeout(300);
    // the artwork stays inside its frame and never covers the picture's name
    const h = await page.locator('#view h2').boundingBox();
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest('h2') != null, { x: h.x + 8, y: h.y + h.height / 2 })).toBe(true);
    // every button fits on screen at iPhone height, with Colour it again last
    const vh = page.viewportSize().height;
    for (const sel of ['#v-share', '#v-replay', '#v-again']) { const b = await page.locator(sel).boundingBox(); expect(b.y + b.height).toBeLessThanOrEqual(vh); }
    await expect(page.locator('#view .vinfo p')).toContainText('6 colours · 480 squares');
    await expect(page).toHaveScreenshot('viewer.png');
  });
  test('sheets and the power-ups card', async ({ page }) => {
    await fresh(page);
    await page.locator('#who').click(); await expect(page.locator('#sheet')).toBeVisible(); await page.waitForTimeout(400);
    // "Add a player" sits beside its plus, lined up with the avatars above, like an iOS list row
    const add = page.locator('#s-add'), avatar = await page.locator('.set .av').first().boundingBox();
    const icon = await add.locator('svg').boundingBox();
    expect(Math.abs((icon.x + icon.width / 2) - (avatar.x + avatar.width / 2))).toBeLessThan(3);
    expect(await add.evaluate((b) => { const r = document.createRange(); r.selectNodeContents(b); const t = [...r.getClientRects()].pop(); return t.left - b.querySelector('svg').getBoundingClientRect().right; })).toBeLessThan(24);
    await expect(page).toHaveScreenshot('settings.png');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    await page.locator('#jar').click(); await expect(page.locator('#sheet')).toBeVisible(); await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot('moondust.png');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    await openPic(page, 'lift-off');
    await page.locator('#more').click(); await expect(page.locator('#power')).toBeVisible(); await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('power-ups.png');
  });
  test('making a picture from a photo, Easy and Hard', async ({ page }) => {
    await fresh(page);
    await page.locator('#photo').setInputFiles({ name: 'garden.png', mimeType: 'image/png', buffer: photoPNG() });
    await expect(page.locator('#mk-lvl')).toBeVisible(); await page.waitForTimeout(400);
    await page.locator('#mk-lvl').fill('0'); await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('photo-easy.png');
    await page.locator('#mk-lvl').fill('100'); await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('photo-hard.png');
    await page.locator('#mk-lvl').fill('30'); await page.waitForTimeout(300);
    await page.locator('#mk-go').click(); await expect(page.locator('#play')).toHaveClass(/on/); await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot('photo-picture.png');
  });
  test('the camera screen, with the camera off and then a library photo', async ({ page }) => {
    await fresh(page); await noCamera(page);
    await page.locator('#mk').click(); await expect(page.locator('#cam-msg')).toContainText('camera is off'); await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('camera-off.png');
    await page.locator('#photo').setInputFiles({ name: 'garden.png', mimeType: 'image/png', buffer: photoPNG() });
    await expect(page.locator('#cam')).toHaveAttribute('data-state', 'still'); await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('camera-photo.png');
  });
  test('the pictures with photo pictures, and the camera screen on a small phone', async ({ page }) => {
    await fresh(page);
    await page.evaluate(() => { const T = window.__tm, d = new Uint8ClampedArray(48 * 48 * 4).map((v, i) => (i % 4 === 3 ? 255 : (i * 37) % 255)); T.saveUserPic(T.makeFromPixels(d, 48, 48, 8, 'Photo 1')); T.go(''); });
    await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('pictures-with-photos.png');
    // iPhone SE (first generation) size, the smallest phone we design for
    await page.setViewportSize({ width: 320, height: 568 }); await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('small-pictures.png');
    await noCamera(page);
    await page.locator('#mk').click(); await expect(page.locator('#cam-msg')).toContainText('camera is off'); await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('small-camera-off.png');
    await page.locator('#photo').setInputFiles({ name: 'garden.png', mimeType: 'image/png', buffer: photoPNG(900, 1600) });
    await expect(page.locator('#cam')).toHaveAttribute('data-state', 'still'); await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('small-camera-photo.png');
  });
  test('@ipad-only pictures and colouring on the iPad', async ({ page }) => {
    await fresh(page);
    await expect(page).toHaveScreenshot('ipad-pictures.png');
    // the week card's days are a size up on the iPad (the iPad sizes must come after the phone ones)
    expect((await page.locator('#ev-week .week i').first().boundingBox()).width).toBe(36);
    await openPic(page, 'lighthouse-bay'); await page.waitForTimeout(400);
    // Fill and Find are a size up on the iPad (the iPad sizes must come after the phone ones)
    expect((await page.locator('#find').boundingBox()).width).toBe(60);
    expect((await page.locator('#bucket').boundingBox()).width).toBe(60);
    await expect(page).toHaveScreenshot('ipad-colouring.png');
    // more colours than fit: the bar keeps its soft edges and scrolls, and the last chip comes fully into view
    const sw = page.locator('#sw');
    expect(await sw.evaluate((s) => s.scrollWidth > s.clientWidth && !s.classList.contains('fits'))).toBe(true);
    await sw.evaluate((s) => { s.scrollLeft = s.scrollWidth; }); await page.waitForTimeout(100);
    const last = await page.locator('#sw .s:not(.gone)').last().boundingBox(), bar = await sw.boundingBox();
    expect(last.x + last.width).toBeLessThanOrEqual(bar.x + bar.width + 0.5);
  });
  test('@ipad-only a picture whose colours all fit shows every chip with no faded edges', async ({ page }) => {
    await fresh(page); await openPic(page, 'lift-off'); await page.waitForTimeout(400);
    const sw = page.locator('#sw');
    await expect(sw).toHaveClass(/fits/);
    const bar = await sw.boundingBox(), chips = await page.locator('#sw .s').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [r.left, r.right]; }));
    expect(Math.min(...chips.map((c) => c[0]))).toBeGreaterThanOrEqual(bar.x);
    expect(Math.max(...chips.map((c) => c[1]))).toBeLessThanOrEqual(bar.x + bar.width);
  });
});

// ---------- service worker: Chromium only
test('@sw the app opens offline once it has loaded', async ({ page, context }) => {
  await fresh(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.tile').first()).toBeVisible();
  await context.setOffline(false);
});

test('@sw a new deploy shows the update banner, and Update loads it', async ({ page, request }) => {
  await fresh(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await request.post('/__bump');
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await expect(page.locator('#upd')).toHaveClass(/on/, { timeout: 10000 });
  await Promise.all([page.waitForEvent('load'), page.locator('#upd-go').click()]);
  await expect(page.locator('.tile').first()).toBeVisible();
  await expect(page.locator('#upd')).not.toHaveClass(/on/);
});
