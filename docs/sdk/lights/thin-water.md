# Thin water

A lit surface whose graph wires any of four water outputs (`scatteringCoefficients`,
`absorptionCoefficients`, `phaseG`, `colorScaleBehindWater`; first two per centimetre) is water seen
through one layer. Drawn over the opaque scene, after lights, before translucent layers, in
reference thin water passes:

1. scene without water copied (depth as view distance, colour);
2. water depth drawn first;
3. water shaded over the copy: surface lit by declared lights as a physical surface, base colour
   under `opacity` coverage (1 base material only, 0 pure water), volume to the scene behind
   integrated analytically;
4. surface reflection added.

Volume = sun in-scattering (`phaseG` phase function along the refracted view; sun = forward
directional light) plus ambient, over the share scattered before absorption, less surface Fresnel
reflectance. The scene behind is read where the ray the surface refracts (index of refraction from
`specular` or the `refraction` output, waves included) meets a level bed, at the depth found under the
pixel: the shift follows water depth and is zero at the shore, for an index of 1, and where nothing lies behind the water; it shrinks
from half the room left toward an edge of the image, so that the read stays inside and the bed is stretched, never smeared: a thin band
under shallow water, up to a quarter of the water's pixels over a deep bed seen at a low angle. Where an object hides that place, the bed
nearest beside it stands for it, or behind a wide one the bed before it along the ray. It is dimmed by colour
absorption over the way along that ray and by the fall
from scene to water height, times `colorScaleBehindWater`. Reflection = transparents' front-layer
trace weighed on surface reflectance, faded in over the first 50 cm of water above the scene, traced
whatever `reflectionFrontLayer` says. Water depth becomes the scene's: fog, particles and later
transparents hide behind it.

With no surface behind it, the water shows the sky: it is drawn before the water, the fog and the haze after it.
Water that absorbs or scatters has no end there, and shows its own colour alone.

In a fog, water that neither absorbs nor scatters shows that sky under the fog, as beside the water.
`thinWaterUnderwaterFogWhenCameraIsAboveWater` is for the surfaces behind the water; the sky does not wait for it.

The passes are the `water` module ([Modules](../modules.md)), on by default: a page that says
nothing draws its water. The module is a switch over `thinWater`, not the setting: while it
runs, the setting decides as before (`createWorld`'s option, `world.thinWater`, a saved
scene, the explorer); `world.modules.set('water', false)` turns the water off whatever it says. Off,
a water surface is drawn by no pass of its own — the scene behind it is seen where it lies, with
neither volume, refraction nor reflection —, the front layer and the translucent shadows still draw
and cast it, and the passes' code is never fetched; switched off, every view gives back the water's
targets and masks — its programs are kept —, and the first image after it is back on makes them
again. The settings stay as written. `world.modules.state('water').enabled` says whether the module
runs.

## Water in an image drawn smaller

In an image drawn below its display's size, the edges of what lies under the water can show dots that alternate. Set
`thinWaterSteadyBed: true` to remove them. The bed is then read at one pixel, placed where it was read, and followed as the surface bends
it, ripples and what moves by itself under the water included. This costs GPU time at each such image that shows water, more where a
transparent surface covers the water. An image drawn at its display's size pays nothing. The setting can change while the world runs.

## Water that moves

A mesh that holds the world's water moves by itself, with or without the physics:

```js
world.physics.water = {
  level: 0,
  waves: [{ direction: [1, 0.25], wavelength: 44, amplitude: 0.55, steepness: 0.3 }],
}
water.waves = world.physics.waterSurface
```

- The waves, the fine ripples and the caustics read one time: `world.physics.waterSurface.time`. With
  the physics on, the bodies float on the waves at that same time.
- That time follows `world.clock`: its pause, its `timeDilation`, a fixed time step. It follows
  `world.physics.paused` and `world.physics.timeScale` too, the physics on or off.
- Turn the physics on or off at any moment: the water goes on from where it is.
- To hold the water still, write `world.physics.paused = true`. In a world without physics, nothing
  else stops. In a world with physics, the bodies stop too.
- To draw a flat lake, leave the mesh without `waves`: a thin water stays flat, and its ripples and
  their light patterns slide on the same time, where they are on. With no `world.physics.water`
  either, that time runs from the first image that draws them. `thinWaterRipplesSpeed: 0` holds them.
- Water that moves asks an image each frame, only while a view of the world shows it, or a planar
  reflection the main view sees. Out of view, hidden, or with nothing that moves it, it asks none:
  the still view costs nothing. Its time still advances at each image the world draws, so
  `waterSurface.height(x, z)` stays right for a boat your page places.
- A mesh with `waves` that casts a shadow asks its images out of view too: its shadow may be in view.
  A thin water casts none.
- The water of an `object.instanced` mesh counts as in view while it has a placement drawn.

## Caustics

`thinWaterCaustics` draws the moving lines of light that waves throw on the bottom of a pool or a
shore. It is off by default.

```js
water.waves = world.physics.waterSurface // the water of the world, with waves of some amplitude
world.scene.add(light.directional({ intensity: 3, position: [4, 9, 6], castShadow: true }))
world.thinWater = { thinWaterCaustics: true, thinWaterCausticsDepth: 8 }
```

- The pattern is computed from the waves of `mesh.waves` and the fine ripples: the sun's rays are bent where the waves tilt the
  surface, and followed to the floor. It moves with the waves and has no tile to repeat.
- It multiplies the sun's direct light alone. A floor in the shadow of a boat stays dark; the other
  lights, the sky's light and the emission of a surface do not change.
- The mean light of the floor stays the same: the light is moved, not added.
- The contrast falls to zero at `thinWaterCausticsDepth`. The absorption of the water is seen
  through its surface as without caustics.

Four things are needed: a mesh with a thin water material, `waves` of some amplitude or the fine
ripples below, a sun with
`castShadow`, and that sun above the horizon. Without one of them, no pass runs.

The pattern lives in the sun's shadow: where the quality draws no shadow, it draws no caustics. The
`smooth` level of the `shadows` group is such a level, and `'auto'` may choose it on a slow machine.
`world.quality.set('shadows', { min: 'balanced' })` keeps both.

Limits: the first sun with a shadow draws the pattern; the four nearest basins in view of one
height receive it; an exclusion volume does not cut it; translucent surfaces, fog and
traced reflections do not receive it. A sun lit by the sampled lighting
(`sampledLightsDirectional`) draws no pattern: no caustics pass runs then. A floor in view that runs
from the shallows to `thinWaterCausticsDepth` draws the most, up to four times the triangles of one
of a single depth.

## Fine ripples

`thinWaterRipples` covers the water with small moving ripples, finer than its mesh can hold. It is
off by default. They bend the reflection and the refraction, and the caustics follow them: the
floor shows the ripples you see on the surface, at the same instant.

```js
world.thinWater = {
  thinWaterRipples: true,
  thinWaterCaustics: true,
  thinWaterRipplesStrength: 0.1, // the mean slope: 0 is flat, 0.2 is a strong breeze
  thinWaterRipplesScale: 5, // metres: the longest ripple is a sixth of it
  thinWaterRipplesSpeed: 0.25, // metres a second
}
```

- Two layers of slopes slide in two directions, one 2.6 times wider than the other. Together they
  never come back to the same picture.
- Four waters of a view, each a level of its own, take the ripples: those with waves first, then the
  nearest.
- Known limit: the water of a loaded model (`scene.load`) takes no ripple and no light pattern yet
  (#1759).
- They need no `waves`: on a mesh without them they lie flat at the top of its box, on the time of the
  world's water. Where that time stands still, the ripples do too, and the view costs nothing.
- Far away, a pixel holds many ripples: their slope turns into roughness, so the sun's glint grows
  wide and nothing flickers.
- They move no vertex: a boat floats on the waves alone, and the outline of the water stays smooth.

Limits: at most four heights of water with ripples in one view. All the water runs on
one time, the world's water's (`world.physics.water`). On a device of sixteen textures a stage, a
world with an exclusion volume draws no ripple.

## Reflection hit shading

Options (`packages/sdk-core/src/contracts/hitShadingOptions.ts`), reference defaults. A reflection
ray hitting scene triangles reads surface atlas light at the hit. With
`reflectionHardwareRayTracingHitShading: true`, hits the cache cannot light are collected, sorted
by material (`reflectionHardwareRayTracingBucketMaterials`, on) and lit in place:

- hit material under scene lights (`hardwareRayTracingHitShadingDirectLighting` on): diffuse +
  specular lobe toward the eye, times a shadow ray each (`hardwareRayTracingHitShadingShadowMode`
  `'off'`, `'hard'` or `'soft'`);
- plus emitted and indirect light: surface atlas's, or sky light irradiance with
  `hardwareRayTracingHitShadingSkylight: 'on'`, where
  `hardwareRayTracingHitShadingCubeCaptures: true` adds specular from the sky light's
  filtered cube along the reflected ray;
- direct lighting off, no sky light: surface atlas light as is; off with sky light: sky light terms
  only.

`hardwareTraceShadingMode: 'hitShading'` (or `'hitShadingForReflections'`) lights every
reflection hit so; `'hitShading'` alone also lights hits of view-probe rays
(`viewProbeHardwareRayTracing`) and probe-cache rays (other modes keep surface atlas light).
`hardwareRayTracingHitShadingAllowed` (on) forbids it all;
`hardwareRayTracingHitShadingForceOpaque` (off) skips masks' any-hit test;
`hardwareRayTracingHitShadingShadowTranslucencyMode` sets what shadow rays cut: `'opaque'` every
surface, `'masked'` (default) masked by alpha, no translucent, `'fractional'` masked, and through
translucent the share their coverage passes.

```js
const world = await createWorld({
  reflections: {
    reflectionHardwareRayTracingHitShading: true,
    hardwareRayTracingHitShadingShadowMode: 'hard',
  },
})
world.reflections = { hardwareTraceShadingMode: 'hitShading' } // every hit lit where it stands, from the next frame
```

Hits find lights through a grid. The box holding local lights' reach (points, spots,
rectangles) is cut into `hitLightCellCount` (256, 1 to 2048) cells a side per axis; a
cell keeps lights whose reach overlaps it (spot by cone, facing away not at all) up to
`hitLightCellMaxLights` (128, 1 to 65536; at most the local light count); a hit loops over the
suns and its cell's lights. `hitLightCellAxis` (-1) picks per cell the axis keeping fewest
lights; 0, 1, 2 forces it. A cell overlapped by more lights than it keeps is marked overflowing and
a hit there loops over every light (reference loses the rest; declared fix); raise
`hitLightCellMaxLights` for dense overlap. Rebuilt only when lights change; past device or
memory budget, every light is looped. No culling by rectangle barn doors.

```js
world.reflections = { hitLightCellCount: 128, hitLightCellMaxLights: 256 } // a coarser grid keeping more lights a cell
```

With `hardwareTraceShadingMode: 'hitShading'` view-probe rays
(`viewProbeHardwareRayTracing`, scene triangles traced) light hits the same way: triangle hits
marked with a material key, sorted by material (`reflectionHardwareRayTracingBucketMaterials`), lit
where they stand (material, lights, shadow rays; sun shadow ray to `viewProbeMaxTraceDistance`)
plus surface atlas indirect light (or sky light's with `hardwareRayTracingHitShadingSkylight:
'on'`), sky light leaking onto the hit, and height fog over the ray. Probe rays: one bounce, no
refraction, no cube capture, whatever `reflectionMaxBounces` says; a back-face hit on a not
two-sided surface ends the ray unlit. Buffers hold 80 bytes per view ray (8 hit-list entry, 8 sorted
copy, 64 path radiance). If radiance exceeds one storage binding the mode is refused with a console
line; with no memory budget left, probes keep surface atlas light for the image, mode unchanged.

```js
world.reflections = { hardwareTraceShadingMode: 'hitShading' } // reflections and view probes alike
```

Probe-cache rays light hits the same way (`viewProbeCacheHardwareRayTracing`, scene
triangles traced; same `'hitShading'` mode, other two keep surface atlas light): marks of a slice
of the cache's tile list are collected, sorted by material
(`reflectionHardwareRayTracingBucketMaterials`) and lit where they stand (material, lights, shadow
rays; sun shadow ray to `viewProbeMaxTraceDistance`; surface atlas indirect light or sky light's);
sky light leaking onto the hit is added where the cache makes irradiance maps; the sum is written to
the trace atlas under the cache pre-exposure. No face culled; a back-face hit on a not two-sided
surface ends the ray unlit. Cache rays: one bounce, no refraction, no cube capture, whatever
`reflectionMaxBounces` says. A slice = as many tiles as fit ray radiance (64 bytes a ray) in a
storage binding; a large update takes more slices. Held maps are retraced on toggle.

```js
world.reflections = { hardwareTraceShadingMode: 'hitShading' } // the view probes' rays and the probe cache's, lit where they hit
world.indirectLight = { viewProbeCacheHardwareRayTracing: true } // the cache casts through the scene's triangles (its default)
```

`reflectionMaxBounces` (1, 1 to 64): most reflection rays in a hit-shading path. 1: the ray stops
at the first lit hit; more: the path continues from each lit hit along the reflection of its own
specular lobe (visible normal drawn by frame noise), weighed by top-layer reflectance (environment
BRDF of specular colour). Each hit is lit as the first; a ray leaving the scene reads the sky. The
path ends where accumulated roughness passes what reflections trace (`reflectionMaxRoughnessToTrace`,
fade). Each path vertex adds 64 bytes a ray to the radiance buffer; past one storage binding
the hit shading is refused with a console line naming bounces and refraction events.

```js
world.reflections = {
  reflectionHardwareRayTracingHitShading: true,
  reflectionMaxBounces: 3, // a mirror seen in a mirror, twice
}
```

`reflectionMaxRefractionBounces` (0, 0 to 63): refraction events of a hit-shading path after the
first. 0: translucent surfaces are passed by. 1 or more: hit shading meets and lights them like any
hit, weighed by coverage; the path goes straight through the first surface met (starting direction,
from just past it), weighed by the coverage's pass-through, for up to that many more stretches while
any remaining channel stays at 1/100 or more. Each stretch has its own reflections (up to
`reflectionMaxBounces`); a stretch whose first ray leaves the scene reads the sky and ends the path.
`reflectionRayTracedTranslucentRefractions` (on): off, refraction events do nothing. A path holds at
most `reflectionMaxBounces × (1 + reflectionMaxRefractionBounces)` vertices, 64 bytes each in the
radiance buffer.

```js
world.reflections = {
  reflectionHardwareRayTracingHitShading: true,
  reflectionMaxRefractionBounces: 2, // see through two layers of glass
}
```

## Traced translucency

Options (`packages/sdk-core/src/contracts/tracedTranslucencyOptions.ts`), reference defaults.
`translucencyType: 'rayTraced'` (or `rayTracedTranslucency: 'on'`) draws see-through surfaces with
rays through scene triangles: a primary path from the eye through up to
`translucencyMaxPrimaryHitEvents` (4) surfaces, off each a secondary path of up to
`translucencyMaxSecondaryHitEvents` (2) more, ended when throughput falls under
`tracedTranslucencyThroughputCutoff` (0.001). Further options:

- `translucentRefractionTrace` bends rays through surfaces of index of refraction above 1 (rays one a
  pixel);
- `tracedTranslucencyAsOpaque` (false): rays pass holes of a masked material (`alphaTest`
  surface, cut where opacity times base-map alpha is under threshold); set, holes are filled;
- `tracedTranslucencyNestedReflections` (true),
  `tracedTranslucencyDownsample` (1), `tracedTranslucencyRayClamp` (1000, display
  white units).

```js
const world = await createWorld({
  reflections: {
    translucencyType: 'rayTraced',
    translucentRefractionTrace: true,
    translucencyMaxPrimaryHitEvents: 6,
  },
})
world.reflections = { tracedTranslucencyRayClamp: 200 } // changed from the next frame
```

Runs where the scene is traced through triangles and the image has a transparent front layer. One
ray per layer-covered pixel (one per `tracedTranslucencyDownsample` block a side) goes from
the eye to just short of opaque depth; radiance, throughput and background are accumulated over
images (reflections' history length and clamp); the lit image is multiplied by throughput with
radiance laid over. Raster draws of transparents are left out (particles still drawn); until kernels
compile, or with no front layer, raster draws them. A hit's material = constants of its placement's
surface; its light = surface atlas's where the placement has imprints, plus sky light irradiance on a
translucent surface's diffuse colour.

```js
const g = material.graph('surface')
g.output('baseColor', g.constant(0.05, 0.08, 0.1))
g.output('opacity', g.constant(0)) // pure water; 1 shows the base material alone (foam)
g.output('scatteringCoefficients', g.constant(0.0003, 0.0004, 0.0006)) // per centimetre
g.output('absorptionCoefficients', g.constant(0.0004, 0.00015, 0.0001))
g.output('phaseG', g.constant(0.2))
g.output('colorScaleBehindWater', g.constant(1, 1, 1))
g.output('roughness', g.constant(0.05))
const water = material.meshStandard({ graph: g }) // wired to a water output: drawn as the water
```

Settings are reference, each also a `createWorld` option, held over the
quality preset, changeable from the next frame
(`packages/sdk-core/src/contracts/thinWaterOptions.ts`); an unaccepted value is refused.
Distances in metres (reference: centimetres):

| Field                                          | Meaning                                                                                                                                                                                                                                                                     | Default          |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `thinWater`                                    | Water drawn, while the `water` module runs                                                                                                                                                                                                                                  | `true`           |
| `thinWaterReflection`                          | `'enabled'` (front-layer trace), `'disabled'`, `'captures'` (captures + sky), `'screenSpace'` (screen march + captures, no scene ray)                                                                                                                                       | `'enabled'`      |
| `thinWaterReflectionDownsample`                | Reflection trace downsample per side (1 or 2)                                                                                                                                                                                                                               | `1`              |
| `thinWaterReflectionCheckerboard`              | With downsample 2, 2x1-pixel blocks                                                                                                                                                                                                                                         | `false`          |
| `thinWaterReflectionReconstruction`            | Pixel rebuilds reflection from neighbouring rays                                                                                                                                                                                                                            | `false`          |
| `thinWaterReflectionDenoising`                 | Temporal + bilateral reflection denoising                                                                                                                                                                                                                                   | `false`          |
| `thinWaterReflectionTemporal`                  | Temporal denoising of `'screenSpace'`                                                                                                                                                                                                                                       | `true`           |
| `thinWaterUnderwaterFogWhenCameraIsAboveWater` | Height fog also on the scene seen through water, camera above water                                                                                                                                                                                                         | `false`          |
| `thinWaterUnderwaterTest`                      | Camera tested against water bodies each image (possibly in the water: clouds also composed into the scene seen through water; under water: sky, fog and clouds composed before the water)                                                                                   | `true`           |
| `thinWaterUnderwaterTraceDistance`             | Metres of the sphere swept up from the camera to find nearby bodies                                                                                                                                                                                                         | `1`              |
| `thinWaterUnderwaterPreciseTraceDistance`      | Metres of the sphere at the camera verifying overlap once under a body's surface                                                                                                                                                                                            | `0.1`            |
| `thinWaterTiledComposite`                      | Reflection composite draws only the 8x8 tiles holding water                                                                                                                                                                                                                 | `true`           |
| `thinWaterTiledSceneColorCopy`                 | Every pass of the water writes those tiles only, the scene read with no copy; copied whole without the depth prepass, at downsample 2, with the fog over the surfaces behind the water, for a camera the surface may cross, or for water over more than a fifth of the view | `true`           |
| `thinWaterWaveOps`                             | Tiles listed with subgroup ops where granted                                                                                                                                                                                                                                | `true`           |
| `thinWaterDepthPrepass`                        | Water depth drawn first (tiles, refraction mask need it); off, still drawn where fog or haze lies behind water                                                                                                                                                              | `true`           |
| `thinWaterVelocityOutputPass`                  | Velocity written: `'depthPrepass'` (after depth), `'basePass'` (with shading), `'none'`                                                                                                                                                                                     | `'depthPrepass'` |
| `thinWaterSteadyBed`                           | Steady, unbroken edges of the bed seen through water in an image drawn below the display's size; costs GPU time there, nothing at full size                                                                                                                                 | `false`          |
| `thinWaterShadersSupportFieldShadow`           | Programs may keep sun apart; decided when the world opens (a later write is refused by name)                                                                                                                                                                                | `true`           |
| `thinWaterFieldShadow`                         | Sun kept apart, shadowed by the classic distance-field cascade (`shadowVirtualEnable` off): traced on water depth, upsampled over water tiles, multiplied into the sun before composite (needs setting above); no target without it                                         | `true`           |
| `thinWaterShadersSupportPagedShadowFiltering`  | Programs hold the full sun-shadow trace; decided when the world opens (a later write is refused by name)                                                                                                                                                                    | `false`          |
| `thinWaterPagedShadowFiltering`                | Sun shadow = full projection opaque surfaces get: shading reads sun unshadowed (`shadowSkipSun`), shadow maps projected onto water over water tiles, separated sun multiplied by that share before composite (needs setting above, `thinWaterDepthPrepass`)                 | `false`          |
| `thinWaterCloudShadow`                         | Clouds shade the sun lighting the volume                                                                                                                                                                                                                                    | `false`          |
| `thinWaterRefractionDownsample`                | Refracted scene copy downsample per side (1 or 2)                                                                                                                                                                                                                           | `1`              |
| `thinWaterRefractionReads`                     | Most places the bent ray is looked for at under the surface, 1 to 64; quality levels write it                                                                                                                                                                               | `12`             |
| `thinWaterRefractionStride`                    | Pixels between two of those places, in a view 1080 pixels high, 1 to 120; quality levels write it                                                                                                                                                                           | `6`              |
| `thinWaterRefractionCulling`                   | Skip refraction where it shows little (three cullings below)                                                                                                                                                                                                                | `false`          |
| `thinWaterRefractionDistanceCulling`           | Skip refraction past this distance (m), from the near plane in an orthographic view; 0 none                                                                                                                                                                                 | `0`              |
| `thinWaterRefractionDistanceCullingFadeRange`  | Fade-out range before it (m)                                                                                                                                                                                                                                                | `4`              |
| `thinWaterRefractionFresnelCulling`            | Skip refraction above this Fresnel reflectance; 0 none                                                                                                                                                                                                                      | `0`              |
| `thinWaterRefractionFresnelCullingFadeRange`   | Fade-out Fresnel range                                                                                                                                                                                                                                                      | `0.2`            |
| `thinWaterRefractionDepthCulling`              | Skip refraction below this water depth (m); 0 none                                                                                                                                                                                                                          | `0`              |
| `thinWaterRefractionDepthCullingFadeRange`     | Fade-out depth range (m)                                                                                                                                                                                                                                                    | `1`              |
| `thinWaterCaustics`                            | Waves gather and spread the sun's light on what lies under the water                                                                                                                                                                                                        | `false`          |
| `thinWaterCausticsDepth`                       | Water depth where that pattern has faded out (m); 0 none                                                                                                                                                                                                                    | `12`             |
| `thinWaterRipples`                             | Fine ripples slide over the thin water, waves or none; caustics follow                                                                                                                                                                                                      | `false`          |
| `thinWaterRipplesStrength`                     | Root mean square of the ripples' slope, 0 to 1                                                                                                                                                                                                                              | `0.1`            |
| `thinWaterRipplesScale`                        | Width of the ripples' tile (m), 0.1 to 1000; the longest is a sixth                                                                                                                                                                                                         | `5`              |
| `thinWaterRipplesSpeed`                        | Speed of the ripples (m/s); 0 holds them still                                                                                                                                                                                                                              | `0.25`           |

Each image the camera is tested against the water bodies: a mesh with a thin water material
is a body, a volume under its box's footprint, from its bottom (`depth` metres under the surface at
rest, or the box's bottom when deeper) to its surface at rest plus the crest of its `mesh.waves`.
Only bodies with an underwater material (`mesh.waterBody.underwaterPostProcess`, true by default)
count; bodies with waves first, then higher `mesh.waterBody.overlapPriority` (0 by default). A
camera under the surface at its point (waves included), or within 10 cm across and a crest (10 cm at
least) of the nearest surface, is under water; one within the crest and the near plane's corner
distance of the surface at rest may intersect it. A camera that may intersect has clouds also
composed into the scene copy seen through the water; a camera under
water has sky, fog, clouds and translucent layers composed before the water, and no fog on the copy
behind it. No body: nothing changes.

```js
mesh.waterBody = { underwaterPostProcess: true, overlapPriority: 1, depth: 30 } // a lake 30 m deep
```

An exclusion volume (`object.waterExclusion()`; reference water body exclusion volume) takes bodies
out of this test where the camera stands in it: a unit cube centred on the node, scaled and turned
with it; an excluded body is skipped (no underwater material, no clouds, fog or sky before it).
`mode` is `'allExceptListed'` by default (every body the volume overlaps but those in `bodies`;
every one when `bodies` is empty) or `'onlyListed'` (the listed bodies the volume overlaps);
`bodies` holds the meshes carrying the bodies. A volume is a node: it moves, nests, is copied
(`object.clone`) and saved (`scene.toJSON`: bodies by rank in the saved tree, a node a model's file carries by the model and its name, a node outside the tree kept in its place as a node in no scene; a mesh's `waterBody` is saved and copied too). No volume: nothing
changes. The surface is cut too: inside a volume that excludes its body, neither the water's
colour nor its depth is drawn, in the water pass and in the transparents' front pass (a program variant, compiled only for a world that holds a volume; the
volumes sit in a small table written when one moves or changes, and the programs are built again, off the frame, when the first volume appears or the last goes). Not carried: the collision, the
physics holding one global water plane with nothing per body to cut.

```js
const hold = object.waterExclusion() // a dry hold in the lake: every body it overlaps is excluded
hold.scale.set(4, 3, 8)
hold.position.set(0, 9, 0)
scene.add(hold)
const only = object.waterExclusion('onlyListed', [lakeMesh]) // excludes the lake alone
```

Water writes velocity: covered texels get camera motion at water depth and their
visibility identifiers are cleared. `screenSpace` = screen march alone (full resolution, no scene ray,
no far screen trace, no reconstruction or spatial filter), `captures` = captures + sky, `disabled` =
no reflection.

```js
const world = createWorld('viewer', { thinWaterRefractionDownsample: 2 }) // a coarser copy of the scene
world.thinWater = { thinWaterReflection: 'captures' } // no ray: the captures and the sky, from the next frame
world.thinWater = {
  thinWaterRefractionCulling: true,
  thinWaterRefractionDistanceCulling: 200,
}
world.thinWater = { thinWaterReflection: null } // given back its default
world.thinWater = { thinWaterUnderwaterTraceDistance: 3 } // finds the water bodies up to 3 m from the camera
world.thinWater = { thinWaterUnderwaterTest: false } // the camera is never in the water
```

Explorer takes the same by field (`explorer.setThinWater('thinWaterReflection',
'captures')`); agent: `trillion3d_set_thin_water`.
