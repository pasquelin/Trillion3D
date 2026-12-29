import { disposePlanarReflections } from '../../modules/planarReflections/engine.ts'
import { disposeTiming } from '../prepare/timing.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { disposeMarkedDepth } from '../render/encodeMarkedDepth.ts'
import { dropAtmosphere } from '../render/encodeAtmosphere.ts'
import { DEFORMATION_PASS } from '../../modules/deformation/labels/engine.ts'
import { releaseLightProfiles } from '../../modules/lightProfiles/engine.ts'
import { releaseLightPatterns } from '../../modules/lightPatterns/engine.ts'
import { releaseRectLightAtlas } from '../../modules/rectLightPictures/engine.ts'
import { disposeOitDebug } from '../../blend/oit/oitDebug.ts'
import { disposeMeshEdges } from '../../visibility/passes/meshEdges.ts'
import { disposePagedShadowVisualizeView } from '../../lighting/shadows/pagedShadow/debug/visualizeHeld.ts'
import { releaseAmbientCubemap } from '../../lighting/deferred/ambientCubemapFrame.ts'
import { disposeSurfaceRewrite } from '../../lighting/deferred/surfaceOverride.ts'
import { releaseMoverList } from '../../lighting/movers/moverList.ts'
import { releaseLightShapes } from '../../lighting/lightShape/frame.ts'
import { releaseToonTables } from '../../lighting/toon/buffer.ts'
import { disposeRootWorlds } from '../../placement/roots/rootWorlds.ts'
import { disposeRootBoxes } from '../../placement/roots/rootBoxes.ts'
import { disposeTreeLeaves } from '../../placement/tree/treeLeaves.ts'
import { disposeVis, dropGpuSelection } from './drops.ts'
import { graphReadAtOpen } from '../prepare/lateActors.ts'
import { releaseTargets } from '../prepare/targets.ts'
import { disposeBlendResources } from '../../blend/resources.ts'
import { releaseObjectShadowDraw } from '../../blend/objectShadow/objectShadowDraw.ts'
import { releaseRadianceMark } from '../../blend/radianceMark.ts'
import { releaseTranslucencyPasses } from '../../blend/translucencyRelease.ts'
import { directLightTimings, passOwnMs } from '../../diagnostic/time/stage/mapping.ts'
import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'
import { lastProgramAsked, programsAsked } from '../../lighting/deferred/compileLedger.ts'
import { DEVICE_ANSWERS } from '../../diagnostic/why/names.ts'
import { timerSamples } from '../../diagnostic/time/gpu/cadence.ts'
import { HELD_EMPTY_VERDICTS } from '../../../../sdk-core/src/contracts/metrics.ts'
import { markWebgpuLost } from './lost.ts'
import { releaseHostLists } from './hostLists.ts'
import { releaseParticles } from '../../modules/particles/gpu/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { EngineDrawCounters, EngineMetrics } from '../../diagnostic/world/metricKeys.ts'
import type { TextureFrameMetrics } from '../../../../sdk-core/src/texture/metricsContracts.ts'
import { releaseSlotsHeld, slotMetric } from '../slots/run.ts'
import { SLOT_METRIC_KEYS } from '../slots/passSlot.ts'
import { toneTableMetrics } from '../../lighting/toneLut.ts'
import { pagedShadowFrameMetrics } from '../../lighting/shadows/pagedShadow/frame/pagedShadowStats.ts'
import { releaseEnginePagedShadow } from '../../lighting/shadows/pagedShadow/frame/pagedShadowRelease.ts'
import { releaseShadowCasters } from '../../lighting/shadows/casters/release.ts'
import { disposeViewPasses, releaseWebgpuView, useWebgpuView } from '../backend/state/viewSwitch.ts'
import type { WebgpuView } from '../backend/state/view.ts'
import { transparentCounts } from '../backend/state/transparentCounts.ts'
import {
  attempt,
  destroyAllRetired,
  destroyRetired,
  retire,
  runAll,
} from '../../gpu/core/frameRetire.ts'
import { bounceState } from '../backend/state/bounce.ts'
import { viewTargetBytes } from '../backend/state/gpu.ts'
import { releaseViewProbes } from '../../lighting/bounce/screen/settingsOf.ts'
import { disposeDistanceFields } from '../../lighting/distanceField/frame.ts'
import { disposeSurfaceAtlas, surfaceAtlasMetrics } from '../../lighting/surfaceAtlas/frame.ts'
import {
  disposeBakedLightVolume,
  disposeBakedLightVolumeVisualize,
} from '../../modules/bakedLight/engine.ts'
import { releaseUnlitLights } from '../render/captureLights.ts'
import { disposeHzbOcclusion } from '../../visibility/hzbOcclusion/hzbOcclusion.ts'
import { restFrameRecords } from '../frameRecord.ts'
import { dropCaptureRing } from '../../gpu/core/heldReadback.ts'
import type { ImageDelay } from '../loop/imageDelay.ts'
import { owedShownOf } from '../loop/slotShown.ts'
import { FRAME_VERDICTS } from '../../diagnostic/why/names.ts'
import type { ScaleControl } from '../scale/scaleControl.ts'
import { marksHeldIn } from '../../../../sdk-core/src/modules/marks/ring/engine.ts'

/** Geometry bytes beside the page pool: the float pool's three lists. */
export function vertexBytesOf(
  vis: Pick<WebgpuPagesRuntime['vis'], 'concatPos' | 'concatUv' | 'vertexPool'>,
) {
  const normals = vis.vertexPool?.normalBytes ?? 0 // the pool's normal atlas
  return (vis.concatPos?.size ?? 0) + (vis.concatUv?.size ?? 0) + normals
}

/** What the engine publishes of a frame: the contract's, the deformation's time beside it. */
export type PublishedMetrics = EngineMetrics &
  EngineDrawCounters & { gpuDeformationMs?: number | null }
type GpuPageCacheStats = ReturnType<NonNullable<WebgpuPagesRuntime['gpu']['cache']>['stats']>
type VoxelStepCounts = ReturnType<NonNullable<WebgpuPagesRuntime['vis']['voxelSteps']>['stats']>
type TilePoolMetrics = ReturnType<NonNullable<WebgpuPagesRuntime['lights']['tiles']>['poolMetrics']>

/**
 * The frame's metrics, the caller's own copy. Written by name into an object of `held`, one per set
 * of keys since the textures' and the light tiles' come and go, then copied: a hundred keys assembled
 * by spreads and `Object.assign` cost several times this and leave a dictionary. The order of the writes
 * is the order of the keys. A caller without `held` lays the object out anew.
 */
export function metricsOf(rt: WebgpuPagesRuntime, held: PublishedMetrics[] = []) {
  const { textures } = rt.vis,
    { tiles } = rt.lights
  const out = (held[(textures ? 1 : 0) | (tiles ? 2 : 0)] ??= {} as PublishedMetrics)
  const stats = rt.gpu.cache?.stats(),
    steps = rt.vis.voxelSteps?.stats()
  writeImageMetrics(rt, out)
  writeDrawnMetrics(rt, stats, out)
  if (textures) writeTextureMetrics(textures.metrics(), out)
  writeGpuTimes(rt, out)
  writeLedgerMetrics(rt.gpu, out)
  writePoolMetrics(rt, out)
  writeWorldGraphMetrics(rt, out)
  writeLightMetrics(rt, steps, out)
  if (tiles) writeTileMetrics(tiles.poolMetrics(), out)
  pagedShadowFrameMetrics(rt, out.gpuPassMs, out)
  writeTransparentMetrics(rt, out)
  return { ...out }
}

/** The geometry pool's size, slots and pressure, and the texture pool's clamp. */
function writePoolMetrics(rt: WebgpuPagesRuntime, out: PublishedMetrics) {
  const { geometryPool, texturePools } = rt.setup
  out.geometryPoolBytes = geometryPool.budgetBytes
  out.geometryPoolSlots = geometryPool.slots
  out.geometryPoolAllocatedBytes = geometryPool.allocatedBytes
  out.geometryPoolClamp = geometryPool.clamp
  out.geometryPoolSaturated = Math.max(0, rt.services.residencySets.keepCount - geometryPool.slots)
  out.texturePoolClamp = texturePools?.pool.clamp ?? null
}

/** The world HLOD's records, those its actors stand for (`worldRoots.ts`, `graph`) and those read
 *  before the session's first image, which a head read later never adds to. */
function writeWorldGraphMetrics(rt: WebgpuPagesRuntime, out: PublishedMetrics) {
  const graph = rt.context.worldRoots?.graph
  out.worldGraphBytes = graph?.standing ?? 0
  out.worldGraphReadBytes = graphReadAtOpen(rt) ?? graph?.read ?? 0
}

/** What the device's ledger counts: the bytes allocated, in all and by label, the allocations of a
 *  format it does not know, and the view targets' bytes. */
function writeLedgerMetrics(gpu: WebgpuPagesRuntime['gpu'], out: PublishedMetrics) {
  const ledger = gpuDeviceLedgerOf(gpu.device)?.snapshot()
  out.gpuAllocatedBytes = ledger?.bytes ?? null
  out.gpuAllocatedByLabel = ledger?.byLabel ?? null
  out.gpuAllocationsUnknownFormat = ledger?.unknownFormats ?? null
  out.gpuFrameTargetBytes = viewTargetBytes(gpu) || null
}

const isDeformation = (pass: { name: string }) => pass.name === DEFORMATION_PASS

/** The see-through items of the image: meshes shown, outside the view, draw calls, triangles
 *  sent. */
function writeTransparentMetrics(rt: WebgpuPagesRuntime, out: PublishedMetrics) {
  const blend = transparentCounts(rt)
  out.transparentMeshes = blend.visibleMeshes
  out.transparentFrustumRejected = blend.frustumRejected
  out.transparentDrawCalls = blend.drawCalls
  out.transparentSubmittedTriangles = blend.submittedTriangles
}

/** Whether the main view's image was held, what became of it and why it was drawn (`recordDrawn`,
 *  `../../diagnostic/why/image.ts`), and its number, the one the frame's time names it by, with its
 *  number and time in the world (`beginTimingFrame`); the display's cadence, from the clock the
 *  render-scale budget reads (`frame/scale/scaleControl.ts`), and the size every pass up to the
 *  temporal resolve drew this image at (`drawFrameAt`). */
function writeImageMetrics(rt: WebgpuPagesRuntime, out: PublishedMetrics) {
  const { run, timing, gpu, services } = rt
  out.coverageReady = services.bootstrapState.ready
  out.coverageBudgetLimited = run.coverageBudgetLimited
  out.frameHeld = run.frameHeld
  out.besideAwaited = run.besideAwaited
  out.frameVerdict = run.frameVerdict
  out.frame = timing.mainFrame
  out.image = timing.mainImage
  out.imageAtMs = timing.mainAtMs
  writeDelayMetrics(run.delay, out)
  writeOwedShown(run, out)
  out.drawnBecause = run.drawnBecause
  writeCadenceMetrics(rt.views.main.scale, out)
  out.renderWidth = gpu.targetSize[0]
  out.renderHeight = gpu.targetSize[1]
  writeHeldMetrics(rt, out)
}

/** The images drawn for their slot put on the canvas since the frame before told them, as this
 *  frame tells them (`owedShownOf`): the newest, the verdict they tell, how many. Read only: every
 *  reader of the frame's metrics reads the same. */
function writeOwedShown(run: WebgpuPagesRuntime['run'], out: PublishedMetrics) {
  const shown = owedShownOf(run)
  out.owedShown = shown?.image ?? null
  out.owedShownVerdict = shown ? FRAME_VERDICTS[shown.verdict] : null
  out.owedShownCount = shown?.count ?? null
}

/** The display's cadence from the clock the render-scale budget reads, and the frame pace's: the
 *  whole refreshes it begins the frames apart (`ScaleControl.cadence`, null till the refresh is
 *  measured) and the refreshes the main images' misses moved the phase by (`../framePaceFlight.ts`
 *  `behind`). */
function writeCadenceMetrics(scale: ScaleControl, out: PublishedMetrics) {
  out.rafIntervalMs = scale.frameIntervalMs
  out.displayRefreshMs = scale.refreshMs
  out.cadenceTicks = scale.refreshMs === null ? null : scale.cadence
  out.missedRefreshes = scale.flight.missed
}

/** The time the last image put on the canvas took from its world's step, and the last the device
 *  answered for (`../loop/imageDelay.ts`): `null` where none is known. */
function writeDelayMetrics({ toCanvas, toDone }: ImageDelay, out: PublishedMetrics) {
  out.stepToCanvasMs = Number.isNaN(toCanvas) ? null : toCanvas
  out.stepToDoneMs = Number.isNaN(toDone) ? null : toDone
}

/** The main view's images held empty, in all and by answer, and the answer holding it now
 *  (`noteHeldEmpty`); the programs its device was asked since the first image was shown
 *  (`programsAsked`, none before it) and the last one's label; the images cut at their fills and
 *  their parts (`takeImage`). Integers and names already made: nothing is built. */
function writeHeldMetrics({ run, gpu }: WebgpuPagesRuntime, out: PublishedMetrics) {
  out.imagesHeldEmpty = run.imagesHeldEmpty
  out.heldEmptyByAnswer = run.heldEmptyByAnswer
  out.heldOn = HELD_EMPTY_VERDICTS.has(run.frameVerdict) ? DEVICE_ANSWERS[run.heldEmptyOn] : null
  const late = run.initialLoad ? 0 : programsAsked(gpu.device) - run.programsAskedBefore
  out.programsAskedLate = late
  out.lastProgramAskedLate = late > 0 ? lastProgramAsked(gpu.device) : null
  out.imagesCut = run.imagesCut
  out.imageCutParts = run.imageCutParts
}

/** What the cut drew of the image, what its pages hold, and what the streaming's requests walked. */
function writeDrawnMetrics(
  { run, vis, services }: WebgpuPagesRuntime,
  stats: GpuPageCacheStats | undefined,
  out: PublishedMetrics,
) {
  const pending = !run.gpuMetricsReady
  out.clusters = pending ? null : run.visible
  out.selectedTriangles = run.selectedTriangles
  out.uncoveredTriangles = null
  // The cut's drawn list is taken after both its occlusion passes: what it selected is drawn.
  out.drawnTriangles = run.selectedTriangles
  out.residentPages = stats?.residentPages ?? 0
  out.cacheEvictions = stats?.evictions ?? 0
  out.geometryAllocationBytes = (stats?.allocatedBytes ?? 0) + vertexBytesOf(vis)
  out.frustumRejected = run.frustumRejected
  out.occluded = run.occluded
  out.postHidden = run.postHidden
  out.residencyRequestsWalked = services.residency.counters.walkedRequests
  out.residencyUnitsWalked = services.residency.counters.walkedUnits
  out.lodLevel = run.lodLevel
  out.submittedTriangles = pending ? null : run.submittedTriangles
  out.totalSubmittedTriangles = pending ? null : run.submittedTriangles
}

/** The streamer's texture metrics, each by name. */
function writeTextureMetrics(m: TextureFrameMetrics, out: PublishedMetrics) {
  out.texturePoolBytes = m.texturePoolBytes
  out.texturePoolFormat = m.texturePoolFormat
  out.texturePoolLayers = m.texturePoolLayers
  out.textureTilesResident = m.textureTilesResident
  out.textureResidentBytes = m.textureResidentBytes
  out.textureTilesRequested = m.textureTilesRequested
  out.textureTilesAtLevel = m.textureTilesAtLevel
  out.textureMissingLevels = m.textureMissingLevels
  out.textureTilesPending = m.textureTilesPending
  out.textureTilesDeferred = m.textureTilesDeferred
  out.textureTilesServed = m.textureTilesServed
  out.textureTilesEvicted = m.textureTilesEvicted
  out.textureTilesRefused = m.textureTilesRefused
  out.textureBytesLastFrame = m.textureBytesLastFrame
  out.textureUploadMs = m.textureUploadMs
  out.textureUploadPeakMs = m.textureUploadPeakMs
  out.textureLevelReads = m.textureLevelReads
  out.textureLevelsDecoded = m.textureLevelsDecoded
  out.textureLevelCacheBytes = m.textureLevelCacheBytes
  out.textureScratchBuilds = m.textureScratchBuilds
  out.textureLiveBytes = m.textureLiveBytes
}

/** The CPU's and the GPU's times of the image, the timer's state and a lost device's cause. A
 *  timer its last reader closed samples no image more (`timerSamples`): every GPU time reads null,
 *  as with no reader. */
function writeGpuTimes({ run, vis, timing }: WebgpuPagesRuntime, out: PublishedMetrics) {
  const timer = timing.gpuTiming?.stats() ?? null
  const sampling = timerSamples(timer)
  const deformation = sampling ? timing.lastGpuPassMs?.passes.find(isDeformation) : undefined
  out.cpuSubmitMs = timing.lastSubmitMs
  out.gpuPassMs = sampling ? timing.lastGpuPassMs : null
  out.gpuDeformationMs = deformation ? passOwnMs(deformation) : null
  out.gpuFrameMs = sampling ? timing.lastGpuFrameMs : null
  out.gpuHostGapMs = sampling ? timing.lastGpuHostGapMs : null
  out.gpuIdleMs = sampling ? timing.lastGpuIdleMs : null
  out.gpuTimer = timer
  out.tessellationLoss = vis.gpuRaster?.tessellation?.losses.stats() ?? null
  out.gpuDeviceLost = run.lostCause ?? null
  out.vramBytes = null
}

/** The draw calls, the voxel trace's steps, the lights, and what the lit image's passes publish of
 *  themselves: the bounce's, the surface atlas's, the reflections', the ambient occlusion's and the
 *  tone table's, and the direct light's times, read of the sample `writeGpuTimes` published. The
 *  steps are the GPU's last sampled counts: `null` when it counted nothing, never an unmeasured 0. */
function writeLightMetrics(
  rt: WebgpuPagesRuntime,
  steps: VoxelStepCounts | undefined,
  out: PublishedMetrics,
) {
  const { run, gpu, lights } = rt
  out.drawCalls = run.gpuDrawCalls
  out.voxelStepsMean = steps?.mean ?? null
  out.voxelStepsMax = steps?.max ?? null
  out.lightsActive = lights.lightsActive
  out.tyreMarks = marksHeldIn(rt.context.marksGate)
  out.bounce = bounceState(rt.bounce)
  out.surfaceAtlas = surfaceAtlasMetrics(rt)
  out.reflections = gpu.reflection?.census.metrics() ?? null
  // The pass slots' metrics, in the contract's key order, each as its code reads it, or as its row
  // reads it while the code is absent (`slotMetric`).
  for (const key of SLOT_METRIC_KEYS) out[key] = slotMetric(rt, key)
  out.toneTable = toneTableMetrics(gpu.deferred?.toneLut) ?? null
  const direct = directLightTimings(out.gpuPassMs)
  out.gpuLightListsMs = direct.gpuLightListsMs
  out.gpuShadowsMs = direct.gpuShadowsMs
  out.gpuLightingMs = direct.gpuLightingMs
}

/** The light tiles' pool, where the tiles are made. */
function writeTileMetrics(pool: TilePoolMetrics, out: PublishedMetrics) {
  out.tileLightPoolReserved = pool.tileLightPoolReserved
  out.tileLightPoolCapacity = pool.tileLightPoolCapacity
  out.tileLightPoolOverflowed = pool.tileLightPoolOverflowed
}

/** The passes that make the image after the lighting resolve, released: the deferred resolve,
 *  every view's own passes (`disposeViewPasses`), the guides, the particles, the frame difference
 *  and the atmosphere, with the one made aside. The sampled lighting's are its code's (`releaseSlotsHeld`). */
function disposeImagePasses(gpu: WebgpuPagesRuntime['gpu']) {
  if (gpu.device) disposeSurfaceRewrite(gpu.device)
  gpu.deferred?.dispose()
  disposeViewPasses(gpu, gpu.device)
  gpu.guides?.dispose()
  gpu.guides = undefined
  releaseParticles(gpu)
  gpu.frameDifference?.dispose()
  gpu.frameDifference = undefined
  dropAtmosphere(gpu)
}

/** Runs each of `steps` on `rt`, whatever another threw (`runAll`: the first error thrown once all
 *  ran). */
const runAllOn = (rt: WebgpuPagesRuntime, steps: readonly ((rt: WebgpuPagesRuntime) => void)[]) =>
  runAll(steps.map((step) => () => step(rt)))

/** The cut's resources: rays, fields, deformation, the GPU selection, the visibility and the targets. */
function disposeCut(rt: WebgpuPagesRuntime) {
  runAllOn(rt, [
    (rt) => (rt.rays?.dispose(), (rt.rays = undefined)),
    disposeDistanceFields,
    disposeSurfaceAtlas,
    disposeBakedLightVolumeVisualize,
    disposeBakedLightVolume,
    disposeTiming,
    ({ vis }) => (vis.pooledDeformation?.table.destroy(), (vis.pooledDeformation = undefined)),
    ({ vis }) => (vis.deformedEntries?.table?.destroy(), (vis.deformedEntries = undefined)),
    ({ vis }) => (vis.deformationCompute?.dispose(), (vis.deformationCompute = undefined)),
    dropGpuSelection,
    // A cut a growth made beside the running one, never adopted, and the one an empty session
    // keeps for its first roots go with it.
    (rt) => {
      if (rt.growth?.ready && !rt.growth.ready.inPlace) rt.growth.ready.cut.dispose()
      rt.growth?.spare?.dispose()
      rt.growth = undefined
    },
    disposeVis,
    releaseTargets,
  ])
}

/** The blend state's tables, rows and resources, each step whatever another threw (`runAllOn`). */
function disposeBlend(rt: WebgpuPagesRuntime) {
  const { blendState } = rt
  blendState.table = undefined
  blendState.kernels = undefined
  // None retired among none: the counts read zero drawn (`drawnBlendItems`).
  blendState.retiredItems = 0
  runAllOn(rt, [
    () => (blendState.compaction?.dispose(), (blendState.compaction = undefined)),
    () => {
      // Its rows no longer read by a blend item (`PlacementRows.blended`).
      for (const { placement } of blendState.blendGpu) if (placement) delete placement.rows.blended
      blendState.blendGpu.length = 0
      blendState.dirtySpans.clear()
      blendState.visibleBlend.length = 0
    },
    ({ setup }) => setup.pagedBlendCopies.clear(),
    () => disposeBlendResources(blendState),
    releaseObjectShadowDraw,
    releaseRadianceMark,
    ({ gpu }) => gpu.device && releaseTranslucencyPasses(gpu.device),
  ])
}

/** The image passes, the light tiles and shadows, the bounce, the roots and the light buffers. The
 *  sky's word followed and all it holds are its code's, given back with it (`releaseSlotsHeld`,
 *  `releaseSky`). */
function disposeLighting(rt: WebgpuPagesRuntime) {
  runAllOn(rt, [
    ({ gpu }) => disposeImagePasses(gpu),
    ({ lights }) => lights.tiles?.dispose(),
    releaseEnginePagedShadow,
    ({ lights }) => releaseShadowCasters(lights),
    // The probes and the bounce's own caches are its code's, given back with it (`releaseSlotsHeld`).
    ({ bounce }) => releaseViewProbes(bounce),
    releaseMoverList,
    (rt) => rt.compose?.gpu?.dispose(),
    disposeRootWorlds,
    disposeRootBoxes,
    disposeHzbOcclusion,
    disposeTreeLeaves,
    releaseUnlitLights,
    releaseLightPatterns,
    releaseLightProfiles,
    releaseRectLightAtlas,
    disposePagedShadowVisualizeView,
    disposeOitDebug,
    disposeMeshEdges,
    releaseAmbientCubemap,
    releaseLightShapes,
    ({ run }) => releaseToonTables(run),
    ({ lights }) => (lights.buffer?.destroy(), (lights.buffer = undefined)),
    ({ lights }) => (lights.sunRanks?.destroy(), (lights.sunRanks = undefined)),
  ])
}

/** Releases the resources of `view` and frees at once what its passes retired (its temporal history, its view probes): the view's
 *  last image was submitted or read, and no image being encoded names them, so they wait for no later frame's submit — which a page
 *  that draws no more never makes. */
export function releaseViewNow(rt: WebgpuPagesRuntime, view: WebgpuView) {
  releaseWebgpuView(rt, view)
  if (rt.gpu.device) destroyRetired(rt.gpu.device)
}

/**
 * Releases every GPU resource, each step whatever another threw (`runAllOn`): the session's
 * encoders settle and what it retired goes last whatever happened (`destroyAllRetired`) — the
 * world's device outlives the session, and one encoder of it left open would hold every resource
 * retired on that device from then on: nothing replaced would ever be destroyed again. Never
 * throws: the promise settles once the cache closed and the trace queue drained, refused with the
 * first error.
 */
export function disposeWebgpuPages(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  let closing: unknown
  const failure = attempt(() =>
    runAllOn(rt, [
      // Disposed, it presents nothing any more: the same withdrawal as a loss, surface included.
      (rt) => markWebgpuLost(rt),
      // The main view's resources are released below; a capture under way releases its own view.
      disposePlanarReflections,
      // The sky meshes' cube, before the persistent views below release its faces' views whole:
      // the sky's release after them (`releaseSky`) would give those views up a second time.
      (rt) => skyCode()?.disposeSkyMeshes(rt),
      disposeMarkedDepth,
      // Released without a walk of the retire list each: the last step frees what they retired.
      (rt) =>
        runAll(rt.views.persistent.splice(0).map((view) => () => releaseWebgpuView(rt, view))),
      (rt) => useWebgpuView(rt, rt.views.main),
      ({ run }) => run.gate.release(),
      ({ services }) => services.residency.quietPending(),
      disposeCut,
      releaseHostLists,
      disposeBlend,
      // Its zero words, which no holder of the session gives back: retired, destroyed with the rest.
      ({ gpu }) => {
        if (device && gpu.zeroUv) retire(device, gpu.zeroUv)
        gpu.zeroUv = undefined
      },
      ({ capture }) => capture.surfaceCapture?.dispose(),
      disposeLighting,
      // What the pass slots' code holds of the session itself, its views' given back above.
      releaseSlotsHeld,
      ({ gpu }) => {
        const { cache } = gpu
        gpu.cache = undefined
        closing = cache?.dispose()
      },
      () => device && destroyAllRetired(device),
      () => device && dropCaptureRing(device),
      // What the frames wrote in place at the modules' top names this session no more.
      restFrameRecords,
      ({ diag }) => diag.drainTraceNow(),
    ]),
  )
  return Promise.resolve(closing).then(
    () => {
      if (failure) throw failure.error
    },
    (closeError: unknown) => {
      throw failure ? failure.error : closeError
    },
  )
}
