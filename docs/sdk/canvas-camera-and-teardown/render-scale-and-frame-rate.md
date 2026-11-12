# Render scale, dynamic resolution and frame rate

`world.renderScale` (also `createWorld` option): per-axis fraction of the display drawn before
temporal antialiasing rebuilds the image.

- Absent: the display's default fraction, fixed (`displayResolutionFraction`: 1 on a 720-tall
  drawing buffer, about 0.73 on 1920×1080, 0.5 on 3840×2160 and past it), as the reference's screen
  percentage with its dynamic resolution off: the image is the same whether the camera moves or
  stands.
- `'auto'`: dynamic resolution, from the controller's floor to that default fraction, from GPU
  frame time against the frame time budget
  (`dynamicResolutionFrameTimeBudgetMs`, 0: the frame cap's interval, the display's refresh unless
  the page caps its frames). The floor is the lesser of 0.5 and half the default's pixels (about
  0.39 on 2880×1800, 0.35 from 3840×2160 on). The scale follows the frame's time, never the
  camera: a still view is drawn as a moving one. Without GPU timestamps the scale stays at the
  default.
- `{ min, max }` bounds it (`max` absent: the default fraction; `min` absent: the controller's
  floor), a number fixes it. What a page asks is kept within 1/3 and 1 (`MIN_RENDER_SCALE`, the
  coarsest resolution mode's); the default fraction itself never goes under 0.5. A read gives the
  last image's scale.
- Without temporal antialiasing the scale is chosen the same way and the image is upscaled by
  Catmull-Rom cubic over the drawn pixels.
- Under `'auto'`, the same history also fits the cut's GPU time budget (`cutEdgeScaleBudgetMs`),
  when the host gives one.

`world.quality.resolution` (also `createWorld({ quality: { resolution } })`) asks the same scale
by name, and reads back what it wrote:

| Resolution | Render scale | Drawn at |
| - | - | - |
| `{ mode: 'native', standard: true }` (`STANDARD_RESOLUTION`, the default) | absent | the default fraction, fixed |
| `{ mode: 'native', standard: true, dynamic: true }` (`AUTO_RESOLUTION`) | `'auto'` | the controller's floor to the default fraction |
| `{ mode }`: `native`, `sharp`, `mixed`, `fast`, `turbo` | 1, 1/1.5, 1/1.7, 1/2, 1/3 | the mode's own share, fixed |
| `{ mode, dynamic: true }` | `{ min: share / 2, max: share }` | half the share (1/3 at least) to the share; native: 0.5 to 1 |
| `{ mode, scale }`, `{ mode, scale, dynamic: true }` | `scale` in place of the share | alike |

`world.quality.levels().resolution` gives each mode's share, the one it is drawn at; its `families`
name the family each setting a group writes belongs to (`antialiasing` the temporal pass's). `standard`
reads as not enumerable, so a copy that changes a field (`{ ...resolution, mode: 'fast' }`) asks it.

`world.dynamicResolution`: the eleven settings tuning that fit. Fields, ranges, defaults and how to
set them: [Dynamic resolution](../../engine/temporal-antialiasing.md#dynamic-resolution).

```js
const world = createWorld('viewer', { renderScale: 'auto', maxFrameRate: 60 })
world.dynamicResolution = {
  dynamicResolutionFrameTimeBudgetMs: 12,
  dynamicResolutionHeadroomPercent: 20,
}
world.dynamicResolution = { dynamicResolutionThrottlingMaxPercent: 70 } // a page that idles draws at most 70 %
explorer.setDynamicResolution('dynamicResolutionUseCpuTimeLogic', true) // from the next GPU time
world.dynamicResolution = { dynamicResolutionHeadroomPercent: null } // back to the default 10
```

`world.maxFrameRate` (also `createWorld` option, `Infinity`): caps frames a second drawn, even while
the scene moves. The loop draws every whole number of refreshes, the fastest rate at or under the
cap (12: every 5th refresh at 60 Hz, every 10th at 120 Hz), so each image shows equally long;
refreshes between draw and count nothing, and `'auto'` render scale fits each image to the time the
cap gives. A write applies from next frame; a multi-world page caps out-of-focus worlds.

The frames' cost spaces them too, past the cap (`framePace.ts`, the automatic swap interval of the
reference's mobile frame pacer): the loop begins its frames `s` refreshes apart on average, `s` the
cost of a frame — the larger of the image's GPU time and the engine's CPU time — and 1 ms, on the
whole refreshes around it in the evenest order (2.22 refreshes: 2, 2, 2, 2, 3). Each image is put
on the canvas `ceil(s) − 1` refreshes after its frame began and shown at the next, so it is shown
after the one before by the refreshes the world stepped between them. A device runs its work in the
order it is submitted, so an image goes on the canvas before the next frame's work: `s` is a
fraction where every frame's work ends within `ceil(s)` refreshes, the next frame begun while the
last still runs — two on the device, never three. A cost in the upper part of its refresh interval
(14 ms at 120 Hz, 25 or 43 ms at 60 Hz), or a GPU time behind a CPU time that leaves it no room,
has each image put on the canvas a refresh later, `ceil(s)` refreshes after its frame began: a
frame begun before the last image went on the canvas encodes at once and sends its work at that
present, the next tick or its CPU time's end (`loop/slot.ts`), its CPU time spent while it waits —
where the main view is the only view the loop draws and the fraction saves 1 ms at least over the
whole refreshes it fits; else those whole refreshes, each image a refresh later there too where a
frame begun on an idle device ends past them. The delay is chosen with the spacing and kept: it
turns back only with 1 ms more to spare, so a cost about a bound never shows its images now one
refresh after their frame, now the next. When more
than a tenth of two seconds of frames come late, the spacing grows in one step to what the cost of
the frames since the first late one fits, the next whole refresh at least, and a cost past what the
spacing holds without its margin grows it too; none late, it comes back as soon as the two seconds'
mean cost fits a shorter spacing, so a cost is spaced by what it fits within two seconds of
settling — never past 50 ms, so that no paced frame is a pause. Images withheld while the view
loads pace nothing. `'auto'` render scale, while it can lower its cost, fits the cap's interval
itself and is never paced; without GPU timestamps nothing is.

Images a second by GPU cost, the CPU's under it: unpaced (the loop before 1624fc77e9, uneven), on
whole refreshes (81d82375cd), and now; a star, each image shown a refresh later. A light scene at
120 Hz behind 6 ms ± 1 of CPU (8.3 ms of GPU) is shown 107 a second, where whole refreshes showed
60: its CPU time read high and 1 ms must fit a refresh, 8.3 ms. Behind 7.2 ms ± 1.5 (8.9 ms of
GPU) they do not: no frame begins a refresh after another, 60 a second, each image three refreshes
on.

| cost   | 60 Hz               | 120 Hz              |
| ------ | ------------------- | ------------------- |
| 14 ms  | 60 / 60 / 60        | 71.4 / 60 / 66.7 \* |
| 17.5   | 57.1 / 30 / 54.1    | 57.1 / 40 / 54.1    |
| 20     | 50 / 30 / 47.6      | 50 / 40 / 47.6      |
| 25     | 40 / 30 / 38.5 \*   | 40 / 30 / 38.5      |
| 31.8   | 31.4 / 30 / 30      | 31.4 / 30 / 30      |
| 34     | 29.4 / 20 / 28.6    | 29.4 / 24 / 28.6    |
| 37     | 27.0 / 20 / 26.3    | 27.0 / 24 / 26.3    |
| 43     | 23.3 / 20 / 22.7 \* | 23.3 / 20 / 22.7    |
| 50     | 20.0 / 15 / 19.6    | 20.0 / 17.1 / 19.6  |
