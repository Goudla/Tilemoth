# Red team: direction v1 (17 Dec 2026)

Overall: the grid choice, number-gated painting and no-locks stance are right. The biggest risks are the art pipeline, the name, a weak highlight, dark-mode canvas legibility, and a few iOS traps that will make it feel like a dev demo.

## 1. Kid usability

- **Major. Hold-to-flood fires by accident.** Kids rest a finger before dragging, and drift under 6px in 450ms is normal, so a slow start floods a 300-cell sky. It's also invisible, so nobody discovers it on purpose. Fix: raise slop to 10px, and draw a ring filling under the finger from 150ms to 450ms so the hold is visible and cancellable. Cap the flood at 60 cells per hold, so Big ones still take work.
- **Major. Taps feel laggy and the pending state is overbuilt.** Wrong fills are impossible, so fill a matching cell on pointerdown straight away. A second finger then just starts a pinch, and the filled cell stays correct. Only a non-matching start needs the pan-or-tap wait.
- **Major. Forgiving tap snap is missing.** It's in the research must-haves but not in v1. At fit on a phone, a 36-wide picture has about 10px cells against a 40px fingertip. Fix: a tap snaps to the nearest unfilled matching cell within 22 CSS px.
- **Major. Big ones open at fit with no numbers.** Under 14px cells, numbers are hidden, so every Big picture starts with "where do I go". Fix: open at fit only if cells are at least 14px. Otherwise open at 20px per cell, centred on the largest patch of the selected colour.
- **Major. Two kids, one progress store.** A 10-year-old will finish the 8-year-old's dragon on day one. Fix: two profiles. Pick a pixel avatar and name on first launch, show a switch in the gallery header, and prefix the save key. That's about 60 lines and it's worth more than four pictures.
- **Minor.** Shake only on a lifted tap on an unfilled non-matching cell, never at the start of a pan. On auto-advance, scroll the next swatch into view. Teach the hold through the colour-name pill on the first picture ("Hold to fill a patch"), not a tutorial.
- Times on a phone with drag paint: Warm-up about 3 to 5 min, Getting good 10 to 15, Big ones 20 to 30. That's right for 8 and 10. With a flood cap, Big ones aren't babyish.

## 2. Visual polish

- **Blocker. Seams.** Filling cells with `fillRect` at fractional transforms leaves hairline gaps between same-coloured cells. That's the single biggest "demo" tell. Fix: keep the art in a w x h offscreen canvas at 1px per cell, and draw it with `imageSmoothingEnabled=false` at an integer-snapped scale. Then draw gridlines and numbers only for visible cells.
- **Major. Hand-written ASCII art will look lumpy.** 16x20 sprites can be lovely, but 36x36 with 13 colours authored blind, with no live preview, gives wobbly asymmetric blobs. See section 6.
- **Major. The gallery is grey on first launch.** Every thumbnail starts greyscale, so the first screen a kid sees is dull. Fix: show unfilled cells as a 30% tint of their colour and filled cells at full strength. Give each card a soft background from the picture's dominant hue.
- **Major. The chrome reads as a productivity app.** Warm neutrals and one blue accent are tasteful but flat for kids. Keep the neutral canvas area, but give each tier a colour (mint, sun, coral) on its section header and tier dots. Make Find next a chunky pill with an icon and the word "Find". Sit the picture on a "paper" card with a 12px radius and a soft shadow.
- **Minor. Fills need juice.** Pop each cell from 70% to 100% scale over 120ms, and draw a 1px lighter top edge on filled cells only while the grid is visible. Use a short rAF loop during animations, then stop it.
- **Minor. Done tick.** Sun #FFC23D on #FBF7F0 is 1.5:1. Use an ink tick on a sun disc.

## 3. Accessibility

- **Major. The highlight is too faint.** The checker against white unfilled cells measures 1.25:1 and 1.74:1, which is exactly the "highlight blends in" complaint. Dark mode is 1.25 and 1.57. Fix: darker checker halves (about #B9AECB and #DCD4E6), plus a 1.5px inset accent border on every highlighted cell. Don't save the outline for the last 3 cells.
- **Major. Numbers sit on the checker.** A 2x2 checker under a glyph hurts legibility. Fix: give numbers a 2px halo stroke in the surface colour, or keep a plain circle behind the number.
- **Major. Dark-mode canvas.** In Deep Glow and Neon Nights, navy filled cells next to #2A2533 unfilled cells look the same, so you can't see what's done. Fix: the canvas "paper" stays light in dark mode, and only the chrome goes dark.
- **Minor.** The idle number is 3.01:1, right at the floor, so use #857C91. Colour-blind risk is low because painting is gated by number, so the pill names are enough. Pick each swatch's number colour by measured contrast, with an outline as a fallback for mid-tones.

## 4. iOS Safari / iPad

- **Blocker. Audio never unlocks.** Touch `pointerdown` is not a user activation. Create and resume the AudioContext on `pointerup` or `touchend`. Resume again after `visibilitychange`, because iOS leaves the context "interrupted" after calls and backgrounding. Web Audio already respects the silent switch, and `audioSession.type='ambient'` also lets a kid's music keep playing.
- **Blocker. Canvas size.** Never size the canvas to the zoomed picture: 36 cells x 64px x DPR 3 is over Safari's 4096-square limit. Use one viewport-sized canvas, with a DPR cap of 2 on iPad and 3 on iPhone. Draw thumbnails as tiny w x h canvases scaled with CSS `image-rendering:pixelated`, reuse them, and set `width=0` on discard.
- **Major. Storage throws.** In a sandbox without allow-same-origin, reading `window.localStorage` itself throws. Wrap the getter, not just `setItem`. Home Screen apps get storage separate from Safari, so progress likely won't carry over (verify). Push the add-to-Home-Screen tip on first launch, and keep the backup code for the move.
- **Major. Page zoom and edge swipes.** The dock and gallery can still be pinch-zoomed, since `user-scalable=no` is ignored. Prevent `gesturestart` at document level and use `touch-action:manipulation` on the body. Safari's left-edge swipe navigates back. When top-level, push a history entry for Play so the swipe lands in the gallery. Skip this inside the iframe.
- **Minor.** Use `height:100dvh` with a fixed-inset fallback, and `overscroll-behavior:none`. Turn off `user-select` and the callout everywhere except the completion image. Render the completion image at 24px per cell with nearest-neighbour scaling. Use a ResizeObserver for rotation and keep the centre cell fixed. Handle `pointercancel`. Test whether long-press save and a data-URL apple-touch-icon work, and ship a PNG icon on the static site.

## 5. Performance and battery

- **Major.** Batch redraws to one per rAF, because ProMotion fires pointermove at 120Hz. Draw numbers from a cached glyph atlas, one per number, size and colour, not with `fillText` per cell. Save only the current picture, and pause sound nodes when hidden. With the offscreen-art approach, each frame is one `drawImage` plus a few hundred glyph blits.

## 6. Scope and the art pipeline

- **Blocker. 16 ASCII pictures up to 36x36, about 550 lines, at the quality bar.** That's the riskiest line item. Replace it with **shapes in code, rasterised to the grid**: `['ellipse',c,cx,cy,rx,ry]`, `poly`, `rect`, `line(w)`, a `mirror` flag and `px` for eyes and highlights, in a 0 to 100 coordinate space. Rasterise in your own JS with 4x4 sub-samples per cell, take the majority colour, then run a cleanup pass that merges isolated cells. Don't use canvas anti-aliasing: browser differences would shift cells and corrupt saved progress. Store a grid hash with each save. One picture is about 15 to 25 lines, curves come out smooth, palettes are trivial to change, and one picture can render at two sizes. Keep ASCII for two or three tiny Warm-ups if wanted.
- **Major. Cut to 12 pictures** (4, 4 and 4). Cut the phone landscape rail: use a compact bottom dock and keep the rail for iPad only. Merge the "N left" chip into Find next, which goes cross-colour when 5 or fewer cells are left. Make the bird hop a 2-frame sprite. Spend the saved lines on profiles, the renderer and gesture polish.

## 7. Originality

- **Blocker. Change the name.** "Square Bird - Flappy Chicken" (Moonee) is a hugely popular App Store game: its studio claims 120M downloads. "Square Birdy" also exists. A pixel bird logo makes it worse. **Tilemoth** got no direct hit in one quick search. It still needs an App Store and trademark check, and the logo becomes a 12x12 moth. Pip & Tile has no direct hit either, but it's crowded by tile-match apps.

## 8. Missing

- Profiles (above).
- Something new after day three: a seeded "Pattern of the day" (a symmetric generated mosaic) is about 80 lines with the shape rasteriser. Stretch goal.
- A visible "Saved" state, because lost progress is a top complaint.
- A parent-gated Settings section for backup.
- A v2 candidate kids aged 10 ask for: make your own picture.

## Top 12 changes, in priority order

1. Rename. Squarebird collides with Square Bird (Moonee). Use Tilemoth, pending checks.
2. Replace ASCII art with shapes in code and a deterministic JS rasteriser, plus a grid hash.
3. Use offscreen 1px-per-cell art with a nearest-neighbour `drawImage`, so there are no seams. Viewport canvas only, with a DPR cap.
4. Stronger highlight: darker checker, an inset border on every target cell, and haloed numbers.
5. Keep the canvas paper light in dark mode.
6. Fill on pointerdown, add 22px tap snap, and raise slop to 10px.
7. Make hold-to-flood visible with a progress ring, and cap it at 60 cells.
8. Add two profiles with avatars and separate saves.
9. Unlock audio on pointerup or touchend, and resume after `visibilitychange`.
10. Open Big ones at a working zoom, not at fit.
11. Tinted gallery thumbnails and tier colours. Paper card with shadow, and a cell-pop animation.
12. Cut to 12 pictures and drop the phone landscape rail. Harden storage access and gesture/zoom blocking at document level.

Sources: [Square Bird - Flappy Chicken, App Store](https://apps.apple.com/app/1435729435); [Square Bird: the road to 120M downloads](https://www.moonee.io/blog/square-bird-the-road-to-120m-downloads); [Square Birdy, App Store](https://apps.apple.com/us/app/id1532736321); [WebKit bug 237322, Web Audio muted by ringer switch](https://bugs.webkit.org/show_bug.cgi?id=237322); [MDN AudioSession.type](https://developer.mozilla.org/docs/Web/API/AudioSession/type)
