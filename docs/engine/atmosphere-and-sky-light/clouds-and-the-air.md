# Clouds and the air

**Shade clouds cast on air.** Each march step of the sky table, haze volume, march-drawn sky,
opaque-surface haze, cloud haze and capture haze reads the clouds' shadow maps of the air's two
lights (`cloudShadowOnAir`, `lighting/atmosphere/cloudShadowRead.ts`; strength
`cloudShadowOnAtmosphereStrength`) and, for the first light, the clouds' sky occlusion map
(`cloudSkyOcclusionAt`, `airSkyOcclusion`): that light's multiple-scattered share is multiplied by it,
`multiScatter(...) · shade.z · scattering`; the second light's isn't. The map holds the sky
light's `cloudAmbientOcclusionStrength`. Air-only tables read neither. Sky light capture marches its sky from its place in planet frame (distance from centre, no
lower than an eye, `sceneToPlanet`) through the same shade (`skyFaceProgram`), from maps built this
image (`cloudShadowOf`, `captureCloudsOf`). No clouds: `cloudShadowStandIn`.

**Clouds' sky occlusion map** (`modules/sky/clouds/skyOcclusionRun.ts`). Where
`cloudSkyOcclusionWanted` (quality's `cloudSkyAO` and a world-affecting sky light with
`cloudAmbientOcclusion` on), the shadow maps' pass builds it after the lights' maps: cloud shadow
trace (`cloudShadowMain`) along the planet vertical, from a square under the camera snapped to
`cloudSkyAOSnapKm` (0 or less read as 0.1 m), size `cloudAmbientOcclusionExtentKm`, into a map of
512 × scale texels a side (at most `cloudSkyAOResolutionMax`), the sky light's strength, no depth
bias, `cloudSkyAOTraceSamples` samples per ray, no temporal blend; then, with `cloudSkyAOFiltering`,
the hemisphere filter (`skyOcclusionFilterMain`: 16 directions) into a second texture. Matrix
and far depth: shadow block (`clipSky`, `far.z`; far depth 0 = no occlusion); map: the sets' `ao`.

**What clouds read of the air.** When clouds ask (`airRequests`, `encodeAtmosphere.ts`) the air
builds the haze's light alone and the air's alone in two same-cell volumes (`hazeSeparate`,
`radianceMie`, `radianceRay` apart, ozone absorption split half and half), and the haze around a
capture's place (`capture360`: longitude, sine of latitude, distance), read with
`hazeOnly`, `airOnly`, `captureHaze` (`separatedWgsl.ts`). `cloudHighQualityAerial` marches haze to
the cloud depth (`cloudHaze`, `cloudHazeWgsl.ts`).

**Clouds with no atmosphere.** Clouds draw (view, shadow maps, capture) without air. They stand on a planet of their own `planetRadiusKm` under plane `y = 0`, over a
stand-in air (`airlessAirOf`, `writeAirlessFrame`): white transmittance, no haze.

- Air block holds the air's lights as they are, illuminance × transmittance 1 (`packAtmosphere`),
  where a clouds part is followed (`SceneLightStore.setAirlessSuns`); zero with no atmosphere and
  no clouds.
- Distant sky light on clouds = directionless diffuse light (`skyHarmonicsSimple` at origin,
  `cloudDistantSky`), from trace group 2 (`CloudTraceKey.skyLight`).
- `cloudsOn` off: no clouds part is followed (`skyAtQuality`).
- Not reproduced: with no atmosphere reference puts planet centre at view origin, bending the ground
  bounce's normal (`groundContribution`, off by default); ours keeps the true normal.

**Capture's clouds and sun shadow.** With `skyLightShadowFromOpaque` the sun's opaque-scene shadow
lights capture's clouds (key program `captureCloudKey`), which read the shadow map (`cloudSampleLightShadowMap`); capture waits for
the program to compile (`cloudsCompiled`).

**Capture's faces in one dispatch.** The real-time capture traces the clouds of every face a frame
draws (`skyLightFacesPerFrame`, six for a whole cube) in one dispatch, a slice of threads a face
(`CloudTraceKey.faces`, `traceFaces`): each face's rays through its own matrix
(`CLOUD_FACES_LAYOUT`), into its own layer of the clouds' colour, which its face pass then lays; no
depth written, which the capture reads none of. One trace block and one air's frame, the first
face's: the trace reads none of the frame's fields a face turns (matrices, axes). The rays and the
image are those of a dispatch a face; a face is a few thousand long marches that leave most of the
GPU idle, so the faces run side by side, where one texture shared by the faces made each trace wait
for the previous face's pass.

**Clouds' time.** Clouds drift by the image's world time (`WebgpuRun.graphClocks.time`; wall clock
with no world). A held image is redrawn (`cloudsMoved`) when the world clock moved while wind drifts
clouds, a storm flashes, or a cut leaves rebuilding unfinished; not for the wall clock alone.
The sky light's capture over a backdrop holds the time by the same rule
(`cloudMaterialReadsTime`), and only for clouds it draws (`capturedClouds`): clouds that neither
drift nor storm, or that it keeps out (`inSkyCapture` off), never make its cube again as the clock
runs.

**Clouds' programs.** A view's cloud programs (`modules/sky/clouds/viewPrograms.ts`) are made when
first wanted: asked before the session's first image, started after it, never a frame held
(`askedPipelines`' `swaps`). Clouds that appear later show from the image after their programs land;
a quality, a sun's shadow or the lamps that make another key draw meanwhile with the programs the
view last drew with — same air, same kind of trace, its lamps still given —, swapped as the new ones
land (`cloudDrawnWith`). A still view is not drawn while they compile: once those started have all
landed, every view is drawn again with them (the cause `cloudPrograms`), the composition behind the
single-layer water among them — made ahead, never waited for after the first image —, so a still
camera at the waterline takes the clouds the water refracts as it lands. A program refused owes
nothing; its retry, landing, draws the views again.

**Cloud's self-shade.** Trace program has two forms (`CloudTraceKey.volumeShadowMap`): default marches
shade toward each light (`cloudShadow`); with material `rayMarchVolumeShadow` off it reads lights'
shadow maps in group 2 (`cloudMapShadow`, `cloudShadowDepth`); capture too.

**Density bound.** Every march first probes a point (`cloudProbeAt`, `CloudSite`), skips it where conservative
density isn't above 0 (`cloudProbeDense`), reads the rest of the material after (`cloudPointOf`).
Lamps' shadow rays read the whole material. A sample whose material holds no medium gathers no light: it leaves before the air, the shadows and the lamps are read, keeping the floor of the extinction. Layout types read at one scale share one read of the pattern.

**Empty-space table** (`modules/sky/clouds/emptySpace.ts`). Where `cloudEmptySpaceSkipping` is on and
the image isn't a reflection (`CloudTraceKey.emptySpace`), a compute pass writes, before the view's
trace, a 32 × 32 `r32float` kilometre table over the view: a 64-thread group per texel, a thread per
each of 64 slices of `cloudEmptySpaceSkippingDepthKm` along the ray through the texel (orthographic
view: from the texel's own point), each asking the material's empty-space output
(`cloudMaterialEmptySpace`) at its froxel centre and, with `cloudEmptySpaceSkippingCorners`, its
eight corners; greatest kept. A slice answering above 0 stores its distance moved by
`cloudEmptySpaceSkippingSliceBias` slices, others the whole depth; the texel holds the nearest. Trace
(`traceExtraWgsl.ts`, group 2, binding 0) starts a ray at `uint(start / step)` steps along. Built-in
material leaves the output unconnected: its table holds the bias alone. One table per view (`emptySpaceTableSlot`).
