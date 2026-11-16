import type { DensityVolumeField } from '../../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import { DENSITY_VOLUME_GRID_VIEWS } from '../../../../sdk-core/src/diagnostic/views.ts'
import type { FrustumGridSettings } from './voxelGrid/frustumGridBuild.ts'
import type { GridBuildOptions } from './voxelGrid/gridPlan.ts'
import type { OrthoGridSettings } from './voxelGrid/orthoGridBuild.ts'
import { floorPow2 } from '../../../../math/src/scalar/integers.ts'

type Settings = (field: DensityVolumeField) => number

/** The cells along a side of a bottom level, from the setting: held to a power of two (a cell is found by the Morton order of its place, which
 *  a side of three would leave holes in: it takes two). */
const bottomLevelResolutionOf = (settings: Settings) =>
  floorPow2(settings('densityVolumesBottomLevelGridResolution'))

/** The settings the plan of the grids reads (`gridPlan.ts`), the reference's cvars. */
const planOf = (settings: Settings) => ({
  maxTraceDistance: settings('densityVolumesMaxTraceDistance'),
  downsampleFactor: settings('densityVolumesDownsampleFactor'),
  minimumVoxelSizeInFrustum: settings('densityVolumesMinimumVoxelSizeInFrustum'),
  minimumVoxelSizeOutsideFrustum: settings('densityVolumesMinimumVoxelSizeOutsideFrustum'),
  bottomLevelGridResolution: bottomLevelResolutionOf(settings),
  indirectionGrid: !!settings('densityVolumesIndirectionGrid'),
  indirectionGridResolution: settings('densityVolumesIndirectionGridResolution'),
  frustumGridShadingRate: settings('densityVolumesFrustumGridShadingRate'),
  orthoGrid: !!settings('densityVolumesOrthoGrid'),
  orthoGridShadingRate: settings('densityVolumesOrthoGridShadingRate'),
  frustumGridDepthSliceCount: settings('densityVolumesFrustumGridDepthSliceCount'),
  farPlaneAutoTransition: !!settings('densityVolumesFarPlaneAutoTransition'),
})

/** The settings of the ortho grid's build. */
export const orthoSettingsOf = (settings: Settings): OrthoGridSettings => ({
  ...planOf(settings),
  bottomLevelMemoryMegabytes: settings(
    'densityVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
  ),
  homogeneousThreshold: settings('densityVolumesBottomLevelGridHomogeneousAggregation')
    ? settings('densityVolumesBottomLevelGridHomogeneousAggregationThreshold')
    : undefined,
  majorantGrid: !!settings('densityVolumesMajorantGrid'),
  majorantGridMax: !!settings('densityVolumesMajorantGridMax'),
  topLevelBitmask: !!settings('densityVolumesTopLevelBitmask'),
})

/** The settings of the frustum grid's build. */
export const frustumSettingsOf = (settings: Settings): FrustumGridSettings => ({
  ...planOf(settings),
  nearPlaneDistance: settings('densityVolumesFrustumGridNearPlaneDistance'),
  farPlaneDistance: settings('densityVolumesFrustumGridFarPlaneDistance'),
  bottomLevelMemoryMegabytes: settings(
    'densityVolumesFrustumGridMaxBottomLevelMemoryInMegabytes',
  ),
})

/**
 * What the grids are built for in the shadows phase: the shading rates of the shadows in and out of the view, the
 * voxel sized by its distance from the camera, the ortho grid built and the frustum grid not (the reference builds it for the path tracer alone).
 */
export const SHADOW_GRID_BUILD = { orthoGrid: true, frustumGrid: false } as const

export const shadowGridOptionsOf = (settings: Settings): GridBuildOptions => ({
  shadingRateInFrustum: settings('densityVolumesShadowsShadingRate'),
  shadingRateOutOfFrustum: settings('densityVolumesShadowsOutOfFrustumShadingRate'),
  useProjectedPixelSize: true,
})

/** Whether the volumes' shadows are made through the voxel grids (`DensityVolumes::EShadowPipeline::VoxelGrid`). */
export const usesVoxelGrids = (settings: Settings) =>
  settings('densityVolumesShadowsPipeline') === 1

/**
 * The way the image of the volumes is replaced by the transmittance through the grids: the diagnostic view asked (its number is the debug mode's), else
 * the setting (`densityVolumesDebug`). 0 for none; the permutation of the program is the number less one.
 */
export const gridDebugModeOf = (diagnostic: string, settings: Settings) =>
  (DENSITY_VOLUME_GRID_VIEWS as Record<string, number>)[diagnostic] ??
  settings('densityVolumesDebug')
