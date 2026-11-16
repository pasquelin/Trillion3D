// The bounce's kit: what the tests, fixtures, proofs and bench outside its folder read of it beyond
// its door (`./engine.ts`) — the program texts of the probes' pool, the radiance cache, the screen
// probes, the irradiance field, the reservoir gather and the translucency volume, their kernels,
// groups and stores, the radiance cache's hit lighting, the pool's fixture, and the family's code
// the pass slots run (`bounceSlotCode`), and the family's whole code as its loader imports it
// (`loadBounceCode`), for a test that serves it (`servedFamily`).
export { passSlot as bounceSlotCode } from './bounceCode.ts'

/** The bounce family's code, imported as `families.bounce` imports it. */
export const loadBounceCode = () => import('./bounceCode.ts')
export {
  CACHE_TRACE_HIT,
  CACHE_TRACED_HIT,
  cacheFilterEntries,
  cacheFixupEntries,
  cacheSplatEntries,
  cacheTilesEntries,
  cacheTracedLayouts,
  cacheTraceEntries,
} from './cache/cacheBindings.ts'
export { cacheFilterProgram } from './cache/cacheFilterWgsl.ts'
export { cacheFixupProgram } from './cache/cacheFixupWgsl.ts'
export { cacheTracedEntries, writeCacheParams } from './cache/cacheGroups.ts'
export type { CacheWiring, Queued } from './cache/cacheGroups.ts'
export {
  CACHE_LIT_CALM_IMAGES,
  cacheHitLightWord,
  cacheLitAdmitted,
  cacheLitAsked,
  cacheLitKernelsOf,
  cacheLitMostTiles,
  cacheLitRefusalWaits,
  cacheLitRefused,
  cacheLitResourcesFor,
  cacheLitTiles,
  cacheLitWanted,
  cacheLitWordOf,
  cacheTracedKernelOf,
  cacheTraceSliceOf,
} from './cache/cacheHitLit.ts'
export {
  cacheLitCompactLayout,
  cacheLitDirectLayout,
  cacheLitFinishLayout,
  cacheLitMaker,
  cacheLitSceneLayout,
} from './cache/cacheHitLitKernels.ts'
export {
  cacheLitCompactProgram,
  cacheLitDirectProgram,
  cacheLitFinishProgram,
} from './cache/cacheHitLitWgsl.ts'
export { tracedCacheKernels } from './cache/cacheKernels.ts'
export type { CacheKernels } from './cache/cacheKernels.ts'
export { CACHE_LIT_FRONT, CACHE_LIT_MARK, CACHE_LIT_TWO_SIDED } from './cache/cacheLitMark.ts'
export {
  admitHitLit,
  cacheLitKernelsStep,
  cacheLitUndecided,
  followHitLit,
  litWordMoved,
  refuseHitLit,
  traceLitOrCards,
} from './cache/cacheLitState.ts'
export type { CacheLitHolder } from './cache/cacheLitState.ts'
export type { CacheStorage, TraceAtlas } from './cache/cacheStorage.ts'
export { CACHE_TILES_PROGRAM } from './cache/cacheTilesWgsl.ts'
export {
  cacheSplatProgramOf,
  cacheTracedProgramOf,
  cacheTraceProgramOf,
} from './cache/cacheTraceWgsl.ts'
export {
  dropMarks,
  dropTemp,
  dropTraceAtlas,
  tempFor,
  traceAtlasFor,
} from './cache/frameAtlases.ts'
export type { FrameAtlases } from './cache/frameAtlases.ts'
export { createRadianceCache, tracedOf } from './cache/radianceCache.ts'
export {
  irradianceEntries,
  irradianceProgram,
  occlusionEntries,
  occlusionProgram,
} from './irradianceField/mapsWgsl.ts'
export {
  FIELD_OFFSETS_PROGRAM,
  fieldOffsetsProgram,
  GBUFFER_OFFSETS_PROGRAM,
} from './irradianceField/offsetsWgsl.ts'
export { CITY_REACH, cityPool, markedCells, queueFor, simulatedPool } from './pool/pool.fixture.ts'
export { MARK_HAIR_SHADER } from './pool/poolMarkHairWgsl.ts'
export { POOL_FINISH_SHADER, POOL_SHADER } from './pool/poolWgsl.ts'
export { createGpuBounceProbes } from './probes/probes.ts'
export { imageProgram } from './reservoirGather/imageWgsl.ts'
export { resampleProgram } from './reservoirGather/resampleWgsl.ts'
export { reservoirTraceProgram } from './reservoirGather/traceWgsl.ts'
export { resetYoungTiles } from './screen/encode.ts'
export { placeScreenProbes, traceScreenProbes } from './screen/frame.ts'
export { SP_QUANTIZE } from './screen/gatherWgsl.ts'
export { passRanks } from './screen/groupParts.ts'
export type { ScreenProbeInputs } from './screen/groupParts.ts'
export { createScreenProbeGroups } from './screen/groups.ts'
export {
  probeLitCompactLayout,
  probeLitDirectLayout,
  probeLitFinishKey,
  probeLitFinishLayout,
  probeLitKey,
  probeLitMaker,
  probeLitSceneLayout,
} from './screen/hitLitKernels.ts'
export {
  probeLitCompactProgram,
  probeLitDirectProgram,
  probeLitFinishProgram,
} from './screen/hitLitWgsl.ts'
export { IMAGE_READS } from './screen/imageReads.fixture.ts'
export { raysEntries, raysShader } from './screen/importanceWgsl.ts'
export {
  CLASSIFIED_POINTS,
  INTEGRATE_BINDINGS,
  integrateEntries,
  integrateShader,
  TILE_OVERFLOW_BINDINGS,
  tileShader,
} from './screen/integratePassWgsl.ts'
export { SP_DIFFUSE_METHOD, SP_ROUGH_LERP, spIntegrate } from './screen/integrateWgsl.ts'
export { screenProbeKernelsOf } from './screen/kernelStore.ts'
export {
  kernelShapeOf,
  mipLevelOf,
  occlusionSource,
  raysKey,
  screenProbeSources,
  shapeKey,
  tracedSceneKernel,
} from './screen/kernels.ts'
export type { ScreenProbeKernels } from './screen/kernels.ts'
export { meshStageKernel } from './screen/meshStageKernel.ts'
export { screenProbeFlags } from './screen/modeFlags.ts'
export {
  OCCLUSION_TRIANGLES_OVERFLOW_BINDING,
  occlusionTrianglesEntries,
  occlusionTrianglesProgram,
} from './screen/occlusionTrianglesWgsl.ts'
export {
  OCCLUSION_OVERFLOW_BINDING,
  occlusionShader,
  SP_OCCLUSION_CELLS,
} from './screen/occlusionWgsl.ts'
export { createScreenProbeParams, probeHistoryMost } from './screen/params.ts'
export { placeShader } from './screen/placeWgsl.ts'
export { probeFilterShader } from './screen/probeFilterWgsl.ts'
export { PROBE_TILE_SIDE } from './screen/probeTileWgsl.ts'
export { spProbeRecords, spProbeWord, spSurface, spWeights } from './screen/probesWgsl.ts'
export {
  createScreenProbeResources,
  screenProbeBytes,
  youngWordsBytes,
} from './screen/resources.ts'
export type { ScreenProbeResources } from './screen/resources.ts'
export { screenDataShader } from './screen/screenDataWgsl.ts'
export { groupSpan, spatialFilterShader } from './screen/spatialWgsl.ts'
export { screenStageShader } from './screen/stageShader.ts'
export { stochasticShader } from './screen/stochasticWgsl.ts'
export { temporalEntries, temporalShader } from './screen/temporalWgsl.ts'
export { traceMeshShader } from './screen/traceMeshWgsl.ts'
export {
  TRACE_SCENE_BINDINGS,
  TRACE_SCENE_HIT,
  traceMeshSceneEntries,
  traceSceneEntries,
  traceSceneShader,
} from './screen/traceSceneWgsl.ts'
export {
  traceTracedEntries,
  traceTracedSceneEntries,
  traceTracedShader,
} from './screen/traceTracedWgsl.ts'
export { traceScreenShader } from './screen/traceWgsl.ts'
export { admitYoungWords, ensureScreenProbeView } from './screen/view.ts'
export {
  YOUNG_BINDINGS,
  YOUNG_COPY_BINDINGS,
  youngCopyShader,
  youngShader,
} from './screen/youngWgsl.ts'
export { filterGiProgram } from './translucencyGi/filterWgsl.ts'
export { reflectionGroupOf } from './translucencyGi/image.ts'
export { integrateGiProgram } from './translucencyGi/integrateWgsl.ts'
export { MARK_GI_PROGRAM } from './translucencyGi/markWgsl.ts'
export { traceGiEntries, traceGiProgram } from './translucencyGi/traceWgsl.ts'
