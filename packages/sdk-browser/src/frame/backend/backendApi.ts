import type { Engine, EngineContext } from '../../session/engine/types.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { PresentRect } from '../../gpu/core/presentAt.ts'
import type { WebgpuPagesRuntime } from './runtime.ts'
import { prepareWebgpuBackend } from '../prepare/prepare.ts'
import { setWebgpuBounce } from '../prepare/bounce.ts'
import { setWebgpuTemporalAntialiasing } from '../../post/taa/prepare.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { setMeshLight } from '../../lighting/meshLight.ts'
import { captureSurfaceView } from '../io/surfaceCapture.ts'
import { captureColorView } from '../io/colorCapture.ts'
import { captureHdrViews } from '../io/hdrCapture.ts'
import { castWebgpuRay } from '../io/castRay.ts'
import {
  addWebgpuView,
  placeMainView,
  removeWebgpuView,
  renderWebgpuView,
  resizeWebgpuView,
} from './state/persistentView.ts'
import { captureImage, drawnCamera, rasterView, syncResident } from '../io/hostApi.ts'
import { freezeWebgpuCut } from '../render/cutFreeze.ts'
import { imageSequences, restartImageSequences } from '../render/imageSequences.ts'
import { pendingUrls, retainedRanks } from '../io/hostLists.ts'
import { acceptPage, dropPage } from '../io/pageApi.ts'
import { createArrivalSpecs } from '../../geometry/integration/arrivalSpecs.ts'
import { endCpuFrame, fileFrameTimeOf, hostCpuStep } from '../render/cpuSteps.ts'
import { BOUNDS_AT, createTimeRecord, FRAME_WORD } from '../../diagnostic/time/record.ts'
import { releaseRows } from '../../diagnostic/time/filing.ts'
import { setWebgpuTransform, setWebgpuTransforms } from '../render/transform.ts'
import { webgpuPlacementApi } from '../../placement/growth/webgpuGrowth.ts'
import { joinLandedRoots } from '../../placement/webgpuGrownCut.ts'
import { composeWebgpuPlacements } from '../../placement/compose/gpuCompose.ts'
import { parentsOnGpu } from '../../placement/compose/gpuParents.ts'
import { webgpuVertexApi } from './dynamicVertices.ts'
import { disposeWebgpuPages, metricsOf, type PublishedMetrics } from '../io/metrics.ts'
import { setWebgpuMemoryBudgets } from '../io/memory.ts'
import { hostTableBytesOf } from '../io/besidePools.ts'
import { runtimeMaterialApi } from '../io/runtimeMaterialApi.ts'
import {
  addWebgpuPlacements,
  foreseeWebgpuManifest,
  webgpuSourceResident,
  webgpuSourcePages,
  webgpuSourceAsked,
  webgpuSourceLetGo,
  webgpuSourceSpan,
} from '../../placement/append/webgpuAppend.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import { addWebgpuWorldRoots } from '../../placement/append/webgpuAppendWorld.ts'
import { releaseWebgpuPlacements } from '../../placement/append/webgpuRelease.ts'
import { setWebgpuClearColor } from '../io/clearColor.ts'
import * as materials from '../io/refreshMaterials.ts'
import { installGpuDeviceLedger, gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'
import { sweepSession } from '../io/sessionSweep.ts'
import { namesNoSession } from '../../gpu/core/sessionHandle.ts'
import { families } from '../../session/host/families.ts'
import { claimWebgpuDevice, markWebgpuLost, stopped } from '../io/lost.ts'
import { setViewOriginCast } from '../../lighting/shadows/pagedShadow/frame/pagedShadowViewOrigin.ts'
import type { GpuDeviceClaim } from '../../gpu/core/deviceOwners.ts'
import type { WorldCells } from '../../geometry/dag/worlds/worldCells.ts'
import {
  drawsApartWebgpuFrame,
  holdsWebgpuFrame,
  liveWebgpuFrame,
  pendingWebgpuFrame,
  skipsWebgpuFrame,
} from '../loop/interactiveFrame.ts'
import { engineOnItsWay } from '../loop/deviceAnswer.ts'
import { dropOwed } from '../loop/slot.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { setMainRenderScale } from './state/renderScale.ts'
import { standReference } from '../reference/referenceStand.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { firstImageFieldWaits } from '../../lighting/distanceField/runtime/sessionFields.ts'

const views = () => families.diagnostics.load()

/** The device this session holds until disposed, and its teardown once begun; `setup.preparing`
 *  is the running preparation. */
export type PagesSession = { claim?: GpuDeviceClaim; closing?: Promise<void> }

/** Each cut's world cells as the partition tells them: a cell told anew, or another cell shown
 *  (`solo`), wakes the next image, which a still camera would hold (`../loop/hold.ts`) — one kept
 *  per cut, the partition's to compare. */
const wakingCells = new WeakMap<WorldCells, WorldCells>()
function wakingWorld(world: WorldCells, wake: () => void) {
  let waking = wakingCells.get(world)
  if (!waking) {
    waking = {
      show: (instance, cell, word) => world.show(instance, cell, word) && (wake(), true),
      visible: world.visible,
      draws: world.draws,
      fileShown: world.fileShown,
      heldPlacements: world.heldPlacements,
      fileSlot: world.fileSlot,
      get slotRevision() {
        return world.slotRevision
      },
      pageBase: world.pageBase,
      moved: world.moved,
      warmWith: world.warmWith,
      firstImageShown: world.firstImageShown,
      hlodEnabled: world.hlodEnabled,
      activated: world.activated,
      solo: (cell, draw, over) => world.solo(cell, draw, over) && (wake(), true),
      blockingLoad: world.blockingLoad,
      get warming() {
        return world.warming
      },
      get shown() {
        return world.shown
      },
      get revision() {
        return world.revision
      },
      get drawRevision() {
        return world.drawRevision
      },
    }
    wakingCells.set(world, waking)
  }
  return waking
}

/** The engine's scene writes: transforms, bounce, antialiasing, scale, placements, vertices,
 *  materials, budgets, clear colour. */
export function backendSetters(rt: WebgpuPagesRuntime) {
  const { run } = rt
  // What a world's cells waking moves (`wakingWorld`): made once, never per call.
  const cellsWoke = () => run.gate.resourcesChanged(CAUSE.worldCells)
  return {
    setTransform: (nodeName, matrix) => setWebgpuTransform(rt, nodeName, matrix),
    setTransforms: (nodes, matrices) => setWebgpuTransforms(rt, nodes, matrices),
    setBounce: (on) => setWebgpuBounce(rt, on),
    setTemporalAntialiasing: (level) => setWebgpuTemporalAntialiasing(rt, level),
    setRenderScale: (scale) => setMainRenderScale(rt, scale),
    renderScale: () => rt.views.main.scale.drawn,
    setMaxFrameRate: (rate) => void (rt.views.main.scale.maxFrameRate = rate),
    ...webgpuPlacementApi(rt),
    composePlacements: (parent, world, links, whole) =>
      composeWebgpuPlacements(rt, parent, world, links, whole),
    parentsOnGpu: () => parentsOnGpu(rt),
    worldCells(roots) {
      const world = roots && rt.context.worldRoots === roots ? run.gpuSelection?.world : undefined
      return world && wakingWorld(world, cellsWoke)
    },
    ...webgpuVertexApi(rt),
    refreshMaterials: (values, alpha) => materials.refreshWebgpuMaterials(rt, values, alpha),
    materialClassRefusal: (alpha) => materials.webgpuMaterialClassRefusal(rt, alpha),
    wearSurface: (assignment) => materials.wearWebgpuSurface(rt, assignment),
    setMemoryBudgets: (budgets) => setWebgpuMemoryBudgets(rt, budgets),
    stopped: () => stopped(rt),
    addPlacements: (source, primitive) => addWebgpuPlacements(rt, source, primitive),
    releasePlacements: (source) => releaseWebgpuPlacements(rt, source),
    foreseeManifest: (metadata) => foreseeWebgpuManifest(rt, metadata),
    addTextureCaches: (caches) => rt.context.textureCaches.add(caches),
    followMeshFiles: (files) =>
      rt.context.meshFiles?.follow(files, (light) => setMeshLight(rt, light)),
    addWorldRoots: (roots) => addWebgpuWorldRoots(rt, roots as WorldRootsHold),
    sourceResident: (rows, row) => webgpuSourceResident(rt, rows, row),
    sourcePages: (rows, row) => webgpuSourcePages(rt, rows, row),
    sourceAsked: (rows, row) => webgpuSourceAsked(rt, rows, row),
    sourceLetGo: (rows, row) => webgpuSourceLetGo(rt, rows, row),
    sourceSpan: (rows, row) => webgpuSourceSpan(rt, rows, row),
    joinLanded: () => joinLandedRoots(rt),
    ...runtimeMaterialApi(rt),
    setClearColor: (hex) => setWebgpuClearColor(rt, hex),
    setViewOriginCast: (cast) => setViewOriginCast(rt, cast),
  } satisfies Partial<Engine>
}

/** The session claims its device and prepares the engine through it (`Engine.prepare`). */
export async function prepareSession(
  rt: WebgpuPagesRuntime,
  context: EngineContext,
  session: PagesSession,
) {
  rt.signal.throwIfAborted()
  const { gpuDevice } = context
  if (!gpuDevice) throw new Error('WEBGPU_UNAVAILABLE')
  // The session creates through its own handle, whose labels name it; the allocation ledger
  // sits on it, above the tags, and carries the device's, which counts the shared caches.
  const claim = (session.claim = claimWebgpuDevice(rt, gpuDevice))
  const base = installGpuDeviceLedger(gpuDevice, { counts: namesNoSession })
  installGpuDeviceLedger(claim.device, { base, limit: context.admitGpuMemory?.limit })
  const building = prepareWebgpuBackend(rt, claim.device)
  rt.setup.preparing = building.catch(() => {})
  try {
    await building
  } catch (error) {
    rt.diag.diagnosticFailure('webgpu-prepare-failed', error)
    throw error
  } finally {
    rt.setup.preparing = undefined
  }
}

/** Inert and read as lost at once; torn down once, after the preparation stopped, then swept
 *  (`sweepSession`) and its device's tenure let go (`GpuDeviceClaim.release`): a stand-in the
 *  preparation still asks after the close is made in the tenure the session holds, which its end
 *  destroys. A preparation that failed tears nothing down, but the session's forced draws stop
 *  following its world (`WebgpuTimingState.forced`), which outlives it. */
export function disposeSession(rt: WebgpuPagesRuntime, session: PagesSession) {
  const { setup } = rt
  rt.closer.abort(ABANDONED)
  gpuDeviceLedgerOf(session.claim?.device)?.releaseAdmission()
  session.claim?.close()
  markWebgpuLost(rt)
  // A frame holding its submit for its slot is dropped unsent: its encoder holds nothing past it.
  dropOwed(rt)
  return (session.closing ??= (
    setup.preparing
      ? setup.preparing.then(
          () => disposeWebgpuPages(rt),
          (error: unknown) => {
            rt.timing.forced.detach()
            throw error
          },
        )
      : disposeWebgpuPages(rt)
  ).finally(() => {
    try {
      sweepSession(session, rt.context.onDiagnostic)
    } finally {
      session.claim?.release()
    }
  }))
}

/** A view of the engine for the host: its render, resize, scale and temporal settings, and release. */
async function addHostView(rt: WebgpuPagesRuntime, options: Parameters<Engine['addView']>[0]) {
  const { view, setRenderScale, setTemporalAntialiasing } = await addWebgpuView(rt, options)
  return {
    render: (camera: Parameters<typeof renderWebgpuView>[2], index: number) =>
      renderWebgpuView(rt, view, camera, index),
    resize: (width: number, height: number, rect?: PresentRect, frame?: PresentRect) =>
      resizeWebgpuView(view, width, height, rect, frame),
    setRenderScale,
    setTemporalAntialiasing,
    release: () => removeWebgpuView(rt, view),
  }
}

/** What the host reads and asks of the engine's pages: rays, what is shown and drawn, the pages
 *  asked, taken and dropped, metrics. */
function hostPagesApi(rt: WebgpuPagesRuntime) {
  const { run } = rt
  const heldMetrics: PublishedMetrics[] = []
  return {
    castRay: (ray, filter, bounds) => castWebgpuRay(rt, ray, filter, bounds),
    selectedPageIds: () => run.shown.map((rec) => rec.url),
    selectedClusterIds: () => run.shown.map((rec) => rec.clusterId),
    drawnCamera: () => drawnCamera(rt),
    refreshMs: () => rt.views.main.scale.refreshMs,
    rasterView: () => rasterView(rt),
    pendingUrls: () => pendingUrls(rt),
    retainedRanks() {
      return retainedRanks(rt)
    },
    pageSpecs: createArrivalSpecs(
      rt.setup.byUrl,
      rt.layout.clusters.pageIndexOf,
      () => rt.setup.requestsRevision,
    ),
    acceptPage(url, array, plan) {
      acceptPage(rt, url, array, plan, rt.services.affectsImage)
    },
    hostTableBytes: () => hostTableBytesOf(rt),
    dropPage(url) {
      dropPage(rt, url)
    },
    metrics() {
      return metricsOf(rt, heldMetrics)
    },
  } satisfies Partial<Engine>
}

/** What the host reads and asks of the engine: frames, captures, views, pages, metrics. */
export function backendHostApi(rt: WebgpuPagesRuntime, draw: (camera: ViewCamera) => void) {
  const { run } = rt
  return {
    syncResident: () => syncResident(rt),
    // The feedback A/B measurements, diagnostic views on demand (`../../session/host/families.ts`).
    setFeedbackTargetAb: async (target) => (await views()).setFeedbackTargetAb(rt, target),
    feedbackAbResidency: async () => (await views()).feedbackAbResidency(rt),
    captureFeedbackAb: async () => (await views()).captureFeedbackAb(rt),
    feedbackAbSpatial: async () => (await views()).feedbackAbSpatial(rt),
    inspectFrame: async () => (await views()).inspectFrame(rt),
    freezeCut: (frozen) => freezeWebgpuCut(rt, frozen),
    imageSequences: () => imageSequences(rt),
    restartSequences: () => restartImageSequences(rt),
    pendingFrame: () => pendingWebgpuFrame(rt),
    holdsFrame: () => holdsWebgpuFrame(rt),
    foreseeImage: () => liveWebgpuFrame(rt),
    skipsFrame: () => skipsWebgpuFrame(rt),
    drawsApart: () => drawsApartWebgpuFrame(rt),
    initialLoad: () => run.initialLoad,
    firstImageFields: () => firstImageFieldWaits(rt),
    onItsWay: () => engineOnItsWay(rt),
    streamingBlocks: (blocked) => void (run.streamingBlocks = blocked),
    flush: (options?: { image?: boolean }) => flushWebgpuPages(rt, options),
    captureSurfaceView(camera, options) {
      return captureSurfaceView(rt, camera, options)
    },
    captureColorView(camera, size) {
      return captureColorView(rt, camera, size)
    },
    captureHdrViews: (job) => captureHdrViews(rt, job),
    addView: (options) => addHostView(rt, options),
    placeMain: (rect) => placeMainView(rt, rect),
    capture() {
      return captureImage(rt, draw)
    },
    standReference: () => standReference(rt),
    ...hostPagesApi(rt),
  } satisfies Partial<Engine>
}

/** The host's CPU steps and the stage profile. */
export function backendTiming(rt: WebgpuPagesRuntime) {
  return {
    resetStageProfile() {
      rt.timing.hostSteps.reset()
      rt.timing.profiler.stages?.reset()
    },
    cpuSteps() {
      return rt.timing.hostSteps.read()
    },
    // A reader's window reads this session's bound rows in the world's record of the frame's
    // time, its rows given back once no window reads them.
    openCpuSteps() {
      const time = (rt.context.time ??= createTimeRecord())
      return rt.timing.profiler.openWindow({
        ring: time.frames,
        at: BOUNDS_AT,
        release: () => releaseRows(time),
        keeps: (rows, row) => rows[row + FRAME_WORD.session] === rt.timing.timeSession,
      })
    },
    cpuStep(step, ms) {
      hostCpuStep(rt, step, ms)
    },
    frameStepped(at) {
      rt.run.delay.stepped = at
    },
    frameCpuMs(ms) {
      rt.views.main.scale.noteCpu(ms)
      rt.timing.logFrame?.(ms, rt.views.main.scale.frameIntervalMs)
      fileFrameTimeOf(rt, ms)
    },
    cpuFrameEnd() {
      endCpuFrame(rt)
    },
    stageProfile() {
      return rt.timing.profiler.profile()
    },
  } satisfies Partial<Engine>
}
