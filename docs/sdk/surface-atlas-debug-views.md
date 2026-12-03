# Surface atlas: debug views

Tables and boxes over the image, as a diagnostic mode or a setting (`world.surfaceAtlas`); a mode shows its view whatever the setting says.

Their code is downloaded by the first image that asks one of them, with that of the other views drawn over the image that belong to no module: the shadow maps' clipmap statistics, clusters table, shadow casters and clipmap in virtual space, the sorted translucency's figures, the clouds' maps, the light grid, the translucent light volume's table, the world field's page statistics and the two light atlases. A page that asks none downloads none of it. Once one is asked, the image draws on without the view until the code arrives, and a read of the page waits for it. The shadow maps' views of what the projection drew (`paged-shadow-map-shadow-factor` and the others) need no download.

| Mode                                  | Setting                                | Default | What it shows                                                                                                                                                                                                                                                         |
| ------------------------------------- | -------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `surface-atlas-direct-stats`          | `surfaceAtlasLightingStats: 1`         | `0`     | direct update table: tiles per priority bucket (16), `MaxBucket`, `MaxTilesFromMaxBucket`, pages and tiles lit; read back late                                                                                                                                        |
| `surface-atlas-indirect-stats`        | `surfaceAtlasLightingStats: 2`         | `0`     | same for the indirect (radiosity) update                                                                                                                                                                                                                              |
| `surface-atlas-direct-lighting-stats` | `surfaceAtlasLightingStats: 3`         | `0`     | `#Lights`, `Batched Lights`, `Standalone Lights`, `AtlasResolution`, `UpdateAtlasSize`, `MaxUpdateTiles`, `UpdateFactor`, `Method`, `RT Traces` (groups of 64, overestimate), imprints and tiles updated                                                              |
| `surface-atlas-scene-stats`           | `surfaceAtlasSceneStats`               | `false` | `NumPrimitiveGroups`, `NumMeshImprints`, `NumImprints`, `AddOps`, `RemoveOps` (placements that gained or lost mesh imprints; first seven ids)                                                                                                                         |
| `surface-atlas-primitive-groups`      | `surfaceAtlasVisualizePrimitiveGroups` | `false` | white box per placement with mesh imprints (first 1300; 16384 segments)                                                                                                                                                                                               |
| none                                  | `surfaceAtlasViewImprints`             | `false` | green box of each imprint the direct update lights                                                                                                                                                                                                                    |
| none                                  | `surfaceAtlasViewTiles`                | `false` | yellow box of each 8x8 texel tile the direct update lights                                                                                                                                                                                                            |
| none                                  | `surfaceAtlasCursorImprint`            | `false` | imprint under the cursor (`debugPixelX`, `debugPixelY`): red box, purple tile, bottom-left preview of layer `surfaceAtlasCursorImprintLayer` (`3`; 0 to 4: albedo, normal, emission, direct, indirect)                                                                |
| none                                  | `surfaceAtlasRadiosityVisualizeProbes` | `false` | sphere per radiosity probe (every `surfaceAtlasRadiosityProbeSpacing` texels), radius `surfaceAtlasRadiosityVisualizeProbeRadius` (`10` cm); `surfaceAtlasRadiosityVisualizeProbesShowInvalid` (`false`) adds off-surface probes, pink. Needs `surfaceAtlasRadiosity` |

Screen and world probe tables:

| Mode                        | Setting                              | Default | What it shows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------- | ------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `probe-cache-stats`         | `viewProbeCacheStats`                | `false` | `MaxProbesInAtlas`, `ProbesInAtlas`, `Unfilled`, `Refreshing`, `Refused`, `Traced Probes`, `Marked`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `view-probe-gather-debug`   | `viewProbeGatherDebug`               | `false` | `NumViewProbes`, `NumUniformViewProbes`, `NumAdaptiveViewProbes`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `view-probe-tile-stats`     | `viewProbeTileDebugMode`             | `false` | tile counts of `Simple`, `ImportanceSample`, `All` (green, orange, cyan) and total (needs `viewProbeIntegrationTileClassification`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `view-probe-placement`      | `viewProbeGatherDebugProbePlacement` | `0`     | `1` quad per probe (yellow uniform, magenta adaptive), `2` adaptive only, `3` 2 cm cross and 10 cm normal line; max 262144 lines (mode shows `1`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `view-probe-traces`         | `viewProbeGatherVisualizeTraces`     | `false` | rays of the probe nearest the cursor (image middle if none), coloured by radiance; a ray ending within 1 cm is red, 5 cm long. `viewProbeGatherVisualizeTracesFreeze` (`false`) keeps the last rays; `showTracesInText` (`true`), `false` depth-tests lines; `showToneMapped` (`true`), `false` display transfer alone; `debugPixelX`, `debugPixelY` (`-1`, none) display pixels                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `view-probe-history-frames` | none (mode only)                     | -       | in place of the image, raw: images each pixel's history holds over `viewProbeMaxFramesAccumulated`, light's in red, occlusion's in green; blue where the young history's filter stands in (either under 8). The lighting reads the counts in place of the probes' light; the history is left as it is. Where the budget refuses the young history's words, it shows the bounced light                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `reflection-traces`         | `reflectionVisualizeTraces`          | `false` | reflection ray of the pixel under the cursor (`debugPixelX`, `debugPixelY`): line, 2 cm yellow cross at its end, texel, distance and radiance as text; needs traced reflections                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `reflection-stages`         | none (mode only)                     | -       | over the image, raw, each pixel's grid texel by the stage that answered its ray this image: screen red, meshes' fields green, scene (global field or triangles) blue, probe cache cyan, screen past the field white, nothing met (sky or background) yellow, unsettled magenta (`stageViewWgsl.ts`); the stages write the colour in place of the light while it is drawn, so the reflections' histories hold colours a few images after; a texel that cast no ray shows the image                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `reflection-history`        | none (mode only)                     | -       | over the image, raw, each pixel's reflection history as this image's accumulation wrote it: restarted red, mover-marked magenta, handed on (its texel cast no ray) blue, settled green, else grey by its images over the setting's; a pixel with none shows the image (`debugViewWgsl.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `probe-cache-probes`        | `probeCacheVisualize`                | `0`     | sphere per world probe, coloured by irradiance (albedo 0.3; inside a surface red, moved green, adaptive cyan) or radiance; `2` share of rays that left the scene; `probeCacheVisualizeRadiusScale` (`1`), `probeCacheVisualizeClipmapIndex` (`-1`, all; finest 0)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `scene-visualization`       | none (mode only)                     | -       | scene traced from the camera through the world field, replacing the image. `visualizeSceneTraceProbeCache` (`false`) ends the trace where world probes cover the eye and reads their light; `showFineSurface` (`true`) finest page; `showTraceDistanceMin` (`0`, min `0.01`), `showTraceDistanceMax` (`100000`) cm; `showToneMapped` (`true`). `visualizeMode` (`0`) shows the view alone: 1 overview, 3 scene, 4 reflection view, 5 coverage (pink: imprints but none cover; yellow: none), 6 geometry normals, 7 dedicated reflection ray pixels, 8 albedo, 9 normals, 10 emission, 11 imprint weights, 12 direct, 13 indirect, 16/17 images since direct/indirect update, 18/19 last page use, 20 lights per tile, 21 imprint sharing, 24 radiosity images. Orthographic: rays follow the view direction; height fog (`reflectionHeightFog`, `reflectionMinDistanceForFoggingSky`) applies. `visualizeSurfaceAtlasFeedback` (`false`) enables 18/19; `visualizeHardwareRayTracing` (`true`) traces triangles where present; `showCullingMode` (`0`; `1` back, `2` front faces) names the faces rays pass. Example: `{ "visualizeMode": 3, "visualizeHardwareRayTracing": true, "showCullingMode": 1 }` |
| `material-properties`       | none (mode only)                     | -       | text for the cursor pixel (middle if none): `Closure Count`, `Material Mode` (None, Unlit, Physical, Diffuse, Toon, Shadow catcher, Debug view; plus shading model, ` - Legacy Clear Coat` / ` - Legacy Cloth`), `AO`, `TopRoughness`, closure type (`Slab`, `Hair`, `Eye`, `Unlit`), `BasisType` (`Normal`, `Nor+Tan`), normal, `Diffuse`, `F0`, `Specular`, `Roughness`, `Anisotropy`, `Clear coat`, `Fuzz`, `Emissive`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

```js
// The world's probes update table, and the count of the view probes.
const world = createWorld('viewer', {
  viewProbes: 'high',
  viewProbeCacheStats: true,
  viewProbeGatherDebug: true,
})
world.diagnostic.mode = 'view-probe-tile-stats' // or by mode: the integration's tiles
```

## Reflections that read the probe cache

`reflectionProbeCache` (`false`): rough reflections read the view probes' probe cache (`viewProbeCache`, default on) instead of tracing the whole ray. A pixel whose roughness plus noise of width `reflectionProbeCacheRoughnessFadeLength` (`0.05`) passes `reflectionProbeCacheMinRoughness` (`0.2`), with all eight probes covering its point, casts a ray shortened from `reflectionProbeCacheMaxTraceDistance` (`5000` cm) to `reflectionProbeCacheMinTraceDistance` (`1000` cm) at `reflectionProbeCacheMaxRoughness` (`0.35`), clamped to the cache's required distance and the view's longest ray. A ray hitting nothing takes the cache's light and casts no far screen trace; the rays the cache does not shorten, a mirror's among them, keep the far trace. A sharp ray sent whole to the scene's triangles is never shortened, whatever the roughness: its walk is whole. `reflectionProbeCacheStochasticInterpolation` (`true`) reads one probe drawn by weight, `false` weighs all eight; `reflectionProbeCacheReprojectionRadiusScale` (`10`, 1 to 100000) scales each probe's sphere. Run-time.

```js
const world = createWorld('viewer')
world.reflections = { reflectionProbeCache: true } // rough reflections read the cache past a short ray
world.reflections = {
  reflectionProbeCacheMaxTraceDistance: 2000,
  reflectionProbeCacheMinTraceDistance: 500,
} // shorter rays, centimetres
world.reflections = { reflectionProbeCacheStochasticInterpolation: false } // the eight probes, weighed
world.reflections = { reflectionProbeCache: null } // back to the default, off
```

## Translucent surfaces that reflect the scene

A blended, water or transmissive surface that is not the traced front layer (`reflectionFrontLayer`, on by default) reflects, in order: `reflectionTranslucencyProbeCache` (`true`) reads the probe cache where all eight probes cover the point; else the environment through its lobe. Then `reflectionTranslucencyScreenQuality` (`3`, 0 to 4; 0 off, 1 to 4 the same 12-step march) marches the last lit image's depth pyramid (if not cut); a hit, faded at borders and by `saturate(2 - 6.6 * roughness)`, replaces the answer above by its alpha share; weighed by reflectance. With fewer than 23 sampled textures a stage, or a `lightDataPacking` other than `r11g11b10`: the traced front layer where there is one, else the environment. Run-time.

```js
const world = createWorld('viewer')
world.reflections = { reflectionTranslucencyProbeCache: false } // glass and water reflect the environment, then the last image
world.reflections = { reflectionTranslucencyScreenQuality: 3 } // the last image marched over the cache or the environment
world.reflections = { reflectionTranslucencyScreenQuality: null } // back to the default, 0: the cache or the environment alone
```

## Near occlusion through the scene's triangles

`viewProbeNearOcclusionHardwareRayTracing` (`false`) casts the near occlusion and bent normal through the scene's triangles instead of the horizon search, where the scene has acceleration structures: 4 cosine-distributed rays per pixel (8 from `viewProbeQuality` 2, 16 from 6), from its point moved `viewProbeNearOcclusionHardwareRayTracingNormalBias` m (`0.001`) along the normal, up to two pixel tiles of the image width at its depth; the first opaque hit blocks; occlusion is the share left open. `viewProbeNearBounce` is not gathered meanwhile. Run-time.

```js
const world = createWorld('viewer')
world.indirectLight = { viewProbeNearOcclusionHardwareRayTracing: true } // contact shadows from the scene's triangles
world.indirectLight = { viewProbeNearOcclusionHardwareRayTracingNormalBias: 0.002 } // start the rays 2 mm off the surface
world.indirectLight = { viewProbeNearOcclusionHardwareRayTracing: null } // back to the horizon search
```

```js
// The reflection ray of the pixel under the point (640, 360) of the display.
const world = createWorld('viewer', {
  reflectionVisualizeTraces: true,
  debugPixelX: 640,
  debugPixelY: 360,
})
```

```js
// The spheres at the probes of the finest level of the world's probes, twice their usual size.
const world = createWorld('viewer', {
  probeCacheVisualize: 1,
  probeCacheVisualizeRadiusScale: 2,
  probeCacheVisualizeClipmapIndex: 0,
})
```

```js
// The scene traced from the camera, the far field read from the world's probes.
const world = createWorld('viewer', {
  visualizeSceneTraceProbeCache: true,
  showTraceDistanceMax: 20000,
})
world.diagnostic.mode = 'scene-visualization'
```

```js
// The material of the pixel at (640, 360): base colour, metalness, roughness, clear coat, anisotropy, cloth and emission, as text over the image.
const world = createWorld('viewer', { debugPixelX: 640, debugPixelY: 360 })
world.diagnostic.mode = 'material-properties'
```

```js
// The overview of the scene view: the geometry normals, the reflection view and the coverage, side by side (8 would show the albedo alone).
const world = createWorld('viewer', { visualizeMode: 1 })
```

```js
// The rays of the view probe under the cursor, drawn against the depth (hidden behind surfaces), in the radiance through the display's table.
const world = createWorld('viewer', {
  viewProbes: 'high',
  viewProbeGatherVisualizeTraces: true,
  showTracesInText: false,
  debugPixelX: 640,
  debugPixelY: 360,
})
```

```js
// The rays of the view probe under the point (640, 360) of the display, frozen as they are now.
const world = createWorld('viewer', {
  viewProbes: 'high',
  viewProbeGatherVisualizeTraces: true,
  viewProbeGatherVisualizeTracesFreeze: true,
  debugPixelX: 640,
  debugPixelY: 360,
})
```

```js
// The direct light's update table, and the boxes of the placements that have imprints.
const world = createWorld('viewer', {
  surfaceAtlas: { surfaceAtlasLightingStats: 1, surfaceAtlasVisualizePrimitiveGroups: true },
})
world.diagnostic.mode = 'surface-atlas-scene-stats' // or by mode: the counts of the scene
```

```js
// The imprints and tiles the direct light update lights, the imprint under the cursor with its preview of the indirect light.
const world = createWorld('viewer', {
  surfaceAtlas: {
    surfaceAtlasViewImprints: true,
    surfaceAtlasViewTiles: true,
    surfaceAtlasCursorImprint: true,
    surfaceAtlasCursorImprintLayer: 4,
  },
  debugPixelX: 640,
  debugPixelY: 360,
})
```

```js
// The spheres at the radiosity probes of the imprints, 5 centimetres across, the probes on no surface in pink.
const world = createWorld('viewer', {
  surfaceAtlas: {
    surfaceAtlasRadiosityVisualizeProbes: true,
    surfaceAtlasRadiosityVisualizeProbeRadius: 5,
    surfaceAtlasRadiosityVisualizeProbesShowInvalid: true,
  },
})
```
