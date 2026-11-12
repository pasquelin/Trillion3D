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
reference's mobile frame pacer): when more than a tenth of two seconds of frames come late, the loop
draws on every n-th refresh, n the fewest the cost of the frames since the first late one — the
larger of the image's GPU time and the engine's CPU time, plus 1 ms — fits, one more than before at
least; none late, it comes back as soon as the two seconds' mean cost fits fewer refreshes, so a
cost is paced at the fewest refreshes it fits within two seconds of settling. A scene the GPU draws
in 22 ms at 120 Hz is drawn on every third refresh, never one, then three apart; one of 31.84 ms on
every fourth (30 a second), each put on the canvas at its slot's last refresh so that it is shown
four refreshes after the last whatever its work's jitter within the slot. Images withheld while the
view loads pace nothing. `'auto'` render scale, while it can lower its cost, fits the cap's interval
itself and is never paced; without GPU timestamps nothing is.
