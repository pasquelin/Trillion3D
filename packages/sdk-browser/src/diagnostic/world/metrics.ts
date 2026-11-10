import { pageIntegrationStats } from '../../geometry/integration/host.ts'
import { pageWorkStats } from '../../geometry/work/host.ts'
import { EngineProfiler } from '../time/telemetry.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { MeasuredWorldOptions } from '../../session/options.ts'
import type { Engine } from '../../session/engine/types.ts'
import type { EngineMetrics } from './metricKeys.ts'
import type { PageStreaming } from '../../geometry/streaming/pageStreamer.ts'

type State = () => {
  loaded: number
  pageBytesRead: number
  streamingError: string | null
}

/** The image's size and cadence, what its cut drew. */
function publishImageMetrics(into: FrameMetrics, from: EngineMetrics) {
  into.rafIntervalMs = from.rafIntervalMs ?? null
  into.displayRefreshMs = from.displayRefreshMs ?? null
  into.renderWidth = from.renderWidth ?? null
  into.renderHeight = from.renderHeight ?? null
  into.coverageReady = from.coverageReady ?? null
  into.coverageBudgetLimited = from.coverageBudgetLimited ?? null
  into.uncoveredTriangles = from.uncoveredTriangles ?? null
  into.drawnTriangles = from.drawnTriangles ?? null
  into.pagesDetached = from.pagesDetached ?? null
  into.frustumRejected = from.frustumRejected ?? null
  into.occluded = from.occluded ?? null
  into.postHidden = from.postHidden ?? null
  into.residencyRequestsWalked = from.residencyRequestsWalked ?? null
  into.residencyUnitsWalked = from.residencyUnitsWalked ?? null
  into.voxelStepsMean = from.voxelStepsMean ?? null
  into.voxelStepsMax = from.voxelStepsMax ?? null
  into.lodLevel = from.lodLevel ?? null
}

/** What became of the image, its number, and the triangles and see-through items it sent. */
function publishVerdictMetrics(into: FrameMetrics, from: EngineMetrics) {
  into.frameHeld = from.frameHeld ?? null
  into.frameVerdict = from.frameVerdict ?? null
  into.frame = from.frame ?? null
  into.image = from.image ?? null
  into.imageAtMs = from.imageAtMs ?? null
  into.drawnBecause = from.drawnBecause ?? null
  into.submittedTriangles = from.submittedTriangles ?? null
  into.transparentMeshes = from.transparentMeshes ?? null
  into.transparentFrustumRejected = from.transparentFrustumRejected ?? null
  into.transparentDrawCalls = from.transparentDrawCalls ?? null
  into.transparentSubmittedTriangles = from.transparentSubmittedTriangles ?? null
}

/** The CPU's and the GPU's times, the device's memory and the geometry pool. */
function publishGpuMetrics(into: FrameMetrics, from: EngineMetrics) {
  into.cpuSelectNodesTested = from.cpuSelectNodesTested ?? null
  into.cpuSubmitMs = from.cpuSubmitMs ?? null
  into.gpuPassMs = from.gpuPassMs ?? null
  into.gpuFrameMs = from.gpuFrameMs ?? null
  into.gpuHostGapMs = from.gpuHostGapMs ?? null
  into.gpuIdleMs = from.gpuIdleMs ?? null
  into.gpuTimer = from.gpuTimer ?? null
  into.tessellationLoss = from.tessellationLoss ?? null
  into.gpuDeviceLost = from.gpuDeviceLost ?? null
  into.vramBytes = from.vramBytes ?? null
  into.gpuAllocatedBytes = from.gpuAllocatedBytes ?? null
  into.gpuAllocatedByLabel = from.gpuAllocatedByLabel ?? null
  into.gpuAllocationsUnknownFormat = from.gpuAllocationsUnknownFormat ?? null
  into.gpuFrameTargetBytes = from.gpuFrameTargetBytes ?? null
  into.geometryPoolBytes = from.geometryPoolBytes ?? null
  into.geometryPoolSlots = from.geometryPoolSlots ?? null
  into.geometryPoolAllocatedBytes = from.geometryPoolAllocatedBytes ?? null
  into.geometryPoolClamp = from.geometryPoolClamp ?? null
  into.geometryPoolSaturated = from.geometryPoolSaturated ?? null
}

/** The texture pool and its tiles. */
function publishTextureMetrics(into: FrameMetrics, from: EngineMetrics) {
  into.texturePoolClamp = from.texturePoolClamp ?? null
  into.texturePoolBytes = from.texturePoolBytes ?? null
  into.texturePoolFormat = from.texturePoolFormat ?? null
  into.texturePoolLayers = from.texturePoolLayers ?? null
  into.textureTilesResident = from.textureTilesResident ?? null
  into.textureResidentBytes = from.textureResidentBytes ?? null
  into.textureTilesRequested = from.textureTilesRequested ?? null
  into.textureTilesAtLevel = from.textureTilesAtLevel ?? null
  into.textureMissingLevels = from.textureMissingLevels ?? null
  into.textureTilesPending = from.textureTilesPending ?? null
  into.textureTilesDeferred = from.textureTilesDeferred ?? null
  into.textureTilesServed = from.textureTilesServed ?? null
  into.textureTilesEvicted = from.textureTilesEvicted ?? null
  into.textureTilesRefused = from.textureTilesRefused ?? null
  into.textureBytesLastFrame = from.textureBytesLastFrame ?? null
  into.textureUploadMs = from.textureUploadMs ?? null
  into.textureUploadPeakMs = from.textureUploadPeakMs ?? null
  into.textureLevelReads = from.textureLevelReads ?? null
  into.textureLevelsDecoded = from.textureLevelsDecoded ?? null
}

/** The textures' last counters, the lights and the shadow maps' counts. */
function publishShadowMetrics(into: FrameMetrics, from: EngineMetrics) {
  into.textureLevelCacheBytes = from.textureLevelCacheBytes ?? null
  into.textureScratchBuilds = from.textureScratchBuilds ?? null
  into.textureLiveBytes = from.textureLiveBytes ?? null
  into.lightsActive = from.lightsActive ?? null
  into.shadowVsmLights = from.shadowVsmLights ?? null
  into.shadowVsmMaps = from.shadowVsmMaps ?? null
  into.shadowVsmPagesRequested = from.shadowVsmPagesRequested ?? null
  into.shadowVsmPagesAllocated = from.shadowVsmPagesAllocated ?? null
  into.shadowVsmPagesCached = from.shadowVsmPagesCached ?? null
  into.shadowVsmPagesRendered = from.shadowVsmPagesRendered ?? null
  into.shadowVsmPagesEmpty = from.shadowVsmPagesEmpty ?? null
  into.shadowVsmPagesWpoConsidered = from.shadowVsmPagesWpoConsidered ?? null
  into.shadowVsmFreePages = from.shadowVsmFreePages ?? null
  into.shadowVsmLodBias = from.shadowVsmLodBias ?? null
  into.shadowVsmRootsNoted = from.shadowVsmRootsNoted ?? null
  into.shadowVsmRootsBoxed = from.shadowVsmRootsBoxed ?? null
  into.shadowVsmProjectionPasses = from.shadowVsmProjectionPasses ?? null
  into.shadowVsmOverflowFlags = from.shadowVsmOverflowFlags ?? null
}

/** The shadows' stage times and memory, and what the lit image's passes publish of themselves. */
function publishLitMetrics(into: FrameMetrics, from: EngineMetrics) {
  into.shadowVsmInvalidationMs = from.shadowVsmInvalidationMs ?? null
  into.shadowVsmMarkingMs = from.shadowVsmMarkingMs ?? null
  into.shadowVsmPageManagementMs = from.shadowVsmPageManagementMs ?? null
  into.shadowVsmRenderMs = from.shadowVsmRenderMs ?? null
  into.shadowVsmProjectionMs = from.shadowVsmProjectionMs ?? null
  into.shadowPoolBytes = from.shadowPoolBytes ?? null
  into.shadowResolutionBias = from.shadowResolutionBias ?? null
  into.gpuLightListsMs = from.gpuLightListsMs ?? null
  into.tileLightPoolReserved = from.tileLightPoolReserved ?? null
  into.tileLightPoolCapacity = from.tileLightPoolCapacity ?? null
  into.tileLightPoolOverflowed = from.tileLightPoolOverflowed ?? null
  into.gpuShadowsMs = from.gpuShadowsMs ?? null
  into.gpuLightingMs = from.gpuLightingMs ?? null
  into.bounce = from.bounce ?? null
  into.reflections = from.reflections ?? null
  into.surfaceCache = from.surfaceCache ?? null
  into.ambientOcclusion = from.ambientOcclusion ?? null
  into.toneTable = from.toneTable ?? null
}

/** Copies every measurement of `ENGINE_METRIC_KEYS` into the host sample, in its order: `null` when
 *  that engine does not hold it. Each by name, in six runs of the list for the size of a function: a
 *  walk of the list takes a keyed store and a keyed load per key, a hundred a frame, ten times these.
 *  The list is then no code the page loads, and `metrics.test.ts` holds these to it. */
function publishEngineMetrics(into: FrameMetrics, from: EngineMetrics) {
  publishImageMetrics(into, from)
  publishVerdictMetrics(into, from)
  publishGpuMetrics(into, from)
  publishTextureMetrics(into, from)
  publishShadowMetrics(into, from)
  publishLitMetrics(into, from)
}

/** The host sample before any frame: every measurement `null` — not held —, none zero but the
 *  frame time and the counts the open carries in. */
export const UNMEASURED: FrameMetrics = {
  rafIntervalMs: null,
  displayRefreshMs: null,
  cpuFrameMs: 0,
  cpuSelectNodesTested: null,
  cpuSubmitMs: null,
  drawCalls: null,
  clusters: null,
  selectedTriangles: null,
  residentPages: null,
  geometryAllocationBytes: null,
  vramBytes: null,
  pageLoads: 0,
  pageBytesRead: 0,
  pagesDetached: null,
  cacheEvictions: null,
  occluded: null,
  postHidden: null,
  residencyRequestsWalked: null,
  residencyUnitsWalked: null,
  voxelStepsMean: null,
  voxelStepsMax: null,
  gpuPassMs: null,
  gpuFrameMs: null,
  gpuHostGapMs: null,
  gpuIdleMs: null, // device idle between two images (#1451)
  gpuTimer: null,
  tessellationLoss: null,
  gpuDeviceLost: null,
  uncoveredTriangles: null,
  drawnTriangles: null,
  lightsActive: null,
  shadowVsmLights: null,
  shadowVsmMaps: null,
  shadowVsmPagesRequested: null,
  shadowVsmPagesAllocated: null,
  shadowVsmPagesCached: null,
  shadowVsmPagesRendered: null,
  shadowVsmPagesEmpty: null,
  shadowVsmPagesWpoConsidered: null,
  shadowVsmFreePages: null,
  shadowVsmLodBias: null,
  shadowVsmRootsNoted: null,
  shadowVsmRootsBoxed: null,
  shadowVsmProjectionPasses: null,
  shadowVsmOverflowFlags: null,
  shadowVsmInvalidationMs: null,
  shadowVsmMarkingMs: null,
  shadowVsmPageManagementMs: null,
  shadowVsmRenderMs: null,
  shadowVsmProjectionMs: null,
  shadowPoolBytes: null,
  shadowResolutionBias: null,
  tileLightPoolReserved: null,
  tileLightPoolCapacity: null,
  tileLightPoolOverflowed: null,
  gpuLightListsMs: null,
  gpuShadowsMs: null,
  gpuLightingMs: null,
  bounce: null,
  reflections: null,
  surfaceCache: null,
  ambientOcclusion: null,
  toneTable: null,
  texturePoolBytes: null,
  texturePoolFormat: null,
  textureResidentBytes: null,
  textureBytesLastFrame: null,
  pagesChecked: null,
  pageCheckMs: null,
}

/** The host sample of `engine`'s frames: `fillMetrics` copies the last frame's into it. */
export function createExplorerMetrics(
  engine: Engine,
  metadata: ClusterManifest,
  options: MeasuredWorldOptions,
  streamer: PageStreaming,
  loaded: number,
  pageBytesRead: number,
  state: State,
) {
  const metricsScratch: FrameMetrics = { ...UNMEASURED, pageLoads: loaded, pageBytesRead }
  const profiler = new EngineProfiler()
  profiler.setMetadata(metadata)
  if (options.logInterval && options.logInterval > 0) profiler.startAutoLog(options.logInterval)
  const fillMetrics = () => {
    const { loaded, pageBytesRead, streamingError } = state()
    const published = engine.metrics()
    const stream = streamer.stats()
    // Every measurement the engine publishes as-is, in contract order: `null` means "not
    // held by this engine", never "zero". The held-frame flag is part of that — without this
    // copy, `explorer.render()` published `null` while the engine had in fact held the frame.
    publishEngineMetrics(metricsScratch, published)
    metricsScratch.streamingError = streamingError
    metricsScratch.clusters = published.clusters
    metricsScratch.selectedTriangles = published.selectedTriangles
    metricsScratch.residentPages = published.residentPages
    metricsScratch.geometryAllocationBytes = published.geometryAllocationBytes
    metricsScratch.cacheEvictions = published.cacheEvictions ?? stream.evictions
    // A composed total exists only if each of its parts is counted: an engine that does not
    // count its transparent pass leaves the total at `null`, otherwise the opaque pass alone
    // would pass for the exact count of the frame.
    metricsScratch.totalSubmittedTriangles =
      published.totalSubmittedTriangles ??
      (published.submittedTriangles == null || published.transparentSubmittedTriangles == null
        ? null
        : published.submittedTriangles + published.transparentSubmittedTriangles)
    metricsScratch.pageLoads = stream.loaded || loaded
    metricsScratch.pageBytesRead = stream.bytesRead || pageBytesRead
    metricsScratch.pagesRequested = stream.requested
    metricsScratch.pagesLoading = stream.loading
    metricsScratch.cacheHits = stream.hits
    metricsScratch.cacheMisses = stream.misses
    metricsScratch.drawCalls = published.drawCalls
    const work = pageWorkStats()
    metricsScratch.pagesChecked = work.checked
    metricsScratch.pageCheckMs = work.checkMs
    const integration = pageIntegrationStats()
    metricsScratch.pagesPlannedOffThread = integration.offThread
    metricsScratch.pagePlanMs = integration.planMs
    // The queue's numbers this frame, read once: the trace reads them from here.
    return stream
  }
  return { metricsScratch, profiler, fillMetrics }
}
