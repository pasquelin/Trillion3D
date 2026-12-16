# Settings: samples, bounces, tiles, noise-driven sampling and progress

Part of [Path tracer and its denoiser](../path-tracer-and-its-denoiser.md).

| Setting                                   | Default | Meaning                                                                                                                                            |
| ----------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pathTracingPixelSamples`                 | `2048`  | samples before accumulation stops                                                                                                                  |
| `pathTracingBounceLimit`                  | `32`    | bounces                                                                                                                                            |
| `pathTracingPackDepth`                    | `6`     | last bounce whose live paths are packed (under 1 or past the last: every bounce), as `createScene({ pathTracing: true, pathTracingPackDepth: 3 })` |
| `pathTracingGpuDrivenDispatch`            | `false` | dispatch each bounce over exactly the live paths                                                                                                   |
| `pathTracingTileSize`                     | `2048`  | tracing tile side, pixels                                                                                                                          |
| `pathTracingUnstableFeatures`             | `false` | rare modes; adaptive sampling needs it                                                                                                             |
| `pathTracingNoiseDrivenSampling`          | `false` | stop pixels whose error is under the threshold                                                                                                     |
| `pathTracingNoiseDrivenSamplingTolerance` | `0.001` | that error                                                                                                                                         |
| `pathTracingNoiseDrivenSamplingView`      | `0`     | `1` active pixels, `2` sample counts, `3` to `7` error mips                                                                                        |
| `pathTracingProgressBar`                  | `true`  | sample bar                                                                                                                                         |
| `pathTracingSweepMode`                    | `false` | path tracer right of the cursor only                                                                                                               |

```js
// A path-traced view of 256 samples, 8 bounces, adaptive sampling on.
const world = createWorld('viewer', {
  pathTracing: true,
  pathTracingPixelSamples: 256,
  pathTracingBounceLimit: 8,
  pathTracingUnstableFeatures: true,
  pathTracingNoiseDrivenSampling: true,
  // Sample the lights alone (no material samples), the camera seeing every light.
  pathTracingSampleWeighting: 1,
  pathTracingShownLights: 1,
})
```
