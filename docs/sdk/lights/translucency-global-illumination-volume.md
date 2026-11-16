# Translucency global illumination volume

See-through surfaces read indirect light from a view-fitted grid of cells with log-spaced depth
slices, traced each image (distance field, surface atlas, probe cache), filtered, blended with
the previous image. Needs the view probes' levels that cast probes; below them, or off, a
surface takes the sky light irradiance alone. Settings
(`packages/sdk-core/src/contracts/translucentBounceOptions.ts`), distances in metres:

| Setting | Meaning | Default |
| - | - | - |
| `translucentBounce` | Volume is made | `true` |
| `translucentBounceTraceFromVolume` | Cells march the distance field first | `true` |
| `translucentBounceHardwareRayTracing` | With march on, cast through scene triangles | `true` |
| `translucentBounceProbeCache` | Cells read the probe cache | `true` |
| `translucentBounceProbeCacheClipmapBias` | Cascades coarser than the covering one | `3` |
| `translucentBounceGridPixelSize` | Pixels a cell side | `32` |
| `translucentBounceGridDistributionLogZScale` | Per metre, log scale | `1` |
| `translucentBounceGridDistributionLogZOffset` | Log offset | `1` |
| `translucentBounceGridDistributionZScale` | Slices per depth doubling | `4` |
| `translucentBounceEndDistance` | Depth of last slice | `80` |
| `translucentBounceTracingResolution` | Cones a cell side | `3` |
| `translucentBounceMaxRayIntensity` | Brightest cone, exposure units | `20` |
| `translucentBounceGridCenterOffsetFromDepthBuffer` | Cells a point behind depth is held in front; <0 none | `0.5` |
| `translucentBounceOffsetThresholdToAcceptDepthBufferOffset` | Cells; nearest behind depth moved forward from | `1` |
| `translucentBounceSpatialFilter` | Filter along three axes | `true` |
| `translucentBounceSpatialFilterSampleCount` | Cells either side | `3` |
| `translucentBounceSpatialFilterStandardDeviation` | Cells, Gaussian | `5` |
| `translucentBounceTemporalReprojection` | Blend with previous image | `true` |
| `translucentBounceTemporalJitter` | Turn trace point and directions per image | `true` |
| `translucentBounceTemporalHistoryWeight` | History share kept | `0.9` |
| `translucentBounceTemporalMaxRayDirections` | Turns before directions repeat | `8` |

```js
const world = createWorld('viewer', { translucentBounceGridPixelSize: 16 }) // finer cells
world.translucentBounce = { translucentBounceEndDistance: 150 } // a deeper grid, from the next frame
world.translucentBounce = { translucentBounceTemporalHistoryWeight: null } // given back to its default
world.translucentBounce = { translucentBounceHardwareRayTracing: false } // keep marching the distance field
world.translucentBounce = { translucentBounce: false } // off: no pass, no texture
```

Explorer: `explorer.setTranslucentBounce('translucentBounceEndDistance', 120)`; agent:
`trillion3d_set_translucent_bounce`.
