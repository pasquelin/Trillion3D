# Settings: the denoisers

Part of [Path tracer and its denoiser](../path-tracer-and-its-denoiser.md).

| Setting                                         | Default | Meaning                                                                                            |
| ----------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------- |
| `pathTracingDenoiseKind`                        | `true`  | denoise at the last sample                                                                         |
| `pathTracingDenoiseNormalFrame`                 | `0`     | `0` world, `1` camera-space                                                                        |
| `pathTracingNeighbourDenoise`                   | `true`  | spatial stage (edge-aware, guided by albedo, normals, variance)                                    |
| `pathTracingHistoryDenoise`                     | `false` | temporal stage; needs an earlier denoised image                                                    |
| `pathTracingHistoryDenoiseMode`                 | `1`     | `0`, `1` last sample, `2` every image                                                              |
| `pathTracingDenoiseKindVarianceType`            | `1`     | `0` per colour channel, `1` luminance, albedo, normal length                                       |
| `pathTracingDenoiseKindOutputVarianceTexture`   | `false` | always write the variance image                                                                    |
| `pathTracingDenoiseKindRankedLuminanceVariance` | `false` | rank channels before the luminance variance                                                        |
| `pathTracingHistoryDenoiseMotionView`           | `false` | draw the motion                                                                                    |
| `pathTracingHistoryDenoiseSubPixelOffset`       | `true`  | sub-pixel motion                                                                                   |
| `pathTracingHistoryDenoiseSharpness`            | `-1`    | history weight fall-off (`-1` from `DeltaE`)                                                       |
| `pathTracingHistoryDenoiseStep`                 | `1`     | error under which history keeps full weight (`-1` one just-noticeable difference)                  |
| `pathTracingHistoryDenoiseColourGap`            | `5`     | colour difference where history weight is zero                                                     |
| `pathTracingHistoryDenoiseColourGapDetail`      | `2.1`   | per-pixel difference from which history is cut                                                     |
| `pathTracingHistoryDenoiseBlend`                | `1`     | history weight in the average                                                                      |
| `pathTracingHistoryDenoiseInput`                | `0`     | motion from `0` denoised radiance, `1` normals, `2` albedo, `3` raw radiance, else fused variances |
| `pathTracingHistoryDenoiseSubPixelFirstLevel`   | `8`     | coarsest level with a sub-pixel estimate                                                           |
| `pathTracingHistoryDenoiseMotionStep`           | `1`     | `1` subtracts the image's motion against itself                                                    |
| `pathTracingHistoryDenoiseVisualizeWarp`        | `0`     | `1` warped history, `2` with weights                                                               |
| `pathTracingHistoryDenoiseMetrics`              | `2`     | `0` luminance, `1` colour, `2` CIE 2000                                                            |
| `pathTracingHistoryDenoiseVariationWeight`      | `true`  | less history where error varies                                                                    |
| `pathTracingHistoryDenoiseWindowCount`          | `1`     | patches merged (`1` to `16`)                                                                       |

```js
// The temporal denoiser at every image, history cut sooner, the motion drawn.
const world = createWorld('viewer', {
  pathTracing: true,
  pathTracingHistoryDenoise: true,
  pathTracingHistoryDenoiseMode: 2,
  pathTracingHistoryDenoiseColourGap: 2,
  pathTracingHistoryDenoiseMotionView: true,
})
```
