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
- `{ min, max }` bounds it, a number fixes it. A read gives the last image's scale.
- Without temporal antialiasing the scale is chosen the same way and the image is upscaled by
  Catmull-Rom cubic over the drawn pixels.
- Under `'auto'`, the same history also fits the cut's GPU time budget (`cutEdgeScaleBudgetMs`),
  when the host gives one.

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
