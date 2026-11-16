// The shadows' kit: what the tests, fixtures, proofs and bench outside the module read of it beyond
// its door (`./engine.ts`) — the program texts of the shadow maps (the page management, the pool's
// pages, the descent, the raster and its bins, culls, candidates, voxels and software raster, the
// occlusion's pyramid, the invalidation, the froxels, the throttle, the projection, its views and the
// denoise), of the classic atlas and the field shadows, of the capsule, first-person, per-object and
// ray-traced shadows, their bindings' specs, a few of their passes, and the clipmap's light
// fixture. The fixtures that hold a device are the shadow maps' kit's (`./vsm/kit.fixture.ts`);
// those that build whole programs as they load, the page world's and the projection's run, have a
// door of their own (`./programs/kit.fixture.ts`).
import { families } from '../../session/host/families.ts'

export { type CapsuleMode, capsuleShadowShader } from './capsuleShadows/capsuleShadowWgsl.ts'
export { capsuleHooks } from './capsuleShadows/hooks.ts'
export { lightDirectionShader } from './capsuleShadows/lightDirectionWgsl.ts'
export { capsuleComposeShader, capsuleUpsampleShader } from './capsuleShadows/upsampleWgsl.ts'
export { type CapsuleShape, ensureCapsuleView } from './capsuleShadows/view.ts'
export { atlasBudgetOf, cascadeResolutionIn } from './classic/atlas/atlasBudget.ts'
export { vsmAtlasBinWgsl } from './classic/atlas/atlasBinWgsl.ts'
export { vsmAtlasCopyInWgsl, vsmAtlasCopyOutWgsl } from './classic/atlas/atlasCopyWgsl.ts'
export { vsmAtlasRasterWgsl } from './classic/atlas/atlasRasterWgsl.ts'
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
export { VsmCacheManager } from './vsm/cacheManager.ts'
export { frame } from './vsm/clipmap.fixture.ts'
export { vsmDenoiseMarkWgsl, vsmDenoiseTilesWgsl } from './vsm/denoise/denoiseTilesWgsl.ts'
export { vsmDenoiseWgsl } from './vsm/denoise/denoiseWgsl.ts'
export { vsmPenumbraWgsl } from './vsm/denoise/penumbraWgsl.ts'
export { VSM_VIEW_PROGRAM } from './vsm/debug/visualizeViewWgsl.ts'
export { vsmFilterableKernels } from './vsm/filterableWgsl.ts'
export { shadowLodScale, shadowSelectionPixelError } from './vsm/frame/shadowLodScale.ts'
export { createProjectionLight, writeProjectionLight } from './vsm/frame/vsmPlan.ts'
export { FROXEL_ARGS_WGSL, froxelBuildWgsl } from './vsm/froxel/froxelBuildWgsl.ts'
export { vsmFroxelPageMarkingWgsl } from './vsm/froxel/froxelMarkWgsl.ts'
export { CAST_ARGS_WGSL, castInvalidationWgsl } from './vsm/invalidation/castInvalidationWgsl.ts'
export { VSM_INVALIDATION_SPECS } from './vsm/invalidationWgsl.ts'
export { keepOcclusionTables } from './vsm/occlusion/occlusionPass.ts'
export {
  vsmBuildPyramidTopWgsl,
  vsmBuildPyramidWgsl,
  vsmSelectPyramidWgsl,
} from './vsm/occlusion/occlusionWgsl.ts'
export { vsmPageManagementKernels } from './vsm/pageManagementWgsl.ts'
export { vsmPhysicalPageKernels } from './vsm/physicalPagesWgsl.ts'
export { vsmPerLightProjectionWgsl } from './vsm/projection/perLightProjectionWgsl.ts'
export {
  VSM_PROJECTION_VSM_SPECS,
  vsmLocalsProjectionWgsl,
  vsmSunsProjectionWgsl,
} from './vsm/projection/projectionWgsl.ts'
export {
  vsmVisualizeLocalsWgsl,
  vsmVisualizePerLightWgsl,
  vsmVisualizeSunsWgsl,
} from './vsm/projection/visualizeWgsl.ts'
export { VSM_RENDER_BIN_SPECS, vsmRenderBinWgsl } from './vsm/render/renderBinWgsl.ts'
export {
  VSM_RENDER_COPIES_BINDING,
  vsmRenderCandidatesWgsl,
  vsmRenderCastersDoneWgsl,
} from './vsm/render/renderCandidatesWgsl.ts'
export { VSM_RENDER_CULL_SPECS, vsmRenderCullWgsl } from './vsm/render/renderCullWgsl.ts'
export { vsmCandidatesEntries } from './vsm/render/renderParams.ts'
export { VSM_RENDER_ARGS_WGSL } from './vsm/render/renderParamsWgsl.ts'
export { encodeVsmRender } from './vsm/render/renderPass.ts'
export {
  VSM_RENDER_OUT_WGSL,
  VSM_RENDER_RASTER_FRAGMENT_SPECS,
  VSM_RENDER_RASTER_SHARED_SPECS,
  VSM_RENDER_RASTER_VERTEX_SPECS,
  vsmRenderRasterWgsl,
} from './vsm/render/renderRasterWgsl.ts'
export { vsmRenderSoftwareWgsl } from './vsm/render/renderSoftwareWgsl.ts'
export { vsmRenderViewsWgsl } from './vsm/render/renderViewsWgsl.ts'
export { vsmRenderVoxelWgsl } from './vsm/render/renderVoxelWgsl.ts'
export { VSM_SOFTWARE_SLOTS } from './vsm/render/windowRasterWgsl.ts'
export { ACCUMULATE_WGSL } from './vsm/statsAccumulateWgsl.ts'
export {
  VSM_THROTTLE_CLEAR_WGSL,
  VSM_THROTTLE_PROCESS_WGSL,
  VSM_THROTTLE_UPDATE_WGSL,
} from './vsm/throttleWgsl.ts'
export { VSM_DESCENT_SHAPE, vsmDescentWgsl } from './vsm/traversal/traversalWgsl.ts'

/** The shadows' code, loaded by the `shadows` family itself (`session/host/families.ts`), before a test
 *  serves the family its own (`servedFamily`): the code its entry names, so an entry moved turns the
 *  tests red. */
export const { load: loadShadowsCode } = families.shadows
