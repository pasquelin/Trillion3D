// The bounce's kit: what the tests, fixtures, proofs and bench outside its folder read of it beyond
// its door (`./engine.ts`) — the program texts of the probes' pool, the probe cache, the view
// probes, the diffuse grid, the resampled gather and the translucent light volume, their kernels,
// groups and stores, the probe cache's hit shading, the pool's fixture, and the family's code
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
} from './cache/cacheHitShaded.ts'
export {
  cacheLitCompactLayout,
  cacheLitDirectLayout,
  cacheLitFinishLayout,
  cacheLitMaker,
  cacheLitSceneLayout,
} from './cache/cacheHitShadedKernels.ts'
export {
  cacheLitCompactProgram,
  cacheLitDirectProgram,
  cacheLitFinishProgram,
} from './cache/cacheHitShadedWgsl.ts'
export { tracedCacheKernels } from './cache/cacheKernels.ts'
export type { CacheKernels } from './cache/cacheKernels.ts'
export { CACHE_LIT_FRONT, CACHE_LIT_MARK, CACHE_LIT_TWO_SIDED } from './cache/cacheLitMark.ts'
export {
  admitHitShaded,
  cacheLitKernelsStep,
  cacheLitUndecided,
  followHitShaded,
  litWordMoved,
  refuseHitShaded,
  traceLitOrImprints,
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
export { createProbeCache, tracedOf } from './cache/probeCache.ts'
export {
  irradianceEntries,
  diffuseGridFormat,
  irradianceProgram,
  occlusionEntries,
  occlusionProgram,
} from './diffuseGrid/mapsWgsl.ts'
export {
  FIELD_OFFSETS_PROGRAM,
  fieldOffsetsProgram,
  GBUFFER_OFFSETS_PROGRAM,
} from './diffuseGrid/offsetsWgsl.ts'
export { CITY_REACH, cityPool, queueFor, simulatedPool } from './pool/pool.fixture.ts'
export { markedCells } from './pool/poolCells.fixture.ts'
export { MARK_HAIR_SHADER } from './pool/poolMarkHairWgsl.ts'
export { POOL_ORDERED_SHADER } from './pool/poolOrderedWgsl.ts'
export { POOL_FINISH_SHADER, POOL_SHADER } from './pool/poolWgsl.ts'
export { createGpuBounceProbes } from './probes/probes.ts'
export { imageProgram } from './resampledGather/imageWgsl.ts'
export { resampleProgram } from './resampledGather/resampleWgsl.ts'
export { reservoirTraceProgram } from './resampledGather/traceWgsl.ts'
export { resetYoungTiles } from './viewProbes/encodePixels.ts'
export { placeViewProbes, traceViewProbes } from './viewProbes/frame.ts'
export { SP_QUANTIZE } from './viewProbes/gatherWgsl.ts'
export { passRanks } from './viewProbes/groupParts.ts'
export type { ViewProbeInputs } from './viewProbes/groupParts.ts'
export { createViewProbeGroups } from './viewProbes/groups.ts'
export {
  probeLitCompactLayout,
  probeLitDirectLayout,
  probeLitFinishKey,
  probeLitFinishLayout,
  probeLitKey,
  probeLitMaker,
  probeLitSceneLayout,
} from './viewProbes/hitShadedKernels.ts'
export {
  probeLitCompactProgram,
  probeLitDirectProgram,
  probeLitFinishProgram,
} from './viewProbes/hitShadedWgsl.ts'
export { IMAGE_READS } from './viewProbes/imageReads.fixture.ts'
export { raysEntries, raysShader } from './viewProbes/importanceWgsl.ts'
export {
  CLASSIFIED_POINTS,
  INTEGRATE_BINDINGS,
  integrateEntries,
  integrateShader,
  TILE_OVERFLOW_BINDINGS,
  tileShader,
} from './viewProbes/integratePassWgsl.ts'
export { SP_DIFFUSE_METHOD, SP_ROUGH_LERP, spIntegrate } from './viewProbes/integrateWgsl.ts'
export { viewProbeKernelsOf } from './viewProbes/kernelStore.ts'
export {
  kernelShapeOf,
  mipLevelOf,
  occlusionSource,
  raysKey,
  viewProbeSources,
  shapeKey,
  tracedSceneKernel,
} from './viewProbes/kernels.ts'
export type { ViewProbeKernels } from './viewProbes/kernels.ts'
export { meshStageKernel } from './viewProbes/meshStageKernel.ts'
export { viewProbeFlags } from './viewProbes/modeFlags.ts'
export {
  OCCLUSION_TRIANGLES_OVERFLOW_BINDING,
  occlusionTrianglesEntries,
  occlusionTrianglesProgram,
} from './viewProbes/occlusionTrianglesWgsl.ts'
export {
  OCCLUSION_OVERFLOW_BINDING,
  occlusionShader,
  SP_OCCLUSION_CELLS,
} from './viewProbes/occlusionWgsl.ts'
export { createViewProbeParams } from './viewProbes/params.ts'
export { threeClosures } from './viewProbes/passSplit.fixture.ts'
export { adaptiveShader } from './viewProbes/placeWgsl.ts'
export { PROBE_TILE_SIDE } from './viewProbes/probeTileWgsl.ts'
export { spProbeRecords, spProbeWord, spSurface, spWeights } from './viewProbes/probesWgsl.ts'
export {
  createViewProbeResources,
  viewProbeBytes,
  youngWordsBytes,
} from './viewProbes/resources.ts'
export type { ViewProbeResources } from './viewProbes/resources.ts'
export { screenDataShader } from './viewProbes/screenDataWgsl.ts'
export { groupSpan, spatialFilterShader } from './viewProbes/spatialWgsl.ts'
export { screenStageShader } from './viewProbes/stageShader.ts'
export { stochasticShader } from './viewProbes/stochasticWgsl.ts'
export { temporalEntries, temporalShader } from './viewProbes/temporalWgsl.ts'
export { compactMeshShader, traceMeshShader } from './viewProbes/traceMeshWgsl.ts'
export {
  addedStageSceneEntries,
  TRACE_SCENE_BINDINGS,
  TRACE_SCENE_HIT,
  traceMeshSceneEntries,
  traceSceneEntries,
  traceSceneShader,
} from './viewProbes/traceSceneWgsl.ts'
export {
  traceTracedEntries,
  traceTracedSceneEntries,
  traceTracedShader,
} from './viewProbes/traceTracedWgsl.ts'
export { traceScreenShader } from './viewProbes/traceWgsl.ts'
export { admitYoungWords, ensureViewProbeView } from './viewProbes/view.ts'
export {
  YOUNG_BINDINGS,
  YOUNG_COPY_BINDINGS,
  youngCopyShader,
  youngShader,
} from './viewProbes/youngWgsl.ts'
export { filterGiProgram } from './translucentBounce/filterWgsl.ts'
export { integrateGiProgram } from './translucentBounce/integrateWgsl.ts'
export { MARK_GI_PROGRAM } from './translucentBounce/markWgsl.ts'
export { cellsHeld, cellsRead, volumeRests } from './translucentBounce/rest.ts'
export { traceGiEntries, traceGiProgram } from './translucentBounce/traceWgsl.ts'
export { traceGiTrianglesProgram } from './translucentBounce/traceTrianglesWgsl.ts'
export { walkedPool, type WalkView } from './pool/poolWalk.fixture.ts'
