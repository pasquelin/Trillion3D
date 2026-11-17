import type { ViewCamera } from '../../camera/world.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { barrierAnswer } from '../render/barrierAnswer.ts'
import { frameTargetsAwaited, grantFrameTargets } from '../prepare/targetGrant.ts'
import { poolFundingPending } from '../prepare/targetFunding.ts'
import { deviceAnswer } from '../loop/deviceAnswer.ts'
import { presentFirstWaiting } from '../loop/slot.ts'
import { grantPending } from '../../gpu/core/errorScope.ts'
import { releaseViewNow } from './metrics.ts'
import {
  breakHeldFrame,
  createWebgpuView,
  viewGpu,
  type WebgpuView,
} from '../backend/state/view.ts'
import { answeredTargetGrant, taaWanted } from '../backend/state/gpu.ts'
import { NO_OVERRIDES, type ViewOverrides } from '../backend/state/viewOverrides.ts'
import { useWebgpuView } from '../backend/state/viewSwitch.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { fetchHostPages } from './hostPages.ts'
import { rigViewTemporal, setWebgpuTemporalAntialiasing } from '../../post/taa/prepare.ts'
import { readCutSetting } from '../../../../sdk-core/src/contracts/cutOptions.ts'
import { CAUSE, VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { growthInFlight } from '../../placement/growth/growthOf.ts'
import { captureSlotFreed, captureSlotTaken, drawingAside } from './captureSlot.ts'
import { passSlotsArrived } from '../slots/run.ts'

/** Targets asked of the device, or pools funded again beside them, while a capture draws:
 *  it waits for them and draws again, never reading pages a funding moved. */
const targetsMoving = (rt: WebgpuPagesRuntime) =>
  frameTargetsAwaited(rt) || poolFundingPending(rt) !== undefined

/** Refuses a capture while another holds the engine, or before the main view drew an image
 *  (`unavailable` names the error of that); gives the device and the main view's last camera. The
 *  caller takes the slot in this same step, `captureAside` called before any await: a capture
 *  checked after it finds the slot held (`captureSlot.ts`). */
export function assertCaptureReady(rt: WebgpuPagesRuntime, unavailable = 'CAPTURE_NOT_READY') {
  const { run, capture } = rt,
    device = rt.gpu.device,
    main = run.lastCamera
  if (captureSlotTaken(capture))
    throw new Error('SURFACE_CAPTURE_BUSY: dispose the previous capture first')
  if (run.lost || !device || !main) throw new Error(unavailable)
  return { device, main }
}

/** The fewest images a capture draws with its temporal pass on for every one of them, the last
 *  included. */
const ACCUMULATING_IMAGES = 4

/** The images a capture draws of its view, the last of which it reads (`cutViewCaptureDelay`): at
 *  least one. */
export const captureImages = (rt: WebgpuPagesRuntime) =>
  Math.max(readCutSetting(rt, 'cutViewCaptureDelay'), 1)

/**
 * Runs `work` in a view of its own at `width × height`, once the device has answered for what the
 * scene asked and the residency and the queue are settled, and the code of the pass slots' rows its
 * view wants has arrived or been refused (`passSlotsArrived`). The capture renders there, into
 * targets of its own: the main view keeps its targets, its cut and its temporal and occlusion
 * history, and the canvas keeps showing it. The view is released after, whatever `work` did.
 * `overrides` are what its passes turn off or force (`../backend/state/viewOverrides.ts`). The
 * capture slot is taken as it is called, before its first await (`capturing`), and let go once the
 * view is released, whatever `work` did (`captureSlotFreed`). The image the loop owes the canvas
 * goes on it as the slot is taken, the frame held behind it sent; the image that frame drew, at its
 * own slot, which the loop's ticks reach while the capture holds the frames (`presentFirstWaiting`,
 * `presentWhileHeld`): no image drawn waits out the capture, and none is put on the canvas over
 * another unseen.
 */
export async function captureAside<T>(
  rt: WebgpuPagesRuntime,
  size: { width: number; height: number },
  work: () => Promise<T>,
  overrides: ViewOverrides = NO_OVERRIDES,
) {
  const { capture } = rt
  // The image owed put on the canvas, the frame held behind it sent; else the image due put on at
  // once: one image in this task (`presentFirstWaiting`).
  presentFirstWaiting(rt)
  // The capture asks no shadow memory of its own: the frames make the paged shadow maps they
  // draw (`../../modules/shadows/pagedShadow/frame/pagedShadowEncode.ts`), and the capture waits for them to settle
  // (`shadowsUnsettled`).
  capture.capturing = true
  // What the engine is asked meanwhile waits for it (`captureDrawing`), never refused.
  const letGo = drawingAside(capture)
  // A view of its own identity: its suns' clipmaps and per-view shadow entries are the capture's, never the main view's.
  const view = createWebgpuView(size.width, size.height, {
    role: VIEW_ROLE.aside,
    own: true,
    overrides,
  })
  let drawn = false
  try {
    await deviceAnswer(rt)
    await rt.services.residency.pending
    await rt.gpu.device?.queue.onSubmittedWorkDone()
    // The main view's grant in flight settles before the switch, on the main view.
    await grantPending(answeredTargetGrant(rt.gpu))
    await poolFundingPending(rt)
    // A session closed meanwhile draws nothing.
    rt.context.signal?.throwIfAborted()
    useWebgpuView(rt, view)
    drawn = true
    // The code of the pass slots' rows its view wants, known at its call, arrived — or refused for
    // good, told —, before its first image: its images are drawn with them from the first.
    await passSlotsArrived(rt)
    rt.context.signal?.throwIfAborted()
    return await work()
  } finally {
    // Drawn, the view is released, even after a dispose switched back; never drawn, it made nothing.
    try {
      if (drawn) await releaseSettledCapture(rt, view)
    } finally {
      capture.capturing = false
      captureSlotFreed(rt)
      letGo()
    }
  }
}

/**
 * Gives the capture's view, the drawn one, a temporal pass of its own at the main view's level,
 * where the main view has one running, for a capture of `images` images, and its next image is drawn
 * again with it: the image that finds the cut whole (`drawResidentCut`'s `settled`) is the first of
 * the capture's, the ones before it, which only settle the cut, are drawn without the pass. A
 * capture of one image draws that image without it. The history is the capture's images and nothing
 * else's; the view's release takes the pass and the history away (`releaseWebgpuView`).
 */
export async function startCaptureAccumulation(rt: WebgpuPagesRuntime, images: number) {
  const main = viewGpu(rt, rt.views.main),
    view = rt.views.active
  if (images < 2 || !main.temporal || !taaWanted(main)) return
  rt.gpu.temporalLevel = main.temporalLevel
  if (await rigViewTemporal(rt, view, rt.gpu.device, true))
    breakHeldFrame(rt, view, CAUSE.captureAccumulation)
}

/**
 * Draws the images of a capture after its first, the one `drawResidentCut` drew of the whole cut,
 * `draw` each: `images − 1` of them, the last the capture's. The camera, the scene and the cut
 * stand, so the images differ by their jitter alone, which the history accumulates. `draw` is told
 * whether its image keeps the pass: every one does from four images; under four the last is drawn
 * without it, as the temporal antialiasing is off for the image that is read.
 */
export async function drawCaptureImages(
  images: number,
  draw: (accumulates: boolean) => Promise<void>,
) {
  for (let image = 1; image < images; image++)
    await draw(images >= ACCUMULATING_IMAGES || image < images - 1)
}

/**
 * What the capture's images swapped in and no frame waits for — its view's sorted buffers, the
 * programs built again for a switch, a compile — waited for, the image read drawn again after each
 * with `draw` (`barrierAnswer`, as a flush does): it holds the layers sorted however few images,
 * however close, the capture drew. Bounded: a grant refused for good settles, the image keeps the
 * layers blended and the pool says the refusal by name (`gpu-out-of-memory`); past `CAPTURE_ROUNDS`
 * answers the capture is refused by name (`CAPTURE_LANDINGS_UNENDING`), never a wait for ever. A
 * barrier of its own (`WebgpuRunState.barriers`): it waits for the scene as it is when it begins.
 */
export async function drawLanded(rt: WebgpuPagesRuntime, draw: () => Promise<void>) {
  // Its number taken as it begins: a flush begun meanwhile raises the count, never its own.
  const barrier = ++rt.run.barriers
  for (
    let round = 0, answer = barrierAnswer(rt, barrier);
    answer;
    answer = barrierAnswer(rt, barrier), round++
  ) {
    if (round >= CAPTURE_ROUNDS) throw new Error('CAPTURE_LANDINGS_UNENDING')
    await answer
    await draw()
  }
}

/** Turns the capture view's temporal pass off for its next image (`drawCaptureImages`' `draw`). */
export function stopCaptureAccumulation(rt: WebgpuPagesRuntime) {
  setWebgpuTemporalAntialiasing(rt, 'off', rt.views.active)
}

/** Renders through the backend while a capture holds it, which `render` otherwise holds, into
 *  targets granted first (`grantFrameTargets`). `aspect` is the shape of the surface written
 *  into, when it is not the camera's own. */
export async function renderForCapture(
  rt: WebgpuPagesRuntime,
  camera: ViewCamera,
  aspect?: number,
) {
  await grantFrameTargets(rt, rt.gpu.device!)
  drawCaptureImage(rt, camera, aspect)
  // Selection can reveal a first mirror after the initial target grant. Finish that grant
  // and draw its targets before any capture reads them or returns to the original view.
  if (targetsMoving(rt)) {
    await grantFrameTargets(rt, rt.gpu.device!)
    drawCaptureImage(rt, camera, aspect)
    if (targetsMoving(rt)) throw new Error('CAPTURE_TARGETS_CHANGED_DURING_RENDER')
  }
}

/** One image of the capture's own, the only one drawn while it holds the engine: allowed for its
 *  render alone, never across a wait, where an image asked meanwhile would be drawn into the
 *  capture's view (`render.ts`). */
function drawCaptureImage(rt: WebgpuPagesRuntime, camera: ViewCamera, aspect: number | undefined) {
  rt.capture.surfaceRenderAllowed = true
  try {
    renderWebgpuPages(rt, camera, aspect)
  } finally {
    rt.capture.surfaceRenderAllowed = false
  }
}

/** Rounds a capture waits through at most before it says its cut never settled: a round reads
 *  the cut back and asks for its pages and rows, a growing table or a time budget adds rounds. */
const CAPTURE_ROUNDS = 64

/** Whether the capture view's cut is read back: adopted; or none to read — a session whose GPU cut
 *  selects nothing, a scene of no shape and no model drawing its background and sky alone —, and
 *  none on its way, a source joining it (`growthInFlight`). */
const cutRead = ({ run, views, growth }: WebgpuPagesRuntime) =>
  run.gpuSelection ? !!views.active.cut?.adopted : !growthInFlight(growth)

/**
 * Whether the capture's cut is whole: read back (`cutRead`), every page of it the pool accepted
 * resident, its instance ready for the GPU cut — bytes and cluster record
 * (`../../geometry/clusters/clusterResidency.ts`) —, no record owed, and the streaming leaves no
 * page to start (`busy`). A page past the budget is drawn by its nearest resident ancestor, as on
 * any image.
 */
function captureSettled(rt: WebgpuPagesRuntime) {
  const { run, services } = rt,
    { clusters } = rt.layout
  if (!cutRead(rt) || !services.bootstrapState.ready) return false
  if (services.clustersOwed() || services.residency.busy) return false
  // Read once: the list lives in the arena, its view fetched again at each read.
  const desiredPacked = run.desiredPacked.ids
  for (let i = 0; i < run.desired.length; i++) {
    const rec = run.desired[i]
    if (!services.residencySets.accepts(rec)) continue
    if (!services.poolHolds(rec) || !clusters.residentFlag(desiredPacked[i])) return false
  }
  return true
}

/**
 * Draws the capture's cut once it is whole. Each round reads back the cut the last image of the
 * view drew (`../../geometry/dag/aside.ts`), adopts it — its requests join the queue, ranked first
 * under the one budget (#268) —, waits for the queue and for the host's bytes of the pages it
 * stopped on (`fetchHostPages`), and draws again: the GPU cut then draws the pages that landed. The hooks let a capture refuse a cut the budget or the host has dropped,
 * before any draw, and prepare for the image that draws the whole cut (`settled`).
 */
export async function drawResidentCut(
  rt: WebgpuPagesRuntime,
  camera: ViewCamera,
  aspect: number,
  hooks: {
    admitted?: () => void
    beforeEncode?: () => void
    /** Awaited once the cut is whole, before the image that draws it. */
    settled?: () => Promise<void>
  } = {},
) {
  const { run, services } = rt
  for (let round = 0; ; round++) {
    await run.asideCut?.flush()
    services.adoptViewCut()
    services.queueCutResidency()
    await services.residency.pending
    // The queue stops on a page only the host can give, and drawing again moves nothing: its
    // bytes are asked for here, or the capture refuses it, never burns its rounds on it.
    const absent = await fetchHostPages(rt)
    if (absent) throw new Error(`SURFACE_PAGES_NOT_RESIDENT: ${absent}`)
    await rt.layout.growing
    // A cut made over a source joining the session lands before the image that adopts it.
    await rt.growth?.making
    hooks.admitted?.()
    const settled = captureSettled(rt)
    if (!settled && round + 1 >= CAPTURE_ROUNDS) throw new Error('SURFACE_GPU_COVERAGE_INCOMPLETE')
    hooks.beforeEncode?.()
    if (settled) await hooks.settled?.()
    await renderForCapture(rt, camera, aspect)
    if (settled) return
  }
}

/** A rejected retry may still own a target grant. Its completion must run on the capture
 * view, never against the restored main view's mutable GPU state. Cleanup holds on rejection. */
export async function releaseSettledCapture(rt: WebgpuPagesRuntime, view: WebgpuView) {
  try {
    await grantPending(answeredTargetGrant(viewGpu(rt, view)))
    await poolFundingPending(rt)
  } finally {
    releaseViewNow(rt, view)
  }
}
