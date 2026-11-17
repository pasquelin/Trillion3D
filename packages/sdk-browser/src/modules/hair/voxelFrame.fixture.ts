// The volume the voxelization's tests encode (`voxelPass.ts`): its settings and the one macro group
// that voxelizes.
import type { HairVoxelSettings } from './inputs.ts'
import type { HairVoxelFrame } from './voxelPass.ts'

/** A volume of pages of 8 voxels a side, its page index found on the GPU, no opaque surface injected. */
export const settings = {
  worldSize: 0.01,
  pageResolution: 8,
  pageCountPerDim: 2,
  aabbScale: 1,
  adaptive: false,
  gpuDriven: true,
  invalidateEmptyPageIndex: false,
  injectOpaqueDepth: false,
  minPageIndexResolution: 1,
  maxPageIndexResolution: 8,
  correctionSpeed: 0,
  correctionThreshold: 0,
  biasCount: 0,
  markCount: 0,
} as unknown as HairVoxelSettings

/** One macro group that voxelizes, a box of 10 cm a side. */
export const macroGroups = [
  { supportsVoxelization: true, bounds: { box: [0, 0, 0, 0.1, 0.1, 0.1] } },
] as unknown as HairVoxelFrame['macroGroups']
