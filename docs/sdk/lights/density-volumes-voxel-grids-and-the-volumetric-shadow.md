# Density volumes: voxel grids and the volumetric shadow map

The volumes are the `volumes` module ([Modules](../modules.md)), on by default: a world's
`world.modules.set('volumes', false)` draws none of its sessions' volumes and gives back what the
GPU held of them; their code is never fetched by a world off from its start — once fetched, it
stays loaded in the page and draws nothing while the module is off.
`world.densityVolumeRendering` holds the settings. Volumes can be shadowed through voxel grids:
a frustum grid and an axis-aligned one over the volumes' bounds, each a top level of cells holding
bottom-level voxels (`densityVolumesBottomLevelGridResolution`, 1 to 4, 4; indirection grid
`densityVolumesIndirectionGridResolution` 4, while `densityVolumesIndirectionGrid` is on).
`densityVolumesMajorantGrid` (on) holds each top cell's greatest extinction;
`densityVolumesMajorantGridMax` (off) adds the chain down to one cell;
`densityVolumesTopLevelBitmask` (off) marks occupied cells. Shadow = list of samples a texel
(`densityVolumesShadowsMaxSampleCount` 8, within `densityVolumesShadowsRelativeErrorThreshold`
0.05 and `...AbsoluteErrorThreshold` 0, compressed while `densityVolumesShadowsUseAdaptiveVolumeShadowCompression`
is on). `densityVolumesShadowsPipeline`: 0 (default) shades live; 1 builds the grids. Sparse
voxels (`densityVolumesSparseVoxel`, off, with `...GenerationMipBias`, `...PerTileCulling`,
`...Refinement`) are coarse-level cells where a volume has density.

`densityVolumesShadowsType`: 1 (default) beer map (first and last place with extinction per
texel and transmittance at both); 0 adaptive volumetric shadow map (up to
`densityVolumesShadowsMaxSampleCount` samples a texel, each volume's list combined with those
before it, compressed in two levels), read by the lit passes instead. A resolution too big for the
device's storage buffer is halved. `densityVolumesHardwareRayTracing` (off), with
`densityVolumesPreshading` on, makes the march visit only the sparse voxels' spans a ray meets
(`...SparseVoxelGenerationMipBias`, `...SparseVoxelRefinement`; box hierarchy walked front to back by
a compute pass).

```js
world.densityVolumeRendering = {
  densityVolumesShadows: true,
  densityVolumesShadowsType: 0, // adaptive volumetric shadow map
  densityVolumesPreshading: true,
  densityVolumesHardwareRayTracing: true, // march only the voxels the ray meets
  densityVolumesSparseVoxelRefinement: true,
}
```

```js
world.densityVolumeRendering = {
  densityVolumesShadows: true,
  densityVolumesShadowsPipeline: 1,
  densityVolumesFrustumGridShadingRate: 2, // voxels two pixels wide in the view
  densityVolumesMinimumVoxelSizeInFrustum: 0.05, // metres
  densityVolumesShadowsMaxSampleCount: 16,
}
```

Pipeline 1 builds the grids in every image's shadows phase. Volumes are rasterized: each top cell a
volume's box meets gets the voxel its distance and `densityVolumesShadowsShadingRate` (1 pixel
in view, `...ShadowsOutOfFrustumShadingRate` 2 out of it) ask. Bottom-level and indirection cells come
from pools: `densityVolumesOrthoGridMaxBottomLevelMemoryInMegabytes` (128),
`...FrustumGridMaxBottomLevelMemoryInMegabytes` (128; shadows do not build the frustum grid). A bottom
region of near-constant extinction (relative error under
`densityVolumesBottomLevelGridHomogeneousAggregationThreshold` 0.001 and under four empty
voxels) is one voxel while `densityVolumesBottomLevelGridHomogeneousAggregation` is on
(default). A full pool leaves cells empty; a three-voxel bottom level takes two (Morton order).
`densityVolumesShadowsLightDirectional`, `...Point`, `...Spot`, `...Rect` (all on) select which
light kinds cast a volumetric shadow; each light's map is the beer map, or the adaptive one with
`densityVolumesShadowsType` 0.

`densityVolumesDebug` (0, off) shows the transmittance through the grids (opacity in alpha, the
way's gathered data in colour):

- 1 walks the ortho and frustum grids cell by cell;
- 2 to 5 follow the ray by samples (voxel steps, cell majorant per step, greatest grid majorant,
  majorant-grid cells in turn);
- 6 to 9 random-walk tracking (spectral weighted delta, ratio, spectral ratio, majorant-grid cells in
  turn by delta tracking), one walk a pixel; noisy, accumulated by the temporal pass.

`world.diagnostic.mode` values `'density-volumes-dda-marching'`, `'...-sample-marching'`,
`'...-sample-majorant'`, `'...-sample-max-majorant'`, `'...-sample-majorant-dda'`,
`'...-delta-tracking'`, `'...-ratio-tracking'`, `'...-spectral-ratio-tracking'`,
`'...-tracking-majorant-dda'` are modes 1 to 9.

```js
// The shadows traced through the grids, and the grids seen by the walk of a ray through the majorant grid, cell by cell.
world.densityVolumeRendering = {
  densityVolumesShadows: true,
  densityVolumesShadowsPipeline: 1,
  densityVolumesOrthoGridMaxBottomLevelMemoryInMegabytes: 256,
  densityVolumesShadowsLightPoint: false, // only the sun casts a volumetric shadow
  densityVolumesBottomLevelGridHomogeneousAggregationThreshold: 0.01,
}
world.diagnostic.mode = 'density-volumes-sample-majorant-dda'
```
