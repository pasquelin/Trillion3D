// The density volumes' kit: what tests and fixtures outside their folder read of them beyond
// their doors (`./engine.ts`, `./world/engine.ts`, `./file/engine.ts`) — the texts the engine's
// shader sweep lists (`gpu/core/engineShaders.densityVolumes.fixture.ts`), the bindings, the
// layout and the stand-ins the shadows' consumers bind (`pagedShadowConsumers.test.ts`), and the views'
// states whose clocks the hold's tests set (`holdPaused.test.ts`). Light: it re-exports no fixture.
export {
  compositeProgram,
  DENSITY_VOLUME_BINDING,
  DENSITY_VOLUME_FORMAT,
  liveShadingLayoutEntries,
  liveShadingProgram,
} from './liveShadingProgram.ts'
export { volumeGroup } from './liveShadingGroup.ts'
export { ensureStandIns, states, type Program, type State } from './liveShadingState.ts'
export { DENSITY_VOLUME_PRESHADING_MIPS_WGSL } from './preshadingMips.ts'
export { PACK_WGSL } from './beerShadowMapPackWgsl.ts'
export { SV_ALLOCATE_SPARSE_VOXELS_WGSL } from './sparseVoxels/allocateSparseCellsWgsl.ts'
export { SV_ALLOCATE_TO_REFINE_WGSL } from './sparseVoxels/allocateToRefineWgsl.ts'
export { SV_CLEAR_ALLOCATOR_WGSL } from './sparseVoxels/clearAllocatorWgsl.ts'
export { SV_GROUP_ARGS_WGSL } from './sparseVoxels/groupArgsWgsl.ts'
export {
  SV_FLUSH_REFINED_WGSL,
  SV_REFINE_SPARSE_VOXELS_WGSL,
} from './sparseVoxels/refineSparseCellsWgsl.ts'
export { SV_BOX_HIERARCHY_WGSL, SV_MIN_LEVEL_WGSL } from './sparseVoxels/boxHierarchyWgsl.ts'
export { SV_BLAS_WGSL } from './sparseVoxels/sparseVoxelBlasWgsl.ts'
export { ADAPTIVE_VOLUME_SHADOW_COMBINE_WGSL } from './volumetricShadow/combineVolumetricShadowMapsWgsl.ts'
export { ADAPTIVE_VOLUME_SHADOW_COMPRESS_WGSL } from './volumetricShadow/compressVolumeShadowMapWgsl.ts'
export { adaptiveVolumeShadowConvertToBeerProgram } from './volumetricShadow/convertAdaptiveVolumeShadowToBeerWgsl.ts'
export { adaptiveVolumeShadowRenderProgram } from './volumetricShadow/renderVolumetricShadowMapWgsl.ts'
export { VG_CLEAR_TOP_LEVEL_WGSL } from './voxelGrid/clearTopLevelWgsl.ts'
export { VG_RASTERIZE_BOTTOM_LEVEL_WGSL } from './voxelGrid/rasterizeBottomLevelWgsl.ts'
export { VG_PREPARE_RASTER_SAMPLES_WGSL } from './voxelGrid/rasterSamplesWgsl.ts'
export {
  VG_ALLOCATE_BOTTOM_LEVEL_WGSL,
  VG_GENERATE_RASTER_TILES_WGSL,
  VG_RASTER_ARGS_WGSL,
} from './voxelGrid/rasterTilesWgsl.ts'
export {
  renderTransmittanceProgram,
  VG_TRANSMITTANCE_MODES,
} from './voxelGrid/renderTransmittanceWgsl.ts'
export { VG_MAJORANT_WGSL } from './voxelGrid/majorantWgsl.ts'
export { VG_MARK_FRUSTUM_GRID_WGSL } from './voxelGrid/markFrustumGridWgsl.ts'
export { VG_TOP_LEVEL_BITMASK_WGSL } from './voxelGrid/topLevelBitmaskWgsl.ts'
export { VG_TOP_LEVEL_VOXEL_SIZE_WGSL } from './voxelGrid/topLevelVoxelSizeWgsl.ts'
