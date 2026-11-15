# Render scale, dynamic resolution and frame rate

`world.renderScale` (also `createWorld` option): per-axis fraction of the display drawn before
temporal antialiasing rebuilds the image.

- Absent: the display's default fraction (`displayResolutionFraction`: 1 on a 720-tall drawing
  buffer, about 0.73 on 1920×1080, 0.5 on 3840×2160 and past it), as the reference's screen
  percentage with its dynamic resolution off: the image is the same whether the camera moves or
  stands. It is held while the frames show 30 images a second. Below, a guard
  (`scale/scaleGuard.ts`) lowers it by whole sixteenths of it — the fewest that bring the middle
  of the newest GPU times under 30 a second's target (its interval less the work the device runs
  beside the image, a tenth of headroom off), each brought to a rung by the power of the scale its
  nine newest times go as —, as soon as that middle passes the target, before an image is lost,
  and gives them back, in one step, four seconds after the cost left a tenth of it free; the floor
  of `'auto'` is its least. A step begins its window again: the next judges the times since it
  alone, five at least. 31.5 ms of image beside 6.9 ms of other work on a
  120 Hz display took five refreshes, 24 a second: three sixteenths down draw it in four, 30 a
  second, five images after the cost rose. While it holds the scale down, every image is timed and
  the frames are begun 30 a second's interval apart at the least, as the aim begins them below —
  never a faster fraction of it the pace's costs allow, which held the frames' submits and ran the
  device back to back —; a step down begins the pace again at that interval, the costs of the
  scale it left dropped. Each step restarts what is kept at the drawn size — the screen probes'
  history: the indirect light gathers again from its first image, a few images of grain —; the
  temporal antialiasing's history, kept at the display's size, reprojects through it. The panel's
  budget is 30 a second's interval while the guard holds the scale down. It never acts where the
  world's clock is its own (a fixed time step, a reference: the bench's deterministic mode), nor on
  a scale the page names.
- `'auto'`: dynamic resolution, from the controller's floor to that default fraction, from GPU
  frame time against the frame time budget
  (`dynamicResolutionFrameTimeBudgetMs`, 0: the frame cap's interval, the display's refresh unless
  the page caps its frames, or the aim where it is slower). The floor is the lesser of 0.5 and half
  the default's pixels (about 0.39 on 2880×1800, 0.35 from 3840×2160 on). The scale follows the
  frame's time, never the camera: a still view is drawn as a moving one. Without GPU timestamps the
  scale stays at the default.
- The aim (`scale/scaleAim.ts`): where the floor cannot hold the display's refresh, the controller
  fits its images to the best whole divisor of the refresh the floor holds — never one under 30
  images a second (120 Hz: 60, 40 or 30; 60 Hz: 30; 144 Hz: 36 at the slowest) —, begins its
  frames that many refreshes apart, and raises the scale to the most that interval holds: 22 ms at
  the floor of a 120 Hz display shows 40 a second over the floor, where it showed 43 at the floor
  itself; 31.5 ms, 30 a second. The aim turns slower as soon as the floor's cost passes its target
  (the budget less its headroom), faster only once it leaves a tenth of a faster target free, so a
  cost swaying about a target turns it once; the floor's cost is read by the power of the scale the
  history's times go as (2, the area, until the history spans scales). The panel's budget is the
  interval aimed at.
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

| Resolution                                                                | Render scale                     | Drawn at                                                                 |
| ------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------ |
| `{ mode: 'native', standard: true }` (`STANDARD_RESOLUTION`, the default) | absent                           | the default fraction, whole sixteenths under it below 30 images a second |
| `{ mode: 'native', standard: true, dynamic: true }` (`AUTO_RESOLUTION`)   | `'auto'`                         | the controller's floor to the default fraction                           |
| `{ mode }`: `native`, `sharp`, `mixed`, `fast`, `turbo`                   | 1, 1/1.5, 1/1.7, 1/2, 1/3        | the mode's own share, fixed                                              |
| `{ mode, dynamic: true }`                                                 | `{ min: share / 2, max: share }` | half the share (1/3 at least) to the share; native: 0.5 to 1             |
| `{ mode, scale }`, `{ mode, scale, dynamic: true }`                       | `scale` in place of the share    | alike                                                                    |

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
whole refreshes around it in the evenest order (2.22 refreshes: 2, 2, 2, 2, 3), each image shown a
fixed number of refreshes after its frame began, its delay — so it is shown after the one before by
the refreshes the world stepped between them. A device runs its work in the order it is submitted,
so an image goes on the canvas before the next frame's work. Two delays hold a spacing:

- `ceil(s)`: each image put on the canvas the refresh before the next frame can begin, where every
  frame's work, begun as its CPU time ends, ends within `ceil(s)` refreshes, the next frame begun
  while the last still runs — two on the device, never three;
- `ceil(s) + 1`, a refresh later: at a whole spacing the image goes on at the next frame's tick; at
  a fraction a frame begun before the last image went on the canvas encodes at once and sends its
  work at that present, the next tick or its CPU time's end (`loop/slot.ts`) — where the main view
  is the only view the loop draws. One frame holds at most, never a second refresh.

The pace takes the least spacing either delay holds, the later one only where it shows 3 % more
images at least, whatever the display's rate (`framePaceLaw.ts`), and keeps it while it holds with
no margin: the delay turns only past the 1-ms band of the margin, never to and fro as a cost sways
about a bound. The costs are read over two seconds without the costliest of them — one heavy image,
a page landing, a collection pause moves no schedule —, the GPU and CPU times high and the spread
of a run of frames as its root: a cost that rises is followed within two of its samples, one that
falls once the costlier ones have left the two seconds. The CPU time's mean must hold the short
interval — past it the main thread falls behind for good —; its spread past it begins the frame
after that interval late, which its slot must hold. A loop on time at every refresh is never
slowed on its costs. When more than a tenth of two seconds
of frames come late, the spacing grows in one step to what the frames since the first late one
hold, the next whole refresh where they hold the one in force; none late, it comes back as soon
as the window holds a better schedule — never a pause apart, every paced frame judged. Images
withheld while the view loads pace nothing. `'auto'` render scale, while it can lower its cost
to fit one refresh, fits it itself and is never paced; fitted to more than one — the cap's interval
or its aim —, its frames are begun that many refreshes apart and the pace slots their images, as
the default fraction's guard's are while it holds the scale down; without GPU timestamps nothing is
paced.

The CPU lead's bound: a frame begun on an idle device ends its CPU time `c` and its GPU time `g`
on; the next, begun a short interval `n = floor(s)` later and holding its submit, waits for it.
Where `c + 2g + 1 ms > 2·(n + 1)` refreshes, or the CPU time's mean passes the short interval, no
fraction holds, and the pace takes the whole `ceil(s)` refreshes, each image a refresh later:
14 ms at 120 Hz behind 6 ms of CPU shows 60 a second (95 % of the cost's rate would be 63.3; 90 %,
60, holds). A bound row falls 5 % under 90 % of the cost's rate at most (13.5 ms at 120 Hz behind
6: 60 for 62.1, 3 % under); lower is a defect of the pace, not a bound. A light scene at 120 Hz
behind 7.2 ms ± 1.5 of CPU (8.9 ms of GPU) holds its frames' submits at 1.18 refreshes, 101 a
second, each image three on: the script read high, 8.7 ms, begins the frame after a refresh
0.35 ms late. A loop that keeps up at every refresh stays unpaced (8.3 ms of GPU behind 6 ± 1:
120 a second, two on).

Images a second by GPU cost behind a CPU lead of 0 and of 6 ms, the delay in brackets; the whole
pace of 81d82375cd showed 60, 30, 30, 30, 30, 20, 20, 20, 15 at 60 Hz and 60, 40, 40, 30, 30, 24,
24, 20, 17.1 at 120 Hz.

| cost  | 60 Hz, lead 0 | 60 Hz, lead 6 | 120 Hz, lead 0 | 120 Hz, lead 6 |
| ----- | ------------- | ------------- | -------------- | -------------- |
| 14 ms | 60 (1)        | 60 (2)        | 66.7 (3)       | 60 (3), bound  |
| 17.5  | 54.1 (2)      | 54.1 (2)      | 54.1 (3)       | 54.1 (4)       |
| 20    | 47.6 (2)      | 47.6 (3)      | 47.6 (3)       | 47.6 (4)       |
| 25    | 38.5 (3)      | 38.5 (3)      | 38.5 (4)       | 38.5 (4)       |
| 31.8  | 30 (2)        | 30 (3)        | 30 (4)         | 30 (5)         |
| 34    | 28.6 (3)      | 28.6 (3)      | 28.6 (5)       | 28.6 (6)       |
| 37    | 26.3 (3)      | 26.3 (4)      | 26.3 (5)       | 26.3 (6)       |
| 43    | 22.7 (4)      | 22.7 (4)      | 22.7 (6)       | 22.7 (7)       |
| 50    | 19.6 (4)      | 19.6 (4)      | 19.6 (7)       | 19.6 (7)       |

`world.drawing` (`true`): whether the world draws its frames. `false` stops its images while the
page covers the canvas, a loading screen: no view is drawn, no image work reaches the GPU. The world
still ticks, as the reference engine's does while its world rendering is switched off behind a
loading screen: at every frame — each display frame, each `render()` of a world its page leads —
its clock runs; its physics, clips, controls and `beforeFrame` hooks step; its models load and join;
the pages and cells around the camera stream; the programs its next image binds compile. Only the
images stop, and with them the `onFrame` hooks, which follow a drawn frame: the first one after is
handed the seconds lived since the last. The session stays open, its memory held; a page left
hidden still gives its GPU memory back after ten seconds, as ever, and the session opened again once
it is shown does not draw either. An image the page asks itself — `awaitPages()`, a capture — is
still drawn. `true` draws again from the next frame; the view has settled at the first main image
`world.diagnostic.why` records `still` after it.

```js
world.drawing = false // the cover is up: the world loads and ticks, and draws nothing
await world.scene.load('/cache/city/manifest.json', { onProgress })
const why = await world.diagnostic.why.open()
world.drawing = true // drawn from the next frame
const settled = () =>
  why.read()?.images.some(({ role, verdict }) => role === 'main' && verdict === 'still')
const lift = () => (settled() ? (cover.remove(), why.close()) : setTimeout(lift, 100))
lift()
```
