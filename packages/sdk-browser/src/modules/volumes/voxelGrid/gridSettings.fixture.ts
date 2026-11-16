import type { GridSettings } from './gridPlan.ts'

/** The plan's settings the grids' tests share. */
export const GRID_SETTINGS: GridSettings = {
  maxTraceDistance: 30000,
  downsampleFactor: 1,
  minimumVoxelSizeInFrustum: 0.1,
  minimumVoxelSizeOutsideFrustum: 100,
  bottomLevelGridResolution: 4,
  indirectionGrid: true,
  indirectionGridResolution: 4,
  frustumGridShadingRate: 4,
  orthoGrid: true,
  orthoGridShadingRate: 4,
  frustumGridDepthSliceCount: 512,
  farPlaneAutoTransition: true,
}
