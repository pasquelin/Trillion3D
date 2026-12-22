// The shadows' kit: what the tests, fixtures, proofs and bench outside the module read of it beyond
// its door (`./engine.ts`) — the program texts of the shadow maps (the page management, the pool's
// pages, the descent, the raster and its bins, culls, candidates, voxels and software raster, the
// occlusion's pyramid, the invalidation, the froxels, the throttle, the projection, its views and the
// denoise), of the classic atlas and the field shadows, of the capsule, first-person, per-object and
// ray-traced shadows, their bindings' specs, a few of their passes, and the clipmap's light
// fixture. The fixtures that hold a device are the shadow maps' kit's (`./pagedShadow/kit.fixture.ts`);
// those that build whole programs as they load, the page world's and the projection's run, have a
// door of their own (`./programs/kit.fixture.ts`).
import { families } from '../../session/host/families.ts'

export { type CapsuleMode, bodyShadowShader } from './bodyShadows/bodyShadowWgsl.ts'
export { capsuleHooks } from './bodyShadows/hooks.ts'
export { lightDirectionShader } from './bodyShadows/lightDirectionWgsl.ts'
export { capsuleComposeShader, capsuleUpsampleShader } from './bodyShadows/upsampleWgsl.ts'
export { type CapsuleShape, ensureCapsuleView } from './bodyShadows/view.ts'
export { atlasBudgetOf, cascadeResolutionIn } from './classic/atlas/atlasBudget.ts'
export { pagedShadowAtlasBinWgsl } from './classic/atlas/atlasBinWgsl.ts'
export { frontShadowPackWgsl } from './pagedShadow/projection/frontShadowPack.ts'
export {
  pagedShadowAtlasCopyInWgsl,
  pagedShadowAtlasCopyOutWgsl,
} from './classic/atlas/atlasCopyWgsl.ts'
export { pagedShadowAtlasRasterWgsl } from './classic/atlas/atlasRasterWgsl.ts'
export { fieldViewOf } from './classic/fieldShadow/fieldShadowKit.ts'
export {
  fieldShadowTraceProgram,
  fieldShadowUpsampleProgram,
} from './classic/fieldShadow/fieldShadowWgsl.ts'
export { BEND_WGSL } from './contactShadow/bendWgsl.ts'
export {
  bendStages,
  encodeBendContactShadow,
  type BendIntensityMode,
} from './contactShadow/bendPass.ts'
export { span } from './contactShadow/bendKernel.fixture.ts'
export { releaseShadowsView } from './life.ts'
export { heard } from './shadowedWorld.fixture.ts'
export {
  SELF_SHADOW_ENTRIES,
  selfShadowMergeProgram,
  selfShadowProgram,
} from './firstPerson/selfShadowWgsl.ts'
export {
  objectShadowLocalShader,
  objectShadowSunShader,
} from './perObject/objectShadowProjectWgsl.ts'
export { rayTracedMergeProgram, rayTracedProgram } from './rayTraced/rayTracedWgsl.ts'
export { PagedShadowCacheManager } from './pagedShadow/cacheManager.ts'
export { frame } from './pagedShadow/clipmap.fixture.ts'
export {
  pagedShadowDenoiseMarkWgsl,
  pagedShadowDenoiseTilesWgsl,
} from './pagedShadow/denoise/denoiseTilesWgsl.ts'
export { pagedShadowDenoiseWgsl } from './pagedShadow/denoise/denoiseWgsl.ts'
export { pagedShadowPenumbraCellsWgsl } from './pagedShadow/denoise/penumbraCellsWgsl.ts'
export { pagedShadowPenumbraWgsl } from './pagedShadow/denoise/penumbraWgsl.ts'
export { PAGED_SHADOW_VIEW_PROGRAM } from './pagedShadow/debug/visualizeViewWgsl.ts'
export { pagedShadowFilterableKernels } from './pagedShadow/filterableWgsl.ts'
export { shadowLodScale, shadowSelectionPixelError } from './pagedShadow/frame/shadowLodScale.ts'
export { createProjectionLight, writeProjectionLight } from './pagedShadow/frame/pagedShadowPlan.ts'
export { FROXEL_ARGS_WGSL, froxelBuildWgsl } from './pagedShadow/froxel/froxelBuildWgsl.ts'
export { pagedShadowFroxelPageMarkingWgsl } from './pagedShadow/froxel/froxelMarkWgsl.ts'
export {
  CAST_ARGS_WGSL,
  castInvalidationWgsl,
} from './pagedShadow/invalidation/castInvalidationWgsl.ts'
export { PAGED_SHADOW_INVALIDATION_SPECS } from './pagedShadow/invalidationWgsl.ts'
export { keepOcclusionTables } from './pagedShadow/occlusion/occlusionPass.ts'
export {
  pagedShadowBuildPyramidTopWgsl,
  pagedShadowBuildPyramidWgsl,
  pagedShadowSelectPyramidWgsl,
} from './pagedShadow/occlusion/occlusionWgsl.ts'
export { PagedShadowOverflowLog } from './pagedShadow/overflowLog.ts'
export { pagedShadowPageManagementKernels } from './pagedShadow/pageManagementWgsl.ts'
export { pagedShadowPoolPageKernels } from './pagedShadow/poolPagesWgsl.ts'
export { pagedShadowPerLightProjectionWgsl } from './pagedShadow/projection/perLightProjectionWgsl.ts'
export {
  PAGED_SHADOW_PROJECTION_PAGED_SHADOW_SPECS,
  pagedShadowLocalsProjectionWgsl,
  pagedShadowSunsProjectionWgsl,
} from './pagedShadow/projection/projectionWgsl.ts'
export {
  pagedShadowVisualizeLocalsWgsl,
  pagedShadowVisualizePerLightWgsl,
  pagedShadowVisualizeSunsWgsl,
} from './pagedShadow/projection/visualizeWgsl.ts'
export {
  PAGED_SHADOW_RENDER_BIN_SPECS,
  pagedShadowRenderBinWgsl,
} from './pagedShadow/render/renderBinWgsl.ts'
export {
  PAGED_SHADOW_RENDER_COPIES_BINDING,
  pagedShadowRenderCandidatesWgsl,
  pagedShadowRenderCastersDoneWgsl,
} from './pagedShadow/render/renderCandidatesWgsl.ts'
export {
  PAGED_SHADOW_RENDER_CULL_SPECS,
  pagedShadowRenderCullWgsl,
} from './pagedShadow/render/renderCullWgsl.ts'
export { pagedShadowCandidatesEntries } from './pagedShadow/render/renderParams.ts'
export { PAGED_SHADOW_RENDER_ARGS_WGSL } from './pagedShadow/render/renderParamsWgsl.ts'
export { encodePagedShadowRender } from './pagedShadow/render/renderPass.ts'
export {
  PAGED_SHADOW_RENDER_OUT_WGSL,
  PAGED_SHADOW_RENDER_RASTER_FRAGMENT_SPECS,
  PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS,
  PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS,
  pagedShadowRenderRasterWgsl,
} from './pagedShadow/render/renderRasterWgsl.ts'
export { pagedShadowRenderSoftwareWgsl } from './pagedShadow/render/renderSoftwareWgsl.ts'
export { pagedShadowRenderViewsWgsl } from './pagedShadow/render/renderViewsWgsl.ts'
export { pagedShadowRenderVoxelWgsl } from './pagedShadow/render/renderVoxelWgsl.ts'
export { PAGED_SHADOW_SOFTWARE_SLOTS } from './pagedShadow/render/windowRasterWgsl.ts'
export { ACCUMULATE_WGSL } from './pagedShadow/statsAccumulateWgsl.ts'
export {
  PAGED_SHADOW_THROTTLE_CLEAR_WGSL,
  PAGED_SHADOW_THROTTLE_PROCESS_WGSL,
  PAGED_SHADOW_THROTTLE_UPDATE_WGSL,
} from './pagedShadow/throttleWgsl.ts'
export {
  PAGED_SHADOW_DESCENT_SHAPE,
  pagedShadowDescentWgsl,
} from './pagedShadow/traversal/traversalWgsl.ts'

/** The shadows' code, loaded by the `shadows` family itself (`session/host/families.ts`), before a test
 *  serves the family its own (`servedFamily`): the code its entry names, so an entry moved turns the
 *  tests red. */
export const { load: loadShadowsCode } = families.shadows
