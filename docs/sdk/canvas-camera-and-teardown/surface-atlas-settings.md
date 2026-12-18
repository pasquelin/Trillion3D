# Surface atlas settings

`world.surfaceAtlas` (also a `createWorld` option): atlas of captured surfaces of meshes' imprints.
Defaults = view probes' level `ultra` row (`cinematic` same); level `high` has another row
(`SURFACE_ATLAS_LEVEL_ROWS`); a named setting overrides. Lengths in cm.

## Atlas and imprints

- `surfaceAtlasSize` (`4096`, texels a side, pages of 128), `surfaceAtlasResolution` (`1`, from
  0.5: factor on pages a side, held 1 to 64, and on imprint resolutions).
- Imprint resolution: `surfaceAtlasImprintTexelDensityScale` (`100`), `surfaceAtlasImprintMaxTexelDensity`
  (`0.2`), `surfaceAtlasImprintMaxResolution` (`512`, up to 2048), `surfaceAtlasImprintMinResolution`
  (`2`), `surfaceAtlasOrthographicImprintMinResolution` (`1`; `0` takes the plain one),
  `surfaceAtlasSceneDetail` (`1`, 0.125 to 8: divides the least resolution),
  `surfaceAtlasImprintCaptureMargin` (`0`: added to the longest of a reflected ray and the world field's outermost clipmap
  half side, past which an imprint is not kept).
- `surfaceAtlasMeshImprintsMinSize` (`10`: largest face area must exceed its square, a fifth if
  emissive), `surfaceAtlasMeshImprintsCullFaces` (`true`).
- `runtimeMeshImprints` (`true`): a run-time mesh with no compiler imprints gets six axis-aligned 5 cm
  imprints from its bounds, 5 cm thick; off: only the screen sees it in a reflection leaving the
  screen.

## What an image does

- `surfaceAtlasImprintCapturesPerFrame` (`300`, nearest first; `0` stops captures),
  `surfaceAtlasRemovesPerFrame` (`512`).
- `surfaceAtlasGpuDrivenUpdate` (`false`, work in progress): a GPU pass lists meshes to give imprints
  and take them from, read back a few images late.
- `surfaceAtlasImprintCaptureFactor` (`64`), `surfaceAtlasImprintCaptureRefreshFraction` (`0.125`),
  `surfaceAtlasImprintCaptureEnableInvalidation` (`true`), `surfaceAtlasNumFramesToKeepUnusedPages`
  (`256`).
- `surfaceAtlasCompress` (`1`): `1` and `2` keep albedo, normal, emission in BC7, BC5, BC6H where
  the device has `texture-compression-bc` (a quarter of the memory), uncompressed elsewhere; `1`
  would compress by writing through another format's view, impossible in WebGPU, so it takes `2`'s
  block copy, same result; `0` never.
- `surfaceAtlasAllowImprintSharing` (`true`), `surfaceAtlasAllowImprintDownsampleFromSelf` (`true`),
  `surfaceAtlasCaptureLodScaleFactor` (`1`), `surfaceAtlasResampleLighting` (`true`),
  `surfaceAtlasDilationMode` (`0`: 1 two-sided meshes, 2 all).
- `surfaceAtlasDiffuseColorBoost` (`1`, up to `4`), `surfaceAtlasFastCameraMode` (`false`: lower
  density, half the greatest resolution, twice the captures).
- Feedback asking for finer pages, told only by a ray that reads the finest pages (a reflected ray):
  `surfaceAtlasFeedback` (`true`), `surfaceAtlasFeedbackTileSize` (`16`, raised to a power of two),
  `surfaceAtlasFeedbackMinPageHits` (`1`), `surfaceAtlasFeedbackUniqueElements` (`1024`),
  `surfaceAtlasFeedbackHiResLevelBias` (`1`: levels added to the one the ray's cone calls for).

## Lighting of the imprints' texels

- `surfaceAtlasDirectLightingUpdateFactor` (`32`), `surfaceAtlasRadiosityUpdateFactor` (`64`):
  atlas texels over texels lit per image.
- `surfaceAtlasLightingUpdateSpeed` (`1`, 0.5 to 16): divides both.
- `surfaceAtlasLightingQuality` (`1`, 0.5 to 6): multiplies radiosity hemisphere by its square
  root; from 6, halves probe spacing.
- `surfaceAtlasLightingForceFullUpdate` (`false`); `surfaceAtlasFreezeUpdateFrame` (`0`; other
  numbers stop the update clock).
- `surfaceAtlasLightingMaxDistanceFromFrustumToPrioritize` (`500`, `-1` never): pages within that distance of the frustum are lit twice as soon.
- `surfaceAtlasLightingFeedback` (`true`): a page read at finest level in the last two images is
  lit at update speed 4 (needs acceleration structures and direct-lighting ray tracing).

### Direct lighting

- `surfaceAtlasDirectLighting` (`true`), `surfaceAtlasDirectLightingMaxLightsPerTile` (`8`, up to
  32, power of two), `surfaceAtlasDirectLightingBatchShadows` (`2`, 0 to 2),
  `surfaceAtlasDirectLightingGlobalSdfShadowRayBias` (`1` voxel),
  `surfaceAtlasDirectLightingCloudTransmittance` (`true`).
- `surfaceAtlasDirectLightingHardwareRayTracing` (`true`; `false` keeps the distance-field ray):
  shadows traced through the triangles, one ray per texel a light mask leaves open. Then
  `…ShadowRayBias` (`1` cm), `…EndBias` (`1` cm), `…AdaptiveShadowTracing` (`true`),
  `…ForceTwoSided` (`false`).
- `surfaceAtlasDirectLightingStochastic` (`false`, experimental):
  `surfaceAtlasDirectLightingStochasticSamplePerTexel` (`1`, up to 4, 3 taken as 4) lights picked
  per texel with chance proportional to `log2(1 + luminance)`;
  `surfaceAtlasDirectLightingStochasticMinWeight` (`0.001`); `…StochasticTemporal` (`true`),
  `…StochasticTemporalMaxFramesAccumulated` (`12`), `…StochasticTemporalNeighborhoodClampScale`
  (`2`). Example: `{ surfaceAtlasDirectLightingStochastic: true,
surfaceAtlasDirectLightingStochasticSamplePerTexel: 2 }`.
- `surfaceAtlasHardwareRayTracingMaxIterations` (`8192` triangles a ray tests; stopped = blocked).

### Radiosity

- `surfaceAtlasRadiosity` (`true`), `surfaceAtlasRadiosityProbeSpacing` (`4`, texels, power of two up
  to 8), `surfaceAtlasRadiosityHemisphereProbeResolution` (`4`, up to 16).
- `surfaceAtlasRadiositySpatialFilterProbes` (`true`) with `…KernelSize` (`1`: 0 none, 1 four
  neighbours, 2 thirteen); `surfaceAtlasRadiosityProbePlaneWeighting` (`true`) with `…DepthScale`
  (`-100`); `surfaceAtlasRadiosityMaxRayIntensity` (`40`, times exposure).
- Distance-field rays: `surfaceAtlasRadiosityDistanceFieldSurfaceBias` (`10` cm),
  `…SurfaceSlopeBias` (`5` cm).
- `surfaceAtlasRadiosityHardwareRayTracing` (`true`; needs acceleration structures and a cut with no
  world DAG cell): triangle rays from `…HardwareRayTracingNormalBias` (`0.1` cm) and
  `…HardwareRayTracingBias` (`0.1` cm); hit imprints read with
  `surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias` (`10` cm); no light from a hit under
  `surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas` (`10` cm) or on a one-sided
  back; stopped trace is black, miss is sky.
- `surfaceAtlasHardwareRayTracingAvoidSelfIntersections` (`3`: 0 culls back faces, 1 retraces past a
  near hit, 2 and 3 pass near hits), `surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance`
  (`5` cm), `…SkipTwoSidedHitDistance` (`1` cm).
- `atlasTraceSkipSky` (`true`): sky-material primitives (compiler `sky` property) are left out of
  every triangle ray except the path tracer's.
- `surfaceAtlasRadiosityTemporal` (`true`), `…MaxFramesAccumulated` (`4`), `…FixedJitterIndex`
  (`-1`: jitter moves).

## Reading and writing

An imprint read returns albedo over π times direct and indirect light and the environment's irradiance
at its normal (an ambient, a sky over a ground), plus emission. Limit: the
capture's raster is not plugged in yet, so imprints hold no surface to light. A write names changed
settings, `null` restores a default; a value of another kind is refused by name. A change to atlas
pages, compression, sharing or downsampling empties the atlas.

```js
const world = createWorld('viewer', { surfaceAtlasSize: 2048 }) // a smaller atlas, in less memory
world.surfaceAtlas = { surfaceAtlasImprintCapturesPerFrame: 150 } // half the captures of an image
world.surfaceAtlas = { surfaceAtlasFeedback: false } // only the coarsest level of each imprint is kept
world.surfaceAtlas = { surfaceAtlasGpuDrivenUpdate: true } // a GPU pass lists the meshes to give imprints and to take them from, read back a few images late
world.surfaceAtlas = { surfaceAtlasCompress: 0 } // the colour layers stay plain: four times the memory, no block loss
world.surfaceAtlas = { atlasTraceSkipSky: false } // the rays meet a sky dome too
world.surfaceAtlas = { surfaceAtlasSize: null, surfaceAtlasImprintCapturesPerFrame: null } // back to the defaults
```

## Ray tracing switch

`rayTracingAllowed` (`true`): `false` makes these read `false`, so each marches distance fields:

- `reflectionHardwareRayTracing`, `viewProbeHardwareRayTracing`,
  `viewProbeCacheHardwareRayTracing`, `viewProbeNearOcclusionHardwareRayTracing`,
  `surfaceAtlasDirectLightingHardwareRayTracing`, `surfaceAtlasRadiosityHardwareRayTracing`,
  `translucentBounceHardwareRayTracing`, `densityVolumesHardwareRayTracing`,
  `visualizeHardwareRayTracing`, `sampledLightsHardwareRayTracing`.

Written by `world.rayTracing`, session `setRayTracing` or tool `trillion3d_set_ray_tracing`.

```ts
world.rayTracing = { rayTracingAllowed: false } // every feature traces the distance fields, as a project with ray tracing off
world.rayTracing = { rayTracingAllowed: null } // back to the default: each feature follows its own setting
```
