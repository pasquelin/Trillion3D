# Extra views and disposal

`world.addView({ canvas | viewport, camera?, renderScale?, temporalAntialiasing?, maxFrameRate? })`
draws the same world from another camera, into a canvas of its own (a canvas, an element to draw in,
or the ID of either), or over a `viewport` rectangle of the world's canvas, CSS pixels: one of the
two, else `INVALID_VIEW`.

- A view shares everything no camera changes: the scene, its placements, the pages and pools, the
  materials, the shadow pool (each view keeps the clipmap of a sun centred on its own eye; the local
  lights' maps and rendered pages are shared), the physics and the clips: no second scene, upload or
  simulation.
- It owns what a camera changes: its cut, visibility and occlusion pyramid, lighting resolve,
  temporal history and effects.
- Each world frame draws its own camera, then every view due, in the order added, in one loop and
  one budget: `'auto'` render scales fit the whole frame, every view's GPU time in it, to the
  refresh.
- `camera` is a perspective camera of its own by default; `renderScale` (`'auto'`),
  `temporalAntialiasing` (`true`) and `maxFrameRate` (`Infinity`: every frame of the world) read as
  the world's own, and are written on the returned `WorldView` from its next image, as are `camera`
  and `viewport`.
- A view capped by `maxFrameRate` settles its bounced light at its own images. After one move of its
  camera, at the default quality, that is 12 images for 800 light probes in sight, 18 for 1,300 and
  32 for 2,400 (counted on a simulated pool): 12 to 32 seconds at 1 image a second.
- `view.onFrame(({ delta, metrics }) => …)` runs after each frame that drew it; `metrics`
  (`ViewFrameMetrics`) carries its GPU time, passes, drawn size and scale, triangles and target
  bytes, and the world's frame lists the views it drew in `metrics.views`.
- `view.dispose()` takes it out, keeping a canvas the page gave it; `world.views` lists them, and
  `world.dispose()` takes them all.

Pages showing one scene several times (camera walls, stereo, plan views) add views; separate worlds
remain for different scenes or looks.

## Four views on one canvas

`world.viewport = { x, y, width, height }` (CSS pixels of the world's canvas; unset, the whole
canvas) draws the world's own camera over that rectangle, at its size and shape, the canvas cleared
around it: with three views over the other quarters (`addView({ viewport })`), one canvas shows four
views, as an editor does. `world.raycast` reads a canvas point in it.

- A camera that keeps its own shape (`camera.constrainAspectRatio`) is drawn at that shape inside
  its rectangle, black bars around it — the world's own inside `world.viewport` or the canvas, a
  view's inside its `viewport` or its own canvas —, measured again the frame its shape changes.
- Each view draws its own handles: `controls.transform(view)` (a `WorldView` is a host: its
  `guides` are the world's) and `controls.transform(world)` each size and draw their handles for
  their own camera alone (`GuideLayer.camera`), and hear the pointer in their own rectangle
  (`TransformHost.viewport`). `canvasRay(camera, canvas, point, out, view.viewport)` casts a view's
  ray.
- Shared by the four, done once a frame: the scene and its placements, pages and pools, materials,
  the local lights' shadow pages, physics and clips, every view's guides packed and uploaded once a
  change. Each view's own: its cut, visibility and occlusion, lighting resolve, its sun's shadow
  clipmap, temporal history, effects, its own guides and the depth its foreground is ordered in. A
  view whose camera and guides stand still holds its image. `bench/dawn/laws/world.html?views=4`
  measures four such views against one.

Dispose in the page's teardown, **not right after startup**: `world.dispose()` removes owned
controls, observers, queued frames and abort listeners and closes the engine, keeping the canvas.
`createJob` wraps `scene.load(url, { signal, onProgress })` for cancellation and an observable
status.
