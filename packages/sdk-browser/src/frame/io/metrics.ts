import { disposePlanarReflections } from '../render/encodePlanarReflection.ts'
import { disposeTiming } from '../prepare/timing.ts'
import { disposeSkyMeshes } from '../render/encodeSkyMeshes.ts'
import { disposeCustomDepth } from '../render/encodeCustomDepth.ts'
import { disposeSampledLights } from '../../lighting/manyLightsSampled/frame.ts'
import { disposeSampledVolumes } from '../../lighting/manyLightsSampled/volumeFrame.ts'
import { disposeSampledHair } from '../../lighting/manyLightsSampled/hairFrame.ts'
import { DEFORMATION_PASS } from '../../deformation/pass.ts'
import { releaseLightProfiles } from '../../lighting/lightProfile/frame.ts'
import { releaseRectLightAtlas } from '../../lighting/rectLightAtlas/frame.ts'
import { disposeRectLightAtlasDebug } from '../../lighting/rectLightAtlas/debug.ts'
import { disposeLightProfileDebug } from '../../lighting/lightProfile/debug.ts'
import { disposeShadowCasterBounds } from '../../lighting/shadows/vsm/debug/casterBounds.ts'
import { disposeOitDebug } from '../../blend/oit/oitDebug.ts'
import { disposeClipmapStats } from '../../lighting/shadows/vsm/debug/clipmapStats.ts'
import { disposeLightGridDebug } from '../../lighting/tiles/debug/gridDebug.ts'
import { disposeTranslucencyVolumeDebug } from '../../lighting/translucency/debug.ts'
import { disposeCloudShadowDebug } from '../render/encodeCloudShadowDebug.ts'
import { disposeClusterStats } from '../../lighting/shadows/vsm/debug/clusterStats.ts'
import { disposeClipmapVirtualSpace } from '../../lighting/shadows/vsm/debug/clipmapVirtual.ts'
import { disposeVsmVisualizeView } from '../../lighting/shadows/vsm/debug/visualizeView.ts'
import { releaseAmbientCubemap } from '../../lighting/deferred/ambientCubemapFrame.ts'
import { releaseLightShapes } from '../../lighting/lightShape/frame.ts'
import { releaseToonTables } from '../../lighting/toon/buffer.ts'
import { disposeRootWorlds } from '../../placement/roots/rootWorlds.ts'
import { disposeRootBoxes } from '../../placement/roots/rootBoxes.ts'
import { disposeTreeLeaves } from '../../placement/tree/treeLeaves.ts'
import { disposeVis, dropGpuSelection } from './drops.ts'
import { releaseTargets } from '../prepare/targets.ts'
import { disposeBlendResources } from '../../blend/resources.ts'
import { releaseObjectShadowDraw } from '../../blend/objectShadow/objectShadowDraw.ts'
import { directLightTimings, passOwnMs } from '../../diagnostic/time/stage/mapping.ts'
import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'
import { markWebgpuLost } from './lost.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { ambientOcclusionMetrics } from '../../lighting/ao/frame.ts'
import { toneTableMetrics } from '../../lighting/toneLut.ts'
import { vsmFrameMetrics } from '../../lighting/shadows/vsm/frame/vsmStats.ts'
import { releaseEngineVsm } from '../../lighting/shadows/vsm/frame/engineVsm.ts'
import { releaseShadowCasters } from '../../lighting/shadows/casters/release.ts'
import { disposeViewPasses, releaseWebgpuView, useWebgpuView } from '../backend/state/viewSwitch.ts'
import type { WebgpuView } from '../backend/state/view.ts'
import { transparentCounts } from '../backend/state/transparentCounts.ts'
import { attempt, destroyAllRetired, destroyRetired, runAll } from '../../gpu/core/frameRetire.ts'
import { bounceState } from '../backend/state/bounce.ts'
import { viewTargetBytes } from '../backend/state/gpu.ts'
import { releaseIrradianceField } from '../../lighting/bounce/irradianceField/cache.ts'
import { releaseTranslucencyCache } from '../../lighting/translucencyGi/cache.ts'
import { disposeDistanceFields } from '../../lighting/distanceField/frame.ts'
import { disposeHairStrands } from '../../hair/frame.ts'
import { disposeSurfaceCache, surfaceCacheMetrics } from '../../lighting/surfaceCache/frame.ts'
import { disposeVolumetricLightmap } from '../../lighting/volumetricLightmap/frame.ts'
import { disposeVolumetricLightmapVisualize } from '../../lighting/volumetricLightmap/visualize.ts'
import { disposeSkyModule } from '../render/encodeCloudsSky.ts'
import { releaseUnlitLights } from '../render/captureLights.ts'
import { disposeSampledDebug } from '../../lighting/manyLightsSampled/debug/frame.ts'
import { disposeSceneDebug } from '../../lighting/surfaceCache/sceneDebug/frame.ts'
import { disposeSubsurfaceDebug } from '../../lighting/subsurface/visualize.ts'
import { disposeHzbOcclusion } from '../../visibility/hzbOcclusion/hzbOcclusion.ts'

/** Geometry bytes beside the page pool: the float pool's three lists. */
export function vertexBytesOf(
  vis: Pick<WebgpuPagesRuntime['vis'], 'concatPos' | 'concatUv' | 'vertexPool'>,
) {
  const normals = vis.vertexPool?.normalBytes ?? 0 // the pool's normal atlas
  return (vis.concatPos?.size ?? 0) + (vis.concatUv?.size ?? 0) + normals
}

export function metricsOf(rt: WebgpuPagesRuntime) {
  return Object.assign(
    frameMetricsOf(rt),
    vsmFrameMetrics(rt, rt.timing.lastGpuPassMs),
    transparentMetricsOf(rt),
  )
}

/** The geometry pool's size, slots and pressure, and the texture pool's clamp. */
function poolMetricsOf(rt: WebgpuPagesRuntime) {
  const { geometryPool, texturePools } = rt.setup
  return {
    geometryPoolBytes: geometryPool.budgetBytes,
    geometryPoolSlots: geometryPool.slots,
    geometryPoolAllocatedBytes: geometryPool.allocatedBytes,
    geometryPoolClamp: geometryPool.clamp,
    geometryPoolSaturated: Math.max(0, rt.services.residencySets.keepCount - geometryPool.slots),
    texturePoolClamp: texturePools?.pool.clamp ?? null,
  }
}

/** What the device's ledger counts: the bytes allocated, in all and by label, the allocations of a
 *  format it does not know, and the view targets' bytes. */
function ledgerMetricsOf(gpu: WebgpuPagesRuntime['gpu']) {
  const ledger = gpuDeviceLedgerOf(gpu.device)?.snapshot()
  return {
    gpuAllocatedBytes: ledger?.bytes ?? null,
    gpuAllocatedByLabel: ledger?.byLabel ?? null,
    gpuAllocationsUnknownFormat: ledger?.unknownFormats ?? null,
    gpuFrameTargetBytes: viewTargetBytes(gpu) || null,
  }
}

/** What the lit image's passes publish of themselves: the reflections', the ambient occlusion's and the tone table's. */
function imagePassMetricsOf(gpu: WebgpuPagesRuntime['gpu']) {
  return {
    reflections: gpu.reflection?.census.metrics() ?? null,
    ambientOcclusion: ambientOcclusionMetrics(gpu.ambientOcclusion) ?? null,
    toneTable: toneTableMetrics(gpu.deferred?.toneLut) ?? null,
  }
}

const isDeformation = (pass: { name: string }) => pass.name === DEFORMATION_PASS

/** The see-through items of the image: meshes shown, outside the view, draw calls, triangles
 *  sent. */
function transparentMetricsOf(rt: WebgpuPagesRuntime) {
  const blend = transparentCounts(rt)
  return {
    transparentMeshes: blend.visibleMeshes,
    transparentFrustumRejected: blend.frustumRejected,
    transparentDrawCalls: blend.drawCalls,
    transparentSubmittedTriangles: blend.submittedTriangles,
  }
}

/** Whether the main view's image was held, what became of it and why it was drawn (`recordDrawn`,
 *  `../../diagnostic/why/image.ts`), and its number, the one the frame's time names it by, with its
 *  number and time in the world (`beginTimingFrame`). */
function imageVerdictOf({ run, timing }: WebgpuPagesRuntime) {
  return {
    frameHeld: run.frameHeld,
    frameVerdict: run.frameVerdict,
    frame: timing.mainFrame,
    image: timing.mainImage,
    imageAtMs: timing.mainAtMs,
    drawnBecause: run.drawnBecause,
  }
}

function frameMetricsOf(rt: WebgpuPagesRuntime) {
  const { run, gpu, vis, timing, services, lights } = rt
  const stats = gpu.cache?.stats()
  const vertexBytes = vertexBytesOf(vis)
  const pending = !run.gpuMetricsReady
  const deformation = timing.lastGpuPassMs?.passes.find(isDeformation)
  // The voxel trace's steps: the GPU's last sampled counts; `null` when it counted nothing, never
  // an unmeasured 0.
  const steps = vis.voxelSteps?.stats()
  return {
    coverageReady: services.bootstrapState.ready,
    coverageBudgetLimited: run.coverageBudgetLimited,
    ...imageVerdictOf(rt),
    // The display's cadence, from the clock the render-scale budget reads (`frame/scale/scaleControl.ts`).
    rafIntervalMs: rt.views.main.scale.frameIntervalMs,
    displayRefreshMs: rt.views.main.scale.refreshMs,
    // The size every pass up to the temporal resolve drew this image at (`drawFrameAt`).
    renderWidth: gpu.targetSize[0],
    renderHeight: gpu.targetSize[1],
    clusters: pending ? null : run.visible,
    selectedTriangles: run.selectedTriangles,
    uncoveredTriangles: null,
    // The cut's drawn list is taken after both its occlusion passes: what it selected is drawn.
    drawnTriangles: run.selectedTriangles,
    residentPages: stats?.residentPages ?? 0,
    cacheEvictions: stats?.evictions ?? 0,
    geometryAllocationBytes: (stats?.allocatedBytes ?? 0) + vertexBytes,
    frustumRejected: run.frustumRejected,
    occluded: run.occluded,
    postHidden: run.postHidden,
    lodLevel: run.lodLevel,
    submittedTriangles: pending ? null : run.submittedTriangles,
    totalSubmittedTriangles: pending ? null : run.submittedTriangles,
    ...(vis.textures?.metrics() ?? {}),
    cpuSubmitMs: timing.lastSubmitMs,
    gpuPassMs: timing.lastGpuPassMs,
    gpuDeformationMs: deformation ? passOwnMs(deformation) : null,
    gpuFrameMs: timing.lastGpuFrameMs,
    gpuHostGapMs: timing.lastGpuHostGapMs,
    gpuIdleMs: timing.lastGpuIdleMs,
    gpuTimer: timing.gpuTiming?.stats() ?? null,
    tessellationLoss: vis.gpuRaster?.tessellation?.losses.stats() ?? null,
    gpuDeviceLost: run.lostCause ?? null,
    vramBytes: null,
    ...ledgerMetricsOf(gpu),
    ...poolMetricsOf(rt),
    drawCalls: run.gpuDrawCalls,
    voxelStepsMean: steps?.mean ?? null,
    voxelStepsMax: steps?.max ?? null,
    lightsActive: lights.lightsActive,
    bounce: bounceState(rt.bounce),
    surfaceCache: surfaceCacheMetrics(rt),
    ...imagePassMetricsOf(gpu),
    ...directLightTimings(timing.lastGpuPassMs),
    ...lights.tiles?.poolMetrics(),
  }
}

/** The passes that make the image after the lighting resolve, released: the sampled lights, the
 *  deferred resolve, every view's own passes (`disposeViewPasses`), the
 *  guides, the particles, the frame difference and the atmosphere. */
function disposeImagePasses(gpu: WebgpuPagesRuntime['gpu']) {
  if (gpu.device) {
    disposeSampledLights(gpu.device)
    disposeSampledVolumes(gpu.device)
    disposeSampledHair(gpu.device)
  }
  gpu.deferred?.dispose()
  disposeViewPasses(gpu)
  gpu.guides?.dispose()
  gpu.guides = undefined
  gpu.particles?.dispose()
  gpu.particles = undefined
  gpu.frameDifference?.dispose()
  gpu.frameDifference = undefined
  gpu.atmosphere?.dispose()
  gpu.atmosphere = undefined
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
    disposeHairStrands,
    disposeSurfaceCache,
    disposeVolumetricLightmapVisualize,
    disposeVolumetricLightmap,
    disposeTiming,
    ({ vis }) => (vis.pooledDeformation?.table.destroy(), (vis.pooledDeformation = undefined)),
    ({ vis }) => (vis.deformedEntries?.table?.destroy(), (vis.deformedEntries = undefined)),
    ({ vis }) => (vis.deformationCompute?.dispose(), (vis.deformationCompute = undefined)),
    dropGpuSelection,
    // A cut a growth made beside the running one, never adopted, goes with it.
    (rt) => {
      if (rt.growth?.ready && !rt.growth.ready.inPlace) rt.growth.ready.cut.dispose()
      rt.growth = undefined
    },
    disposeVis,
    releaseTargets,
  ])
}

/** The blend state's tables, rows and resources. */
function disposeBlend(rt: WebgpuPagesRuntime) {
  const { blendState } = rt,
    { pagedBlendCopies } = rt.setup
  blendState.compaction?.dispose()
  blendState.compaction = undefined
  blendState.table = undefined
  // Its rows no longer read by a blend item (`PlacementRows.blended`).
  for (const { placement } of blendState.blendGpu) if (placement) delete placement.rows.blended
  blendState.blendGpu.length = 0
  blendState.dirtySpans.clear()
  pagedBlendCopies.clear()
  blendState.visibleBlend.length = 0
  disposeBlendResources(blendState)
  releaseObjectShadowDraw(rt)
  blendState.kernels = undefined
}

/** The image passes, the sky, the light tiles and shadows, the bounce, the roots and the light
 *  buffers. */
function disposeLighting(rt: WebgpuPagesRuntime) {
  runAllOn(rt, [
    ({ gpu }) => disposeImagePasses(gpu),
    disposeSampledDebug,
    disposeSubsurfaceDebug,
    disposeSceneDebug,
    disposeSkyModule,
    ({ lights }) => lights.tiles?.dispose(),
    ({ lights }) => releaseEngineVsm(lights),
    ({ lights }) => releaseShadowCasters(lights),
    ({ bounce }) => (bounce.probes?.dispose(), (bounce.probes = undefined)),
    ({ bounce }) => releaseTranslucencyCache(bounce),
    ({ bounce }) => releaseIrradianceField(bounce),
    ({ bounce }) => (bounce.screen?.dispose(), (bounce.screen = undefined)),
    (rt) => rt.compose?.gpu?.dispose(),
    disposeRootWorlds,
    disposeRootBoxes,
    disposeHzbOcclusion,
    disposeTreeLeaves,
    releaseUnlitLights,
    releaseLightProfiles,
    releaseRectLightAtlas,
    disposeRectLightAtlasDebug,
    disposeLightProfileDebug,
    disposeShadowCasterBounds,
    disposeClipmapVirtualSpace,
    disposeVsmVisualizeView,
    disposeClipmapStats,
    disposeOitDebug,
    disposeClusterStats,
    disposeCloudShadowDebug,
    disposeLightGridDebug,
    disposeTranslucencyVolumeDebug,
    releaseAmbientCubemap,
    releaseLightShapes,
    ({ run }) => releaseToonTables(run),
    ({ lights }) => (lights.buffer?.destroy(), (lights.buffer = undefined)),
    ({ lights }) => (lights.sunRanks?.destroy(), (lights.sunRanks = undefined)),
  ])
}

/** Releases the resources of `view` and frees at once what its passes retired (its temporal history, its screen probes): the view's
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
      disposeSkyMeshes,
      disposeCustomDepth,
      // Released without a walk of the retire list each: the last step frees what they retired.
      (rt) =>
        runAll(rt.views.persistent.splice(0).map((view) => () => releaseWebgpuView(rt, view))),
      (rt) => useWebgpuView(rt, rt.views.main),
      ({ run }) => run.gate.release(),
      ({ services }) => services.residency.quietPending(),
      disposeCut,
      disposeBlend,
      ({ gpu }) => (gpu.zeroUv = undefined),
      ({ capture }) => capture.surfaceCapture?.dispose(),
      disposeLighting,
      ({ gpu }) => {
        const { cache } = gpu
        gpu.cache = undefined
        closing = cache?.dispose()
      },
      () => device && destroyAllRetired(device),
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
