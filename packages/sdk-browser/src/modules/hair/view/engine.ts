/**
 * The hair strands' door to the passes that read a drawn view of them — the shadow maps' marking
 * and projection, the light that bounces, the sky light's trace and the sampled lighting: the
 * strands' tiles (`hairTilePixel`), their samples and the flags they carry (`HAIR_SAMPLE_WGSL`,
 * `HAIR_MACRO_GROUP_SHIFT`), the view's block (`HAIR_VIEW_WGSL`), their nodes' bindings
 * (`strandNodeEntries`), their voxels' resources and the texts a trace marches them by
 * (`voxelSetResources`, `voxelParamsWgsl`, `voxelTraversalWgsl`…), and the types of what a view
 * holds of them. The part's files stand at the module's root until the tree move joins them to this
 * folder; its door is here already, so a reader reaches none of the passes the renderer calls
 * through `../engine.ts`, which reach it (`check:module-borders`).
 */
export { hairTilePixel } from '../tilesWgsl.ts'
export { HAIR_SAMPLE_WGSL } from '../sampleWgsl.ts'
export { HAIR_MACRO_GROUP_SHIFT } from '../materialMath.ts'
export { HAIR_VIEW_WGSL } from '../ribbonWgsl.ts'
export { strandNodeEntries, voxelSetResources } from '../strandBindings.ts'
export type { HairVoxelSet } from '../voxelPass.ts'
export { VOXEL_PARAMS_WGSL, voxelNamesOf, voxelParamsWgsl } from '../voxelWgsl.ts'
export {
  HAIR_PACK_MASK_WGSL,
  HAIR_TRAVERSAL_MAX_DISTANCE,
  voxelTraversalWgsl,
} from '../voxelTraversalWgsl.ts'
export { hairNodeRoom, tellHairOnce } from '../viewGpu.ts'
export type { HairShadowSource, HairViewGpu } from '../viewGpu.ts'
export type { HairNodes } from '../compactionPass.ts'
export type { HairVoxelSettings } from '../inputs.ts'
