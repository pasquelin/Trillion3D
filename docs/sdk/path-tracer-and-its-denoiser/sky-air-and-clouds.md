# Settings: the traced sky, the air and the clouds

Part of [Path tracer and its denoiser](../path-tracer-and-its-denoiser.md).

| Setting                              | Default | Meaning                                                                                                                                                               |
| ------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pathTracingExactSky`                | `-1`    | `1` paths trace the air as a volume, `0` sky light stands for it, `-1` the view's post process setting (off where none)                                               |
| `pathTracingSkyDepthTableSize`       | `512`   | optical depth table side (held to the device's texture limit)                                                                                                         |
| `pathTracingSkyDepthTableSamples`    | `16384` | samples per texel                                                                                                                                                     |
| `pathTracingSkyGround`               | `false` | camera rays see the ground under the traced air                                                                                                                       |
| `pathTracingClosedFormTransmittance` | `true`  | transmittance from the table; `false` by stepping                                                                                                                     |
| `pathTracingMarchStepLimit`          | `768`   | steps through a volume                                                                                                                                                |
| `pathTracingVolumeSampleWeighting`   | `1`     | lamps and rectangles lighting a volume: `0` by scattering events; `1` by a point drawn on the ray's stretch (equi-angular), events then lighting by suns and sky only |
| `pathTracingExactClouds`             | `true`  | paths march the cloud layer's material (needs traced air and a sky with clouds); `false` clouds stay in the sky light                                                 |
| `pathTracingCloudSkipMapSize`        | `512`   | cloud march bounding map side (`1` to `4096`)                                                                                                                         |
| `pathTracingCloudSkipMapSamples`     | `64`    | samples per texel per image (`1` to `65536`)                                                                                                                          |
| `pathTracingCloudSkipMapView`        | `false` | draw the map instead of the clouds                                                                                                                                    |
| `pathTracingCloudBounceMode`         | `1`     | `0` material's approximation ignored, cutoff applies; `1` material's approximation, cutoff applies; `2` paths alone, cutoff lifted                                    |
| `pathTracingCloudRoughnessLimit`     | `0.05`  | path roughness beyond which clouds are not marched (`0` to `1`)                                                                                                       |

```js
// The air traced as a volume: the paths scatter in it, the planet's ground visible to the camera.
const world = createWorld('viewer', {
  pathTracing: true,
  pathTracingExactSky: 1,
  pathTracingSkyGround: true,
  pathTracingSkyDepthTableSize: 256,
  pathTracingClosedFormTransmittance: false,
})
```

```js
// The lamps lighting the traced air by the density's events alone, no point drawn on the ray toward them.
const world = createWorld('viewer', {
  pathTracing: true,
  pathTracingExactSky: 1,
  pathTracingVolumeSampleWeighting: 0,
})
```

```js
// The clouds of the sky marched by the paths: a finer map, more samples of the material per image, the material's own approximation of multiple scattering, clouds seen down to rough paths.
const world = createWorld('viewer', {
  pathTracing: true,
  pathTracingExactSky: 1,
  pathTracingExactClouds: true,
  pathTracingCloudSkipMapSize: 1024,
  pathTracingCloudSkipMapSamples: 128,
  pathTracingCloudBounceMode: 1,
  pathTracingCloudRoughnessLimit: 0.2,
})
```

```js
// The map that bounds the cloud march drawn in place of the clouds, to judge its resolution.
const world = createWorld('viewer', {
  pathTracing: true,
  pathTracingExactSky: 1,
  pathTracingCloudSkipMapView: true,
})
```
