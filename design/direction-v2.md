# Tilemoth: design direction v2 (design lead's answer to the red team, 17 Dec 2026)
Accepted all 12 red-team changes. Decisions:
1. Name: Tilemoth (Squarebird collides with "Square Bird" by Moonee). One web search found no app called Tilemoth. Logo: small pixel moth with colourful wings.
2. Art: pictures authored as layered shapes in a 0..100 space (rect, ellipse, circle, poly, line, px, mirror), rasterised in our own JS at 4x4 subsamples per cell, majority vote, then a cleanup pass that absorbs isolated single cells. Deterministic; a grid hash is saved with progress.
3. Rendering: art lives in a w x h offscreen canvas (1px per cell) drawn with nearest-neighbour scaling, so no seams. One viewport-sized canvas, DPR capped. Overlay pass draws gridlines, highlight and numbers for visible cells only, numbers from a cached glyph atlas. Redraw at most once per frame, no idle loop.
4. Highlight: darker checker plus an inset accent border on every target cell, numbers on a light halo disc.
5. Picture "paper" stays light in dark mode; only the chrome goes dark.
6. Fill on pointerdown when the touch starts on a matching cell. Taps snap to the nearest unfilled matching cell within 22 CSS px. Pan slop 10px. Non-matching start = pan (one-handed).
7. Hold to fill a patch: ring grows under the finger 150-450ms, then flood fills up to 60 connected cells.
8. Profiles: up to 4 players (name + pixel critter avatar), separate saves, switch in gallery header.
9. Audio: WebAudio synth, unlocked on pointerup, resumed on visibilitychange, ambient audio session, toggle in settings.
10. Pictures open at fit only if cells >= 16px, otherwise at a working zoom centred on the first colour's largest patch.
11. Gallery: tinted thumbnails (unfilled at a light tint, filled at full colour), card tinted by the picture's main hue, tier colours mint/sun/coral, Continue card. Picture sits on a paper card with soft shadow. Cell pop animation on fill.
12. 12 pictures (4 Warm-up ~20 wide, 4 Getting good ~28, 4 Big ones ~36). Bottom dock on phone in both orientations; side rail only on wide landscape screens. Storage access wrapped in try/catch with in-memory fallback; gesturestart blocked at document level; 100dvh.
Also kept from v1: wrong fills impossible (wobble + swatch pulse), unlimited Find (goes cross-colour when 5 or fewer cells remain), auto-advance with ticks and progress bars on swatches, colour-name pill, Big numbers toggle, completion with replay + confetti (off under reduced motion), long-press-to-save image, backup code in a parent settings area, visible "Saved" state.
Pictures: Lift-off (rocket), Puff (pufferfish), Cool Cactus, Game On (controller); Bolt (robot), Smiler (axolotl), Spacewalk (astronaut), Treasure Grab (octopus); Hot Rock (volcano island), Neon Nights (city skyline at sunset), Deep Glow (anglerfish), Stripes (tiger face).
