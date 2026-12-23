/** The hair strands' kit: what the tests and the GPU proofs outside the module read of it beyond
 *  its doors — every pass's WGSL text, for the engine's shader texts
 *  (`gpu/core/engineShaders.hair.fixture.ts`) and the lit passes' layouts; the scene, the view, the
 *  visibility, their limits and words, and the samples' unpacking, for the GPU proofs of the
 *  strands (`tests/gpu/hair/`); their code loaded as its family loads it. None of it reaches the
 *  whole fake device
 *  (`tests/kit/fakeDevice/fakeDevice.ts`). Test code (`*.fixture.ts`): only a test, a fixture,
 *  `bench/`, `scripts/` or `tests/` may import it (`check:module-borders`). */
export { binnedWgsl } from './binnedWgsl.ts'
export { HAIR_BOUNDS_FLOATS } from './boundsPass.ts'
export { HAIR_VOXEL_SIZE_MIN } from './voxelMath.ts'
export { GROUP_BOUNDS_WGSL, HAIR_BOUNDS_QUANTUM_SCALE, MACRO_BOUNDS_WGSL } from './boundsWgsl.ts'
export { compactWgsl, NODE_ARGS_WGSL } from './compactionWgsl.ts'
export { hairComposeWgsl } from './compositionWgsl.ts'
export { HAIR_COVERAGE_COUNT_WGSL, HAIR_COVERAGE_MAP_WGSL } from './coverageMapWgsl.ts'
export { HAIR_MARKED_DEPTH_WGSL } from './markedDepthWgsl.ts'
export { DEBUG_LINES_DRAW_WGSL, DEBUG_LINES_GPU_WGSL } from './debugLinesWgsl.ts'
export { DEBUG_ATLAS_WGSL, debugVoxelWgsl } from './debugPanelsWgsl.ts'
export {
  DEEP_SHADOW_ALLOCATE_WGSL,
  DEEP_SHADOW_MASK_WGSL,
  DEEP_SHADOW_RASTER_WGSL,
} from './deepShadowWgsl.ts'
export { HAIR_DEPTH_BIAS } from './depthBias.ts'
export { hairEnvKernel, hairEnvSkyProgram } from './envWgsl.ts'
export { FORWARD_BIN_WGSL, FORWARD_DEPTH_GRID_WGSL } from './forward/forwardBinWgsl.ts'
export { FORWARD_CLEAR_WGSL } from './forward/forwardClearWgsl.ts'
export { FORWARD_CULL_WGSL } from './forward/forwardCullWgsl.ts'
export { FORWARD_GATHER_WGSL } from './forward/forwardGatherWgsl.ts'
export { forwardRasterWgsl } from './forward/forwardRasterWgsl.ts'
export {
  HAIR_DEPTH_OVERRIDE_WGSL,
  HAIR_GBUFFER_WRITE,
  hairGbufferOverrideWgsl,
} from './gbufferOverrideWgsl.ts'
export { HAIR_DEPTH_WGSL, hairGbufferWgsl } from './gbufferWgsl.ts'
export { hairLightLayout } from './hairLightPass.ts'
export { envLayout } from './environment.ts'
export { hairLightPassWgsl, hairSkyPassWgsl } from './hairLightWgsl.ts'
export { HAIR_LUT_WGSL } from './hairLutWgsl.ts'
export type { HairFrameInputs } from './inputs.ts'
export { MAX_MACRO_GROUPS } from './macroGroups.ts'
export { HAIR_DEFAULT_MATERIAL, HAIR_FLAG } from './materialMath.ts'
export { hairUnitByte, unpackHairDepth, unpackHairPoint } from './materialMath.fixture.ts'
export { MATERIAL_WGSL, SAMPLE_COVERAGE_WGSL } from './materialWgsl.ts'
export { MSAA_FILL_WGSL, MSAA_WGSL, msaaResolveWgsl } from './msaaWgsl.ts'
export { clearWgsl, rasterWgsl } from './rasterWgsl.ts'
export { CURVE_DRAWING_BINNING_WGSL } from './curveDrawing/binningWgsl.ts'
export { CURVE_DRAWING_COMPACTION_WGSL } from './curveDrawing/compactionWgsl.ts'
export {
  CURVE_DRAWING_CLUSTER_CULL_WGSL,
  CURVE_DRAWING_INSTANCE_CULL_WGSL,
} from './curveDrawing/cullWgsl.ts'
export { CURVE_DRAWING_HZB_WGSL } from './curveDrawing/hzbWgsl.ts'
export { CURVE_DRAWING_INDIRECT_ARGS_WGSL } from './curveDrawing/indirectArgsWgsl.ts'
export { CURVE_DRAWING_COMPOSE_WGSL, CURVE_DRAWING_RASTER_WGSL } from './curveDrawing/rasterWgsl.ts'
export { CURVE_DRAWING_SCENE_TILE_DEPTH_WGSL } from './curveDrawing/sceneTileDepthWgsl.ts'
export { createHairScene, encodeHairScene, pixelSizeAtDepth1, planHairView } from './scene.ts'
export { hairSkyAoWgsl } from './skyAoWgsl.ts'
export { hairStaticLightWgsl } from './staticLightWgsl.ts'
export { hairSurfaceShadowWgsl } from './surfaceShadowWgsl.ts'
export { HAIR_TANGENT_BYTES } from './tangentBytes.ts'
export { TANGENT_WGSL } from './tangentWgsl.ts'
export { ARGS_WGSL, SUBGROUP_TILES_WGSL, WORKGROUP_TILES_WGSL } from './tilesWgsl.ts'
export { CLEAR_TARGETS_WGSL, RESOLVE_WGSL, TRANSMITTANCE_WGSL } from './transmittanceWgsl.ts'
export { createHairViewGpu } from './viewGpu.ts'
export { encodeHairVisibility } from './visibility.ts'
export { hairFlagsOf } from './visibilityBlocks.ts'
export {
  HAIR_COVERAGE_BITS,
  HAIR_COVERAGE_STEPS,
  HAIR_DEPTH_SCALE,
  HAIR_DISPATCH_ARGS_WORDS,
  HAIR_DRAW_ARGS_WORDS,
  HAIR_NODE_COUNTER_PLACED,
  HAIR_NODE_COUNTERS,
  HAIR_SAMPLE_BYTES,
  HAIR_SAMPLE_OFFSET_STEPS,
  HAIR_SAMPLE_OFFSETS,
  HAIR_TILE_FULL,
  HAIR_TILE_PARTIAL,
  HAIR_TILE_VERTICES,
  hairMinRadiusAtDepth1,
  hairTileGrid,
} from './visibilityMath.ts'
export { MIP_ARGS_WGSL, MIP_WGSL } from './voxelMipWgsl.ts'
export { VOXEL_INJECT_WGSL, VOXEL_RASTER_WGSL } from './voxelRasterWgsl.ts'
export { voxelTransmittanceWgsl } from './voxelTransmittanceWgsl.ts'
export {
  ADD_INDIRECT_WGSL,
  ADD_NODE_WGSL,
  ALLOCATE_PAGE_INDEX_WGSL,
  ALLOCATE_PAGES_WGSL,
  CLEAR_PAGES_WGSL,
  FEEDBACK_WGSL,
  MARK_VALID_WGSL,
} from './voxelWgsl.ts'

/** The strands' code, loaded as its family loads it (`session/host/families.ts`): for a test that
 *  serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadHairCode = () => import('./hairCode.ts')
export { hairNodeRoomMost } from './viewGpu.ts'
export { HAIR_NODE_DATA_BYTES } from './visibilityMath.ts'
