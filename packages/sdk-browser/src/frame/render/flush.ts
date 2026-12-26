import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { readGpuImage } from '../../gpu/core/readback.ts'
import { collectPendingUrls } from '../../geometry/selection/requests.ts'
import { awaitedPages } from '../../geometry/rows/page/pageSlots.ts'
import { outputColorDiagnostic } from '../../diagnostic/events/presentationDiagnostic.ts'
import { directLightingState } from './encodeLights.ts'
import { bounceState } from '../backend/state/bounce.ts'
import { renderWebgpuPages } from './render.ts'
import { shownDisplay } from '../io/displayRead.ts'
import { settlePose } from '../../modules/virtualTextures/barrier/engine.ts'
import { barrierAnswer } from './barrierAnswer.ts'
import { releaseHeld } from '../loop/slot.ts'
import { waitOutCaptures } from '../io/captureSlot.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { CubeBarrier } from '../../modules/sky/engine.ts'
import { transparentCounts } from '../backend/state/transparentCounts.ts'
import { sendCoverageBudget } from '../../diagnostic/events/engineDiagnostic.ts'
import { distanceFieldsSettled } from '../../lighting/distanceField/frame.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

function reportProgress(rt: WebgpuPagesRuntime) {
  const { run, gpu, diag, services, context } = rt
  if (msSince(run.lastProgressMs) < 2000) return
  run.lastProgressMs = cpuNow()
  diag.engineDiagnostic('render-progress', 'GPU render progress', {
    frame: run.frame,
    coverage: {
      version: 1,
      ready: services.bootstrapState.ready,
      bootstrapPages: rt.setup.bootstrap.length,
      budgetLimited: run.coverageBudgetLimited,
    },
    directLighting: { version: 1, ...directLightingState(rt) },
    bounce: { version: 1, ...bounceState(rt.bounce) },
    selectedPages: run.shown.length,
    residentPages: run.shown.length,
    selectedTriangles: run.selectedTriangles,
    submittedTriangles: run.submittedTriangles,
    transparent: {
      version: 1,
      ...transparentCounts(rt),
      gpuMs: null,
    },
    pendingPages: collectPendingUrls(
      awaitedPages(run.desired, run.awaitedScratch),
      run.pendingScratch,
    ).length,
    surfaceVersion: gpu.surfaces?.version ?? null,
    presentation: context.gpuCanvas ? 'direct' : 'composed',
    imageReadbackDuringRender: false,
  })
}

/** The settled image read back, one read per revision: whoever asks while the current image's read
 *  is under way waits for it. Kept for the revision it was read at. A frame dropped leaves the
 *  display holding the image before it, which is read. Targets made again that no image was
 *  submitted into yet hold none (`freshDisplay`) and are never read: the display the targets
 *  before held, which the canvas keeps showing, is read in their place (`shownDisplay`). None where
 *  none is kept — another display size, no image submitted yet —: nothing to read. */
export function readbackImage(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  const { run, gpu, capture, signal } = rt
  if (capture.capturePending && capture.pendingRevision === run.imageRevision)
    return capture.capturePending
  const texture = shownDisplay(rt)
  if (!texture) return undefined
  const revision = run.imageRevision,
    [width, height] = gpu.displaySize
  const pending = readGpuImage(gpuDevice, texture, width, height, signal)
    .then((pixels) => {
      if (run.lost || revision !== run.imageRevision) return pixels
      capture.capturedPixels = pixels
      capture.capturedRevision = revision
      return pixels
    })
    .finally(() => {
      if (capture.capturePending === pending) capture.capturePending = undefined
    })
  capture.capturePending = pending
  capture.pendingRevision = revision
  return pending
}

/** The colours of the first image read back, said once. */
function logFirstReadback(
  rt: WebgpuPagesRuntime,
  pixels: Uint8Array,
  width: number,
  height: number,
) {
  const { run, diag } = rt
  run.outputDiagnosticLogged = true
  const colors = outputColorDiagnostic(pixels, width, height, run.clearColor, 'bottom-left')
  diag.engineDiagnostic('first-readback', 'First explicit readback of the WebGPU target', {
    width,
    height,
    origin: 'bottom-left',
    ...colors,
  })
  diag.engineDiagnostic('presentation-capture', 'Explicit capture of the WebGPU render', {
    width,
    height,
    origin: 'bottom-left',
    imageRevision: run.imageRevision,
    surface: 'webgpu-color-target',
    ...colors,
  })
}

/** Reads the settled image back once per submission, logging the first readback's colours; none
 *  while the targets hold no image of the display's size (`shownDisplay`). */
async function readBackImage(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  const { run, gpu, capture, diag } = rt
  const read = readbackImage(rt, gpuDevice)
  if (!read) return
  const pixels = await read
  if (run.lost) throw new Error('WEBGPU_LOST')
  if (capture.capturedRevision !== run.imageRevision)
    throw new Error('CAPTURE_CHANGED_DURING_FLUSH')
  if (!run.outputDiagnosticLogged) logFirstReadback(rt, pixels, ...gpu.displaySize)
  if (capture.captureStreamingDeferrals && !capture.captureDeferralLogged) {
    capture.captureDeferralLogged = true
    diag.engineDiagnostic(
      'capture-streaming-deferred',
      'Streaming update deferred to the next render during capture',
      {
        imageRevision: capture.capturedRevision,
        deferredUpdates: capture.captureStreamingDeferrals,
        pagesRetained: true,
      },
    )
  }
}

/** The GPU cut's readback, and the aside cut's, settled and adopted. */
async function adoptFlushedCut(
  rt: WebgpuPagesRuntime,
  selection: NonNullable<WebgpuPagesRuntime['run']['gpuSelection']>,
) {
  const { run, services, diag } = rt
  try {
    await selection.flush()
    await run.asideCut?.flush()
    // Origin of the resource change: adoption of a readback rewrote the cut lists.
    if (services.adoptViewCut()) run.gate.resourcesChanged(CAUSE.cutAdopted)
  } catch (error) {
    // Said, never a lost device: only `device.lost` says that (#1483).
    diag.diagnosticFailure('gpu-selection-flush-failed', error)
  }
}

/** One settle of a flush, over the target `barrier` it holds (`barrierAnswer`): what the device answers waited
 *  for and the pose drawn after each, then the pose's textures and shadows (`settlePose`), the
 *  residency, the timing and the cut's readback adopted. */
async function settleFlushed(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice | undefined,
  pictured: boolean,
  redraw: () => void,
  barrier: CubeBarrier,
) {
  const { run, timing, services } = rt
  // A frame held on a device answer (`holdWebgpuFrame`) drew nothing, no cut to adopt below: the
  // answer is waited for and the pose drawn, as `pendingWebgpuFrame` does, then what an image
  // swapped in (`barrierAnswer`). A redraw may ask again (a view resized meanwhile); a refused
  // grant stays settled, a failed compile is no longer awaited, so the loop ends.
  // Texture tiles are part of preparing a pose, not of a per-image decoration: a surface read at
  // a coarse level will change when its tile arrives. `render` only admits a byte budget per
  // image; the barrier converges the rest here, outside the measured loop, then drains the shadow
  // maps, and starts again as long as a drain redrew something (`settlePose`): a drained pose is
  // a pose served as well as the pool can give, whose shadow describes the image. Its images are
  // the view as it stands (`redraw`). What one of them swapped in — the clouds, once the images
  // before made their volumes — is waited for in turn, or drawn where it landed during the settle's
  // own waits on the device (`swapsLanded`), and the pose settled again: the flush ends on the
  // image drawn with every program its scene asks.
  let answer = barrierAnswer(rt, barrier)
  do {
    for (; answer; answer = barrierAnswer(rt, barrier)) {
      await answer
      redraw()
    }
    await settlePose(rt, gpuDevice, pictured, redraw)
    answer = barrierAnswer(rt, barrier)
  } while (answer)
  await services.bootstrapState.ensure()
  await services.residency.pending
  // The step of a runtime field's build the images let go — its plan, its chunk, its assembly —
  // lands before the next image, which a build waits for (`distanceFieldsSettled`).
  await distanceFieldsSettled(rt)
  // The bounce pools' statistics in flight land before the next image, which holds or draws on as they count (`working`).
  const { probes, translucency, diffuseGrid } = rt.bounce
  await Promise.all([probes, translucency?.probes, diffuseGrid?.probes].map((it) => it?.settled()))
  if (run.coverageBudgetEvent) {
    sendCoverageBudget(rt.context.onDiagnostic, run.coverageBudgetEvent)
    run.coverageBudgetEvent = undefined
  }
  await timing.gpuTiming?.flush()
  reportProgress(rt)
  if (run.gpuSelection) await adoptFlushedCut(rt, run.gpuSelection)
}

/** Settles everything the last render left in flight: texture tiles, residency, timing, the GPU
 *  selection readback and the explicit image readback — skipped under `image: false`: a wait for
 *  pages takes no picture, and a view the world's loop keeps redrawing never holds one still. */
export async function flushWebgpuPages(rt: WebgpuPagesRuntime, options: { image?: boolean } = {}) {
  const { run, gpu, capture } = rt,
    gpuDevice = gpu.device
  // A barrier of its own: what its answers note they wait for is the scene as it is now, never what
  // a barrier before noted and ended without reaching, nor what one begun meanwhile notes
  // (`cubesAwaited`): each flush holds its own target.
  const barrier: CubeBarrier = new Map()
  // A frame holding its submit for its last image's slot is sent: the wait is for its work too —
  // not for that image, drawn aside for its own slot (`../loop/slot.ts` `releaseHeld`), never put
  // on the canvas at once, a refresh early.
  releaseHeld(rt)
  // The held-image witness is NOT removed by default: a host that drains every image would then
  // never have a held image. Every drain that actually changes the image announces it itself — a
  // texture that arrives and a page that enters or leaves residency increment the resource
  // revision, an abandoned selection removes the witness. What remains is adoption of a readback,
  // which is replayed here after the host has taken its lists: it is removed below, and only when
  // it has changed something.
  await Promise.resolve()
  // An image asked while a capture draws aside is held, owed (`render.ts`).
  const redraw = () => {
    if (run.lastCamera && !run.lost) renderWebgpuPages(rt, run.lastCamera)
  }
  // A capture under way is waited out, the image owed then drawn; one an image of the flush starts
  // — whose images drew nothing meanwhile — makes the flush settle again once it is over: the flush
  // ends on the settled image of the view as it stands, past `CAPTURES_IN_A_ROW` captures refused
  // by name (`waitOutCaptures`).
  let waited = await waitOutCaptures(capture, redraw)
  for (let settled = -1; settled < waited;) {
    settled = waited
    await settleFlushed(rt, gpuDevice, options.image !== false, redraw, barrier)
    waited = await waitOutCaptures(capture, redraw, waited)
  }
  if (
    options.image !== false &&
    gpuDevice &&
    gpu.displayTexture &&
    !capture.capturing &&
    run.imageRevision > 0 &&
    capture.capturedRevision !== run.imageRevision
  )
    await readBackImage(rt, gpuDevice)
  await Promise.resolve()
}
