# Resampled gather of the indirect light

`finalGatherMethod: 'reservoirs'` gathers the indirect light of the opaque surfaces by reservoirs
instead of view probes. One ray a tile of pixels (`resampledGatherDownsampleFactor`, 2 by default) is
cast through the scene's triangles in a uniform direction of the hemisphere and lit by the surface atlas
where it hits. Its hit is kept in a reservoir, then:

1. merged with the reservoirs of the last image round where the surface stood
   (`resampledGatherTemporalResampling`);
2. merged with those round it in space (`resampledGatherSpatialResampling`,
   `resampledGatherSpatialResamplingNumPasses` passes of `resampledGatherSpatialResamplingNumSamples`
   neighbours);
3. upsampled to the pixels (`resampledGatherUpsampleMethod`: `'spiral'`, `'jitteredBilinear'` or
   `'passthrough'`);
4. accumulated over the images (`resampledGatherTemporal`,
   `resampledGatherTemporalMaxFramesAccumulated`);
5. blurred where it is still noisy (`resampledGatherBilateralFilter`).

- Needs the scene traces (`viewProbeSceneTraces` with `viewProbeHardwareRayTracing`, both on by
  default); without them the view probes gather, as they do when the level casts no probes. Rays walk
  the scene's triangles in a compute stage whatever the device's hardware.
- A short-range, full-resolution occlusion (the contact shadows the spatial filtering lacks) is added to
  the gathered light (`resampledGatherNearOcclusion`, on by default; its reach is
  `resampledGatherNearOcclusionMaxScreenTraceFraction` of the screen width, 0.02 by default). It is the
  view probes' occlusion pass, so it follows their switch (`viewProbeNearOcclusion`),
  reduction (`viewProbeNearOcclusionDownsampleFactor`) and strength (`viewProbeOcclusionIntensity`).
- Turning the temporal resampling's reset on (`resampledGatherTemporalResamplingResetHistory`) discards
  the reservoirs of the last image once, at the image it turns on.
- When the reservoirs of the chosen reduction do not fit the device's largest storage buffer (a 4K image
  at the default 2), the reduction is raised until they do.
- Every setting is read again at each image and its default is the reference's.

```js
// Reservoirs gather the indirect light: a ray every third pixel, one spatial pass, validated every eight images to follow a change of the lighting faster, with a wider contact occlusion.
const world = createWorld('viewer', {
  finalGatherMethod: 'reservoirs',
  resampledGatherNearOcclusionMaxScreenTraceFraction: 0.03,
  resampledGatherDownsampleFactor: 3,
  resampledGatherSpatialResamplingNumPasses: 1,
  resampledGatherValidateTemporalReservoirsEveryNFrames: 8,
  resampledGatherUpsampleMethod: 'jitteredBilinear',
})
```
