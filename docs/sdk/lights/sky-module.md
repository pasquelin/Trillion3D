# Sky module

The sky is one module: air, sun, sky light, height fog and clouds of a new world's level, and a
backdrop, each a part. Off by default, then free. `scene.sky` (saved with the scene) or
`world.modules` (page) switches it on; both take `true` (every part default), `false`, or an object
naming parts, each `true`, `false` or its settings. Unnamed parts stay on at default
(`mergeModuleParts`):

```js
world.scene.sky = true // the whole level: air, sun, sky light, height fog, clouds
world.scene.sky = { clouds: false } // all but the clouds
world.scene.sky = { sun: { intensity: 8, rotation: [-30, 90, 0] }, heightFog: true, clouds: false }
world.scene.sky = { heightFog: { baseDensity: 0.004, falloff: 0.03, volumetric: true } }
world.scene.sky = null // no word: the page's, else off

world.modules.set('sky', false) // the page switches it off, over the scene's word
world.modules.set('sky', { sun: { shaftBloom: true } }) // and sets a field, over the scene's
world.modules.clear('sky') // the scene's word is back
world.modules.state('sky') // { enabled, by: 'scene', parts: { sun: { … }, clouds: false, … } }
```

Per field the strongest word wins: editor, page, quality preset (none switches the sky on), scene,
default; a part a stronger word switched off stays off. A part or field the module lacks, or an
out-of-range value, is refused (`INVALID_MODULE_OPTION`, `INVALID_SCENE_ENVIRONMENT`), nothing
changes. The stats overlay is the second module (`world.modules.set('stats', true)`; tabs and panel
are its parts), the physics the third; `world.modules.list()` names them all ([Modules](../modules.md)).

| Part         | What it is                                                                                               | Defaults, the level's                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `atmosphere` | Planet's air ([Atmosphere part](atmosphere-part.md#atmosphere-part)).                                    | Component's: Earth-like.                                                                                                                                                                                                                                                                                                                                                                                                            |
| `sun`        | Directional light, the air's first, with shadows, light shafts, cloud shadow map.                        | `intensity` 6 lux, `useTemperature` on at `temperatureKelvin` 6500, `angle` 0.7357°, `rotation` `[-16.2856, 43.7319, 112.3607]` (pitch, yaw, roll degrees; negative pitch shines down), `shadowDistance` 200 m, `castShadow`, `shadowsAir`, `shadowsClouds`, `shaftOcclusion` on. A `light.directional(...)` you add has the light's defaults (10 lux, disk 0.5357°, shadows to 400 m, no temperature, no shadow on air or clouds). |
| `skyLight`   | Sky light captured from air and clouds.                                                                  | `realTimeCapture` on, `mobility: 'movable'`, `lowerHemisphereIsSolidColor` off.                                                                                                                                                                                                                                                                                                                                                     |
| `heightFog`  | Fog thinning with height ([Height fog part](height-fog-part.md#height-fog-part)); volume = `volumetric`. | `baseDensity` 0.00436 per metre at `baseHeight` −68.5 m.                                                                                                                                                                                                                                                                                                                                                                            |
| `clouds`     | One cloud layer ([Clouds part](clouds-part.md#clouds-part)).                                             | Layer and material defaults. Four sample scales 1 (`viewSamplesScale`, `reflectionSamplesScale`, `shadowSamplesScale`, `reflectionShadowSamplesScale`): a view ray takes 96 samples, a shadow ray 10, capped by sky quality (`cloudViewSamplesMax` 768, `cloudReflectionSamplesMax` 80, `cloudShadowSamplesMax` 80, `cloudReflectionShadowSamplesMax` 24).                                                                          |
| `backdrop`   | A picture of the surroundings drawn at infinity behind every surface, the sky light's sky.               | `intensity` 1, `rotation` 0°, `visible` on; shows nothing until given a `map`.                                                                                                                                                                                                                                                                                                                                                      |

**The backdrop.** `backdrop: { map, intensity, rotation, visible }` shows an equirectangular picture
where no surface is: no mesh, no radius, no parallax, nothing hidden however far, in every view
(orthographic ones and planar reflections included). Its centre lies ahead of a camera not turned
(-z), +x to its right, its top straight up. `map` is any picture
texture: `texture.image`, `.canvas`, `.video`, or `texture.data` in bytes, half floats or floats.
Bytes are a picture's colours, decoded from sRGB, as a material's colour map reads them, whatever
the texture's `colorSpace`; half floats and floats are linear light, past white as it is. A
`texture.data` picture's first row is straight down (its v 0, as on a sphere's dome): one whose
first row is its top sets `flipY`. Prefer `'rgba16f'`: the picture is held in half floats, and
`'rgba32f'` rows are made half floats on the CPU as they go up. `intensity` scales its light,
`rotation` turns it about the up axis (degrees, counter-clockwise seen from above), `visible: false`
hides it and its light while keeping the picture on the device, so showing it again sends nothing.
The sky light reads it: a real-time sky light (the default) captures it as its
sky, the height fog and the clouds over it as the view shows them, its intensity live from the frame
it moves in (the fog and the clouds over it caught up as the next cube lands), and follows its turns,
writes and a video's frames over the frames its capture makes a cube in, the scene's indirect light
converging on, as under a moving sky — and captures nothing while none of it, the fog, the clouds, the
sun nor its place moves, however the camera does; a specified cubemap given no `cubemap` takes it as its cube, the intensity live from the frame it
moves in, its writes and a video's frames made again over the frames as a real-time capture's, the
scene's indirect light converging again on each once its cube shows it whole (a video playing over
the capture's slices: once it stops), and on none once the picture is taken back; a captured scene sees it as the view does, captured again when it takes another picture, never
as it turns, scales or plays (a film, `writeRows`): those show at the next capture. The atmosphere's sky is not drawn behind it; the fog
and the clouds lie over it. `needsUpdate`, `writeRows` and a video's frames show at the next image.
Another picture is shown, and lights, once it is built: the one before stays until then; a picture
still loading asks no image, its load does, however its texture came by it (`texture.image`, a
picture given later, a clone); one that fails is said by name as it fails. A picture refused, or a
`map` disposed, shows nothing and leaves the sky light its own sky, until the picture is written
again. A saved scene stores no
texture: saving one whose backdrop has a `map` is refused (`SCENE_NOT_SAVABLE`), as for a
material's.

```js
const sky = texture.data(halves, 2048, 1024, 'rgba16f') // an HDR picture the page painted
world.scene.sky = {
  atmosphere: false,
  sun: false,
  clouds: false,
  backdrop: { map: sky, rotation: 90 },
}
sky.writeRows(100, 140) // a stroke: those rows go up, the image and the sky light follow
```

The sun's fields:

- light's: `intensity`, `color`, `useTemperature`, `temperatureKelvin`, `angle`, `rotation`,
  `shadowDistance`, `castShadow`, `fieldShadowCascade` (off for the level's sun, on for a
  light's own) at `fieldShadowDistance` 300 m (light's own 512), `shadowsAir`,
  `shadowsFog`, `fogScattering`, `atmosphereSunIndex`, `forwardShadingPriority`,
  `transmittancePerPixel`, `sunDiskTint`;
- light shafts': `shaftOcclusion`, `shaftOcclusionDarkness`, `shaftOcclusionDepthRange`,
  `shaftOverrideDirection`, `shaftBloom`, `shaftBloomScale`, `shaftBloomThreshold`,
  `shaftBloomMaxBrightness`, `shaftBloomTint`;
- cloud shadow map's: `shadowsClouds` (the cloud march reads the sun's opaque shadow map; air's
  first light only; on for the level's sun), `castCloudShadows`,
  `cloudShadowStrength`, `cloudShadowOnAtmosphereStrength`, `cloudShadowOnSurfaceStrength`,
  `cloudShadowDepthBiasKm`, `cloudShadowExtentKm`, `cloudShadowResolutionScale`,
  `cloudShadowRaySamplesScale`, `cloudScatteredLuminanceScale`.

Module lights hang from no scene and are never saved: a scene's directional light competes with the
sun by the air's rule (brightest of each index held). One sky light, the part's: where a scene
holds more, the last shown lights it, others give nothing.

**Cloud ambient occlusion.** Under thick clouds the sky's multiple scattering fades out. The sky
light part asks for it with five fields:

- `cloudAmbientOcclusion` (default `false`: nothing built);
- `cloudAmbientOcclusionStrength` (1, at least 0): how much light clouds block;
- `cloudAmbientOcclusionExtentKm` (150, at least 1): map radius round the camera;
- `cloudAmbientOcclusionMapResolutionScale` (1, at least 0.25): factor on a 512-texel-a-side map;
- `cloudAmbientOcclusionApertureScale` (0.05, 0 to 1): cone round the vertical; 0 sharp, 1 whole
  hemisphere, blurry.

The map is built from above along the planet's vertical; it dims the first light's multiple
scattering wherever the air marches the sky (not the second light's, not surface sky light).

Sky quality settings (no level writes them): `cloudSkyAO` (on: pass switch),
`cloudSkyAOResolutionMax` (2048: largest side), `cloudSkyAOTraceSamples` (10: samples per map ray),
`cloudSkyAOFiltering` (on), `cloudSkyAOSnapKm` (20: km its position snaps to; 0 or less reads as
0.1 m). Made only while a clouds part is followed and the sky light asks. `cloudSkyAODebug` (off)
draws the map over the image (frustum blue, a quad per cloud-holding texel); `cloudShadowMapDebug`
(off) the first light's cloud shadow map (frustum orange, sample count).

```js
world.scene.sky = {
  atmosphere: true,
  sun: { castCloudShadows: true },
  skyLight: { cloudAmbientOcclusion: true, cloudAmbientOcclusionStrength: 0.8 },
  clouds: true,
}
world.skyQuality = { cloudSkyAOResolutionMax: 1024, cloudSkyAOFiltering: false } // a smaller, unfiltered map
world.skyQuality = { cloudSkyAO: false } // the pass off, whatever the sky light asks
world.skyQuality = { cloudSkyAOSnapKm: 5 } // the map's place snapped to 5 km
world.skyQuality = { cloudSkyAODebug: true } // the sky occlusion map drawn over the image
```

`shaftOcclusion` is on for the sun, off for other lights; the same nine fields are a light's.

```js
world.modules.set('sky', {
  sun: {
    shaftOcclusionDarkness: 0.2, // the occluded fog keeps a fifth of its inscattering
    shaftOcclusionDepthRange: 2000, // whatever is nearer than 2 km occludes
    shaftBloom: true,
    shaftBloomTint: [1, 0.9, 0.7], // a warm bloom
  },
})
```

**The presets.** `world.quality.preset`: `smooth`, `balanced`, `fine`, `max`, `cinematic` or `auto`;
a group takes a level of the same names (`world.quality.set(group, level)`). `auto` (default): the
hardware benchmark picks each group's level; a page-named preset or group wins. `max` writes
nothing (setting defaults are reference's fourth level); `cinematic` writes reference fifth-row
values. Page-set values hold over any preset. A group may be bounded instead, `{ min, max }`
(either left out, not both; in the order above, `smooth` the coarsest; in `quality.groups` at
creation too), within which the group follows the preset's level — the benchmark's under `auto` —
as it changes, and writes nothing while that level stands. A level of the page's own replaces the
bounds; `'preset'` gives the group back to the preset, unbounded; `'preset'`, and bounds given to a
group that held a level, clear the values the page gave by hand to the group's settings;
`world.quality.asked(group)` reads what the page asked of it (a level, the bounds or `'preset'`).

```js
world.quality.set('shadows', { min: 'balanced', max: 'fine' })
world.quality.get('shadows') // 'fine' under max or cinematic, 'balanced' under smooth
world.quality.asked('shadows') // { min: 'balanced', max: 'fine' }
```

**The hardware benchmark.** `world.quality.benchmark(options)` runs it, keeps the result in the
origin's local storage (page memory where none) for this GPU adapter, and draws it: preset becomes
`auto`. A world under `auto` draws the result kept for its adapter; with none, it opens at once with
every group at `balanced`, runs the benchmark beside its frames, keeps the result and draws it once
it lands, as any quality change: the image never waits for the measure. A page naming a preset runs
nothing. A result kept for another adapter or older engine is not read. A processor index under 18
with a graphics index above it, which alone takes the shadows away, may be a busy machine's: the
next visit opens as with no result and measures again, and keeps for good what it finds. The
benchmark is a module, on by default ([Modules](../modules.md)):
`world.modules.set('benchmark', false)` never measures the machine — no code fetched, no worker, no work given the device —; `auto`
then draws the result kept for the adapter, else every group at `max`, and
`world.quality.benchmark()` is refused (`MODULE_OFF`). A level found that leaves the lights without
shadows is said on the console. Switched off during a run, the run is refused at once, keeping
nothing; another world of the page waiting on the same measure keeps it going.

Processor tests run in a worker (page refuses it: `cpuIndex` `null`, which no level reads); graphics
tests on the device the world draws with, once its work is done (on a device of their own only where
the world was granted none), each pass submitted alone so the frames drawn beside it wait for one
pass at most. Disposing the world stops a run. Two processor and seven graphics tests (GPU
timestamps), each against the machine whose index is 100, give a processor and a graphics index. A
processor test is timed in short pieces of equal work and read at its fastest: other work on the
machine hardly lowers the index. A browser that rounds its clocks to more than 5 ms gives no
`cpuIndex`. Rounded browser timestamps (100 µs) are detected by their step; graphics work is
multiplied by that step in microseconds (at most 1000). A run ends within 3 s, its code fetched: the
processor tests take 750 ms at most, a graphics probe a third of what is left, the measure the rest
— its work held to what runs three iterations in it, its iterations stopped at the one that would
end past it. A group reads the graphics index against three thresholds; `min` groups read the lower
of the two (no processor index: graphics):

| Group           | Index    | Thresholds of levels 1, 2 and 3 |
| --------------- | -------- | ------------------------------- |
| `viewDistance`  | min      | 18, 42, 105                     |
| `shadows`       | min      | 18, 42, 105                     |
| `effects`       | min      | 18, 42, 105                     |
| `edgeSmoothing` | graphics | 18, 42, 115                     |
| `indirectLight` | graphics | 18, 42, 115                     |
| `imageEffects`  | graphics | 18, 42, 115                     |
| `textures`      | graphics | 18, 42, 115                     |
| `foliage`       | graphics | 18, 42, 115                     |

Levels 0 to 3 are `smooth` to `max`: the benchmark never chooses `cinematic`. Resolution stays the
page's `renderScale` or `quality.resolution`, else the display-based default. No GPU timestamps, or
a test left unmeasured: no graphics index, every group stays `max`.

`world.quality.hardware` reads the result (`null` before one): `cpuIndex`, `gpuIndex`, `cpuSteps`,
`gpuSteps`, `workScale`, `gpuWorkScale`, `gpuMultiplier`, `groups`. `benchmark` `options`:
`workScale`, whole number 1 to 1000 (10: ten runs per processor test, graphics at ten times base
work; whatever it is, a run ends within 3 s), `cpuMultiplier` and `gpuMultiplier` (1: factors of
the two indices).

```js
const world = createWorld('viewer') // auto: the result kept, else balanced while one run measures
// world.modules.set('benchmark', false) here: the result kept, else max; never a run
const found = await world.quality.benchmark() // measured now, drawn, kept (a low cpuIndex once confirmed)
console.log(found.groups) // { viewDistance: 'fine', edgeSmoothing: 'max', … }
world.quality.preset = 'max' // the page's preset wins
```

Group settings at `max`:

- `viewDistance`: `cutViewDistanceScale` 10.
- `edgeSmoothing`: `antialiasing: 'max'`.
- `shadows`: `shadowDistanceScale` 1, `shadowNearLevels` 10, `shadowOverlapScale` 1,
  `shadowFarField` on, `shadowMaxResolution` 4096, `shadowResolutionLodBiasLocalMoving` 0,
  `shadowRayCountDirectional` and `shadowRayCountLocal` 4, `shadowSamplesPerRayDirectional` and
  `shadowSamplesPerRayLocal` 8, `shadowMaxPoolPages` 8192 (needs a 512 MiB binding; a device
  holding less draws the largest pool that fits), `volumetricFogQuality` `'ultra'`.
- `imageEffects`: `motionBlurQuality` `'veryHigh'`, `bloomQuality` `'highest'`,
  `bloomResolutionShare` 100, `gaussianFastBlurThreshold` 100, depth of field's gather at full
  size with 5 rings and the diaphragm's shape, `depthOfFieldScatterMaxRatio` 0.25,
  `depthOfFieldRecombine` `'high'` with `depthOfFieldRecombineBokeh`,
  `ambientOcclusionHorizonAngles` 4, `lutSize` 64, `colourTableShaper` `'pq'`, `lightShafts` on.
- `indirectLight`: `viewProbes` `'cinematic'`, `reflectionQuality` `'cinematic'`,
  `skyLightIntensityScale` 1.
- `effects`: the atmosphere's eleven settings, the sky and the haze on the surfaces marched.
- `textures`: nothing; no wired setting.
- `foliage`: `foliageDensityScale` and `grassDensityScale` 1,
  written 0, 0.4 and 0.8 by the three levels below `max`. `world.foliage` reads and writes them: the copies of a model's instances
  that scale with the density (`enableDensityScaling`) draw copy `i` where its random number is not
  above `foliageDensityScale` — a new density
  writes those copies' rows again, nothing for the others —; a terrain's grass grows at its
  density times `grassDensityScale`. The view distance's group scales the copies' cull distances.

```js
world.quality.preset = 'fine' // the effects' and shadows' level 2: fewer samples, smaller tables
world.skyQuality = { cloudShadowMap: false, lightShafts: false } // switch two passes off
world.skyQuality = { cloudShadowMap: null } // given back to the preset
```

Settings are re-read each image; a change rebuilds only what it needs (a program, a target size).
`cloudsOn: false` removes clouds from the view, sky light capture and shadow maps;
`cloudShadowMap: false` stops the shadow map passes; a preset writes only the settings its level
names. Sky settings the levels write, besides the atmosphere's eleven (`SKY_PRESET_LEVELS.effects`):

| Preset      | `lightShafts`    | `skyLightIntensityScale` |
| ----------- | ---------------- | ------------------------ |
| `smooth`    | off              | 0.8                      |
| `balanced`  | off              | 1                        |
| `fine`      | on               | 1                        |
| `max`       | the default (on) | 1                        |
| `cinematic` | on               | 1                        |

No quality level writes a cloud setting.

```js
world.skyQuality = { cloudsOn: false } // no clouds in the view, the capture or the shadow maps
world.skyQuality = { cloudsOn: null } // given back to the preset
world.skyQuality = { skyLightIntensityScale: 0.5 } // a dimmer sky light, at once
```

A scene saved before the module (`formatVersion` 2) moves its `atmosphere`, `fog` and sky light
node into the module's parts once, when read; fog keeps its own default numbers; sun and clouds are
off. A scene is saved with its `sky` word (`formatVersion` 3 and after).
