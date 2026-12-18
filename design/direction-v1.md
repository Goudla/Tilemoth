# Squarebird: design direction v1 (17 Dec 2026)

## 1. Name and concept
I looked at three names: **Squarebird**, **Tilemoth** and **Pip & Tile**. I'm picking **Squarebird**: it's short, ownable and it names the look. I don't know of a colouring app called any of these, but I can't search from here. Check the App Store and the web before shipping. If Squarebird is taken, use the next name on the list.

The concept is a calm mosaic studio. Each picture is a grid of numbered tiles. When you finish one, a 12x12 pixel bird (the logo) hops. There are no characters and no chatter.

## 2. Visual family: pixel grid
I'm choosing a **pixel grid** over vector regions. Regions look richer, but tiny slivers are the top complaint about phone colouring apps, and hand-authoring SVG regions doesn't fit the budget. A grid gives:
- equal tap targets
- easy drag-paint and flood fill
- art stored as ASCII text, so it's easy to review
- a cheap single canvas for up to 1,296 cells.

As a hybrid touch, the gridlines melt away when a picture is finished, leaving clean pixel art.

**Art pipeline.** Each picture is `{id,name,tier,w,h,pal:[['a','#hex','Leaf green'],…],rows:[…],mirror?}`.
- A space means "outside the picture" (no number), which gives each picture a silhouette.
- `mirror` takes half-width rows for symmetric subjects.
- Numbers are assigned by cell count, largest first.
- A dev-only validator checks row lengths and characters, requires at least 6 cells per colour, and allows at most 2% isolated cells.

Every cell is the same size, so the "last cell" problem comes down to finding it. Find next, count badges and the endgame chip solve that.

## 3. Visual identity
| Token | Light | Dark |
|---|---|---|
| bg / surface / surface-2 | #FBF7F0 / #FFFFFF / #F2ECE2 | #16131C / #221E2B / #2C2737 |
| ink / ink-2 / line | #2A2433 / #6B6275 / #E4DCCF | #F4EFE8 / #A89FB3 / #3A3446 |
| accent (only UI hue) / sun (done) | #2F6BFF / #FFC23D | #6E95FF / #FFD35C |
| canvas backdrop | #EDE6DA | #0F0D14 |
| unfilled cell / gridline | #FFFFFF / #D9D2C6 | #2A2533 / #3A3446 |
| number idle / highlighted | #9A91A5 / #2A2433 | #8C8398 / #F4EFE8 |
| highlight checker | #C9C1D3 + #E9E4EF | #4A4258 + #3A3446 |

The interface chrome is warm neutral, so it never competes with the art.

**Type.** Font stack: `ui-rounded,"SF Pro Rounded",system-ui,-apple-system,sans-serif`, with tabular numerals. Sizes:
- titles 28/800
- card names 15/600
- labels 13/600
- canvas numbers 700.

**Shapes.** Everything is a rounded square, echoing the tile:
- radius 16 on cards, 12 on swatches, 14 on buttons
- one shadow, `0 6px 16px rgba(42,36,51,.08)`.

**Icons.** Inline SVG on a 24px grid with 2px round strokes: back, target, fit, gear, speaker, replay, check. No emoji.

## 4. Screens and layouts
Set `viewport-fit=cover`, pad with the safe-area insets, and keep every target at least 44px.

**Gallery**
- 56px header: wordmark on the left, gear on the right.
- A 88px **Continue** card, shown only while a picture is in progress: 64px thumbnail, name, progress bar.
- Three sections: Warm-up, Getting good, Big ones.
- Square live thumbnails: unfilled cells in greyscale, filled cells in colour.
- 40px label row under each thumbnail: name and tier dots. Finished pictures get a sun-coloured tick.
- Columns:
  - phone (390px): 2 columns, 16px padding, 12px gap
  - iPad portrait (1024px): 4 columns
  - iPad landscape (1180px): 5 columns
  - content capped at 1,040px wide.

**Play**
- 52px top bar: back, title with percent complete, gear.
- The canvas fills the rest of the screen.
- **Portrait** puts a dock at the bottom:
  - a 28px colour-name pill ("5 · Leaf green") above the swatches
  - phone: 56px swatches in a row that scrolls sideways
  - iPad 1024x1366: 64px swatches, wrapping to at most 2 rows.
- **Landscape** (iPad 1180x820, or a rotated phone) uses a 104px right rail of 64px swatches instead.
- Two floating buttons sit above the dock on the right: **Find next** (56px, accent) and **Fit** (44px).

**Completion**
- Shown as a bottom sheet on phone, or a 480px centred card on iPad.
- The finished picture is an `<img>`, with the hint "Press and hold to save to Photos". The native save works even inside the sandbox.
- Buttons: **Next picture** (primary), **Watch replay**, **Gallery**, and **Colour it again**. Colour it again confirms with a two-step button in the sheet, since `confirm()` is blocked.

## 5. Play interactions
- **Select.** Tap a swatch. It lifts 4px and gets a 3px ink ring. The number on the swatch is ink or white, chosen by luminance.
- **Paint.** Only cells with the selected number can fill, so a wrong fill is impossible.
  - Tap fills one cell.
  - A one-finger drag that starts on a matching unfilled cell paints along the path. The path is Bresenham-interpolated so fast strokes don't skip cells, and non-matching cells are skipped.
  - A one-finger drag that starts anywhere else pans, so the app works one-handed.
  - Holding still on a matching cell for 450ms (under 6px of movement) flood-fills its 4-connected patch, with a ripple. This is always free.
- **Gesture arbitration.**
  - Use Pointer Events with `touch-action:none`.
  - A touch stays *pending* until it moves 6px, lifts, or reaches 450ms.
  - A second finger while pending cancels the first touch and starts a pinch.
  - A second finger mid-stroke ends the stroke and starts a pinch. Anything painted so far is still correct.
  - Block `gesturestart` and the long-press callout on the canvas.
  - No double-tap zoom: it would clash with fast tapping.
- **Wrong tap.** A 2px shake for 120ms, and the correct swatch pulses once. No error colour, no sound.
- **Highlight.** Unfilled cells of the selected number get a 2x2 sub-checker and bold ink numbers. When 3 or fewer cells of that colour remain, they also get a 2px accent outline that shows at any zoom.
- **Zoom.**
  - Pinch from "fit" up to 64px per cell; Fit returns to the whole picture.
  - Numbers show once a cell is at least 14px. They are drawn at 0.5x the cell size (0.42x for two digits), capped at 28px.
  - The "Big numbers" setting raises that to 0.62x.
- **Find next.** Unlimited. Animates over 300ms to the nearest matching unfilled cell, zooming to at least 28px per cell, then pulses a ring around it twice. When 5 or fewer cells remain in the whole picture, an "N left" chip finds them across all colours.
- **Auto-advance.** When a colour is finished, its swatch collapses in place to 32px with a tick, so numbers never reorder. A chime plays and selection moves to the next unfinished number. Swatches show a 4px progress bar, plus a count badge once 9 or fewer cells are left.

## 6. Motivation and delight
- **Completion.**
  - Gridlines melt away over 600ms.
  - A 3s replay pops cells in the order they were filled (stored as Uint16), compressed to the same length for every picture.
  - Square confetti in the picture's own colours, then the bird hops.
  - Replay is also available from finished cards.
- **No locks.** Tiers are labels only.
- **Sound.**
  - WebAudio synth, so no audio files.
  - A tick per filled cell, rising in pitch during a stroke and limited to one every 40ms. A chord when a colour is finished, an arpeggio when the picture is.
  - Set `navigator.audioSession.type='ambient'` where it's supported, so the phone's silent switch is respected.
  - On by default, at low volume.
- **Haptics.** None: iOS Safari has no `vibrate`, and we skip hacks.
- **Reduced motion.** Follow the OS setting or an in-app toggle:
  - no confetti
  - a flash instead of the wrong-tap shake
  - instant camera moves
  - replay only on request.
- **Battery.** No idle animation loop.
- **Persistence.**
  - Save to localStorage 500ms after each stroke. Wrap it in try/catch with an in-memory fallback.
  - Settings has a backup-code textarea for export and import.
  - Tell users that Safari can clear data for sites not on the Home Screen after 7 days unused, so adding to the Home Screen keeps progress safe.
  - Include the Home Screen meta tags, a light/dark theme-color, and a data-URL touch icon.

## 7. Accessibility for kids
- Numbers carry the meaning. Selection uses lift and a ring, highlighting uses a pattern and an outline, and neither relies on hue.
- The colour-name pill is always visible, with plain names.
- Authoring rules for each picture:
  - every pair of colours differs by at least ΔE2000 12
  - red/green pairs also differ by at least 15 L* (lightness)
  - at most 14 colours.
- Contrast: idle numbers at least 3:1, highlighted numbers at least 7:1.
- A "Big numbers" toggle.
- No text below 13px, and no reading needed to play.

## 8. Pictures
Tier size caps: Warm-up ≤20x20, Getting good ≤28x28, Big ones ≤36x36. That's about 550 lines of art.

| # | Name | Subject | Tier | Grid | Colours |
|---|---|---|---|---|---|
| 1 | Lift-off | Rocket with flame | Warm-up | 16x20 | 6 |
| 2 | Puff | Spiky pufferfish | Warm-up | 20x18 | 6 |
| 3 | Cool Cactus | Cactus in sunglasses | Warm-up | 16x20 | 6 |
| 4 | High-top | Sneaker | Warm-up | 20x16 | 7 |
| 5 | Game On | Retro controller | Warm-up | 20x14 | 6 |
| 6 | Snow Fox | Fox in snowfall | Getting good | 28x28 | 9 |
| 7 | Lookout | Kookaburra on branch | Getting good | 24x28 | 9 |
| 8 | Bolt | Waving robot | Getting good | 24x28 | 8 |
| 9 | Treasure Grab | Octopus with chest | Getting good | 28x28 | 10 |
| 10 | Smiler | Axolotl | Getting good | 28x24 | 8 |
| 11 | Spacewalk | Astronaut, planet in visor | Getting good | 28x28 | 10 |
| 12 | Hot Rock | Erupting volcano island | Big ones | 36x32 | 12 |
| 13 | Ember | Dragon on treasure | Big ones | 36x36 | 13 |
| 14 | Neon Nights | Sunset city skyline | Big ones | 36x28 | 12 |
| 15 | Stripes | Tiger face | Big ones | 32x32 | 11 |
| 16 | Deep Glow | Anglerfish in the dark | Big ones | 32x32 | 11 |

## 9. Non-goals
- No accounts, sync, ads, purchases, analytics, network, web fonts or service worker.
- No profiles in v1. Siblings share progress, and "Colour it again" is the stopgap. Profiles are flagged for v2.
- No undo or eraser, timers, scores, streaks or leaderboards.
- No daily or mystery pictures, uploads, or sharing beyond saving the image.
- No vector regions, double-tap zoom or haptics.
