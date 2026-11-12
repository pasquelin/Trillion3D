# Reflections and the captured-scene sky light

**Reflections.** A reflection ray leaving the scene reaches the sky (`reflectionEnvironment`,
`lighting/reflections/field.ts`): sky light cube, sharp for a ray, at lobe roughness for the field.
Atmosphere without sky light shows none; neither: flat background.
**Sky light, captured scene** (`modules/sky/skyLight/captureScene.ts`). `realTimeCapture` off and
`sourceType` `'capturedScene'` (default): the scene is drawn once into the cube from the light's
position: six 90 degree cameras (faces +x, −x, +y, −y, +z, −z), near = `skyDistanceThreshold`
(150000 cm), drawn aside (`Engine.captureHdrViews`, `frame/io/hdrCapture.ts`) at
`cubemapResolution` (power of two) × `skyLightCaptureSupersample` (1). Face = lit linear radiance
before exposure, effects, tone curve; clamped to half-float, copied by `copySceneFaceMain`; below
horizon `lowerHemisphereColor` × `lowerHemisphereCoverage` when `lowerHemisphereIsSolidColor`; then
mips, harmonics, filter (`captureFilter.ts`).

- Harmonics from the captured mips, before the filter (`capturedIrradianceMain`): 32 × 32 texels per
  face; 4π × sphere-share-weighted radiance × basis / weight sum. Cube at pre-exposure 1.

Faces use `ViewOverrides` (`frame/backend/state/viewOverrides.ts`): no sky light, roughness 1, no
particle, shaft, light function, effect, exposure, tone curve, temporal pass or reflection; cut at `skyLightCaptureLodDistanceScale` (1; <= 0 = 1). `captureEmissiveOnly`: no lights, probes,
reflections, occlusion; diffuse and specular zero (`lighting/deferred/surfaceOverride.ts`). The
rewrite's program is one of the scene's, asked with the copy of its faces at the first look that
wants them (`surfaceRewritePipeline`): before the first image the frames wait for them, after it
they compile behind the images, the view drawn on, and the scene is captured once both landed; no
frame after the first image is held for that compile, nor the capture slot taken to wait for it.

Drawn after frame submit; `read()` = last cube made. Asked when: light created; cubemap or
cubemap angle changes; `realTimeCapture` switches; cube remade; `recapture()`; not on colour, intensity, lower
hemisphere, threshold or move. Static light or `affectsWorld` off: not captured. While the faces are
drawn aside the interactive loop holds its frames (`Engine.holdsFrame`, `holdsWebgpuFrame`) and
draws again once the capture gave the view back. No frame, wait, read or capture asked meanwhile is
refused (`Engine.captureDrawing`, `frame/io/captureSlot.ts`): a page's own `world.render()` steps
nothing and is drawn once the capture is over, as a frame asked before the world can draw; an image
asked of the engine draws nothing, every view keeping the image it shows; `world.awaitPages()`, a
flush, a read of the image (`Engine.capture`) and a page's capture (`capture.buffer`,
`capture.surface`) wait for it. An engine capture is over once its owner applied what it drew — the
cube filtered, the records written, the light told —, so the image they end on is lit with it; a
flush whose settle a capture interrupted settles again, and ends on the settled image, the cause
`captureDue` (`world.diagnostic.why`). A wait is bounded: past every reflection capture and the
sky light's scene in a row it is refused by name (`CAPTURES_UNENDING`), and a capture that drew no
image is asked again from the next frame, never by the images a wait draws after it. Reflection
captures, and a page's own capture, draw aside the same way.
One capture holds the engine at a time (`frame/io/captureSlot.ts`), taken in the step that checks
it: a captured scene or a reflection capture due while another holds it — a capture aside, one
started at the same submit, a `capture.surface` result not disposed — is not started and waits; the
slot let go draws the views once (`captureSlotFreed`, the cause `captureDue`), whose image's look
starts it once the step that submitted that image is over — the views drawn beside it and a capture
the page asks after its `render()` come first —, so a still view never waits on a camera move.

```ts
const part = resolveSkyLight({
  realTimeCapture: false, // the scene is captured, not the sky
  sourceType: 'capturedScene',
  mobility: 'stationary', // a static light is not captured
  cubemapResolution: 128,
  skyDistanceThreshold: 150000, // centimetres: the near plane of the faces
  captureEmissiveOnly: false,
})
const capture = createSkyLightCapture(device, report, shape, landed)
const input = {
  part,
  width: skyLightCubeWidth(part, maxCubeSide),
  position: [0, 10, 0],
  frame,
  atmosphere: false,
  fogShown: false,
}
// Once a frame, after it is submitted:
if (capture.sceneDue(input)) await capture.captureScene(engine, input)
const sky = capture.read() // the cube, its mips and the harmonics; none before the first capture
// The world changed (a building came down): the sky is captured again at the next look.
capture.recapture()
```
