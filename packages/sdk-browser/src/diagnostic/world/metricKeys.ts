import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'

/** The shadow maps' stage times, as the stats panel lists them. */
export const PAGED_SHADOW_STAGES = [
  'shadowPagedMapInvalidationMs',
  'shadowPagedMapMarkingMs',
  'shadowPagedMapPageManagementMs',
  'shadowPagedMapRenderMs',
  'shadowPagedMapProjectionMs',
] as const

/**
 * @internal The measurements an engine publishes as-is and the host copies one by one, `null` when
 * that engine does not hold them. The list IS the contract: the type `metrics()` returns derives from
 * it, and `metrics.test.ts` refuses a host copy (`publishEngineMetrics`, by name for its cost) that
 * leaves out or misplaces a measurement of it.
 */
export const ENGINE_METRIC_KEYS = [
  'rafIntervalMs',
  'displayRefreshMs',
  'cadenceTicks',
  'missedRefreshes',
  'renderWidth',
  'renderHeight',
  'coverageReady',
  'coverageBudgetLimited',
  'uncoveredTriangles',
  'drawnTriangles',
  'pagesDetached',
  'frustumRejected',
  'occluded',
  'postHidden',
  'residencyRequestsWalked',
  'residencyUnitsWalked',
  'voxelStepsMean',
  'voxelStepsMax',
  'lodLevel',
  'frameHeld',
  'besideAwaited',
  'frameVerdict',
  'frame',
  'image',
  'imageAtMs',
  'stepToCanvasMs',
  'stepToDoneMs',
  'drawnBecause',
  'imagesHeldEmpty',
  'heldEmptyByAnswer',
  'heldOn',
  'programsAskedLate',
  'lastProgramAskedLate',
  'imagesCut',
  'imageCutParts',
  'submittedTriangles',
  'transparentMeshes',
  'transparentFrustumRejected',
  'transparentDrawCalls',
  'transparentSubmittedTriangles',
  'cpuSelectNodesTested',
  'cpuSubmitMs',
  'gpuPassMs',
  'gpuFrameMs',
  'gpuHostGapMs',
  'gpuIdleMs',
  'gpuTimer',
  'tessellationLoss',
  'gpuDeviceLost',
  'vramBytes',
  'gpuAllocatedBytes',
  'gpuAllocatedByLabel',
  'gpuAllocationsUnknownFormat',
  'gpuFrameTargetBytes',
  'geometryPoolBytes',
  'geometryPoolSlots',
  'geometryPoolAllocatedBytes',
  'geometryPoolClamp',
  'geometryPoolSaturated',
  'worldGraphBytes',
  'worldGraphReadBytes',
  'texturePoolClamp',
  'texturePoolBytes',
  'texturePoolFormat',
  'texturePoolLayers',
  'textureTilesResident',
  'textureResidentBytes',
  'textureTilesRequested',
  'textureTilesAtLevel',
  'textureMissingLevels',
  'textureTilesPending',
  'textureTilesDeferred',
  'textureTilesServed',
  'textureTilesEvicted',
  'textureTilesRefused',
  'textureBytesLastFrame',
  'textureUploadMs',
  'textureUploadPeakMs',
  'textureLevelReads',
  'textureLevelsDecoded',
  'textureLevelCacheBytes',
  'textureScratchBuilds',
  'textureLiveBytes',
  'lightsActive',
  'tyreMarks',
  'shadowPagedMapLights',
  'shadowPagedMapCount',
  'shadowPagedMapPagesRequested',
  'shadowPagedMapPagesAllocated',
  'shadowPagedMapPagesCached',
  'shadowPagedMapPagesRendered',
  'shadowPagedMapPagesEmpty',
  'shadowPagedMapPagesWpoConsidered',
  'shadowPagedMapFreePages',
  'shadowPagedMapLodBias',
  'shadowPagedMapRootsNoted',
  'shadowPagedMapRootsBoxed',
  'shadowPagedMapProjectionPasses',
  'shadowPagedMapOverflowFlags',
  ...PAGED_SHADOW_STAGES,
  'shadowPoolBytes',
  'shadowResolutionBias',
  'gpuLightListsMs',
  'tileLightPoolReserved',
  'tileLightPoolCapacity',
  'tileLightPoolOverflowed',
  'gpuShadowsMs',
  'gpuLightingMs',
  'bounce',
  'reflections',
  'surfaceAtlas',
  'ambientOcclusion',
  'toneTable',
  'owedShown',
  'owedShownVerdict',
  'owedShownCount',
] as const

/** Measurements the engine publishes of every frame beside the host's own counters: `null`
 *  while unmeasured, never absent. */
type HeldMetric = 'clusters' | 'selectedTriangles' | 'residentPages' | 'geometryAllocationBytes'

/** Measurements the host composes when the engine leaves them out: from its stream, or from
 *  their parts. */
type ComposedMetric = 'cacheEvictions' | 'totalSubmittedTriangles'

/** What an engine publishes of its frame: the measurements copied as-is, those it always holds,
 *  and those the host composes. */
export type EngineMetrics = Pick<FrameMetrics, HeldMetric> &
  Partial<Pick<FrameMetrics, (typeof ENGINE_METRIC_KEYS)[number] | ComposedMetric>>
/** Draw counters an engine adds to its metrics. */
export type EngineDrawCounters = {
  drawCalls: number
}
