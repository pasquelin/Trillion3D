# Canvas, camera and teardown

The drawing buffer follows the canvas's CSS box, `pixelRatio` the browser's, unless set;
`world.resize(width, height)` sets a size, omitted arguments reading the CSS box. A world made on a
canvas hidden or zero-size waits for its box to get a size — a panel opened, a tab shown — and opens
then, as a viewport waits for its size; one hidden later keeps its size.
Once the canvas has shown an image, a new size is taken by the first image drawn at it
(`canvas.width` follows then), never a blank frame. While the size keeps moving, a window's edge or a
panel dragged, a world's own loop keeps its targets and the canvas's drawing buffer: each image is
drawn at the box's shape, the browser scales the buffer to the box, and the exact size is drawn once
the size rests. So read a shape from the CSS box, never from `canvas.width`. A world whose page leads
its frames (`interactive: false`) draws each new size exactly.

`world.pixelError`: DAG cut's screen error in pixels (`1` default; `0` keeps the exact leaves; larger
selects coarser pages when cached). `pose.fromBounds(box, { fov, aspect })` frames a box whole: the
eye where its sphere fits the narrower side of a view of that field and shape — a camera's own
field, 50°, and a square picture when none is given: give the camera's field and the canvas's shape.
`pose.pointOfInterest(name, pose)` names one, `pose.runPath(world, poses, { images })` replays a
path, one display frame per pose, and answers the frames drawn, their CPU time summarized and the
display cadence. The run holds a lease on the world's session: its page hidden — a background tab,
a window covered on some systems —, the world keeps the session up to a minute instead of ten
seconds, and the run takes up where it stopped once the page is shown. A session the world replaces
under it all the same — its page hidden longer, its device lost, an option it cannot take in place —
is followed by the next one, its warmup drawn again, and said in `reopens` (`{ frame, causes }`); a
world disposed ends the run with `outcome: 'world-disposed'` and the frames drawn until then,
`'complete'` otherwise. It never fails for a session the engine replaced.

Render settings and effects:

- [Temporal anti-aliasing settings](canvas-camera-and-teardown/temporal-antialiasing-settings.md)
- [Raster and cut settings](canvas-camera-and-teardown/raster-and-cut-settings.md)
- [Depth pyramid and occlusion settings](canvas-camera-and-teardown/depth-pyramid-and-occlusion-settings.md)
- [Tessellation settings](canvas-camera-and-teardown/tessellation-settings.md)
- [Baked light volume setting](canvas-camera-and-teardown/baked-light-volume-setting.md)
- [World field settings](canvas-camera-and-teardown/world-field-settings.md)
- [Field sky occlusion settings](canvas-camera-and-teardown/field-sky-occlusion-settings.md)
- [Surface atlas settings](canvas-camera-and-teardown/surface-atlas-settings.md)
- [Ambient occlusion](canvas-camera-and-teardown/ambient-occlusion.md)
- [Ambient cubemap, cube captures and planar reflections](canvas-camera-and-teardown/ambient-cubemap-and-cube-captures.md)
- [Material pass shading settings](canvas-camera-and-teardown/material-pass-shading-settings.md)
- [Exposure settings](canvas-camera-and-teardown/exposure-settings.md)
- [Render scale, dynamic resolution and frame rate](canvas-camera-and-teardown/render-scale-and-frame-rate.md)
- [Effect chain, bloom and film effects](canvas-camera-and-teardown/effect-chain-bloom-and-film-effects.md)
- [Colour grading](canvas-camera-and-teardown/colour-grading.md)
- [A camera's post-process](canvas-camera-and-teardown/camera-post-process.md)
- [Extra views and disposal](canvas-camera-and-teardown/views-and-disposal.md)
- [Texture filtering settings](canvas-camera-and-teardown/texture-filtering-settings.md)

Camera and scene interaction:

- [Camera controllers](canvas-camera-and-teardown/camera-controllers.md)
- [Picking, moving and saving](canvas-camera-and-teardown/picking-moving-and-saving.md)
- [Live material values](canvas-camera-and-teardown/live-material-values.md)
- [Geometry rewritten every frame](canvas-camera-and-teardown/geometry-rewritten-every-frame.md)
- [Instanced meshes](canvas-camera-and-teardown/instanced-meshes.md)
- [Spline meshes](canvas-camera-and-teardown/spline-meshes.md)
- [Particles: emitters spawning with the world's frames](canvas-camera-and-teardown/particles-emitters-spawning-with-the-worlds-frames.md)
- [Guides: lines, points and helpers over the image](canvas-camera-and-teardown/guides-lines-points-and-helpers-over-the-image.md)
