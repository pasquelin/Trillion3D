import { grantPending, startGrant } from '../../gpu/core/errorScope.ts'
import { throwIfStopped } from '../io/lost.ts'
import { refusalNow } from '../../gpu/core/refusal.ts'
import { ledgerRoom } from '../../gpu/core/deviceLedger.ts'
import { releaseTargets, targetsFit, targetsHold } from './targets.ts'
import { frameExtraBytes, frameTargetAllocation } from './targetAllocation.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { viewGpu, type WebgpuView } from '../backend/state/view.ts'
import { heldTargetGrant } from '../backend/state/gpu.ts'
import { onView } from '../backend/state/viewSwitch.ts'
import {
  displayApart,
  frameSizeOf,
  sameFrameSize,
  scalesTargets,
  viewKey,
  type FrameSize,
} from '../backend/state/renderScale.ts'
import { fundFrameTargets, poolFundingPending, refreshTargetGrant } from './targetFunding.ts'
import { grantHiz, grantTargets, makeTargetsNow, refuseTargets } from './targetDevice.ts'
import { stopped } from '../io/lost.ts'
import { asksAside, makeTargetsAside } from './targetsAside.ts'
import { asideTargets } from './targetsSet.ts'
import { drawnAtAnotherSize, keepsTargets } from './displayMoving.ts'
import { displayHeldByRead } from '../io/displayRead.ts'
import { dropLayerMotion, motionCoversRefusal } from '../../blend/layerMotionHeld.ts'
import { level0LayerBytes, pyramidHeldBytes } from '../../visibility/hiz/gpu/pyramid.ts'
import {
  dropAside,
  type AskedTargets,
  type AsideTargets,
  type HeldTargets,
  type MadeTargets,
} from './targetsSet.ts'

/** True while no frame can be drawn: its targets are asked of the device the held way, or were
 *  refused at this size. The frame is then held (`holdWebgpuFrame`), and nothing is presented. */
export const frameTargetsAwaited = (rt: WebgpuPagesRuntime) => heldTargetGrant(rt.gpu) !== undefined

/** The size asked this frame: copied only when a grant starts, never allocated per frame. */
const wanted = {} as FrameSize

/** A refusal for memory: the device's, or the budget's limit (`GPU_BUDGET_EXCEEDED`). */
const memoryRefusal = (error?: unknown) => error === undefined || budgetRefusal(error)

/** A refusal of the budget's, which knows the room it lacked; never the device's own. */
const budgetRefusal = (error?: unknown) =>
  error !== undefined && /GPU_BUDGET_(EXCEEDED|UNDER_MINIMUM)/.test(String(error))

/**
 * @internal Targets the budget refused for the bytes of the layers' motion target their plan counted
 * (`motionCoversRefusal`: the room it holds takes the plan without it) are asked again at that size
 * without it (`dropLayerMotion`) until the scale's memory wait is out (`memoryRefused`, which doubles
 * at each refusal of the view's size), the grant forgotten as below. Else, at a size the
 * controller scales (`scalesTargets`): the render scale
 * is held one eighth below the targets' at this view size (`ScaleControl.capMemory`), said, and
 * the grant forgotten so the next frame asks that smaller size — the frame always draws, at the
 * resolution the budget holds. The cap is lifted again after a wait that doubles at each refusal
 * (`ScaleControl.memoryRefused`, `liftMemoryCap`): the resolution comes back once the budget holds
 * it. At the scale's floor, or for a scale the page fixed, the refused size is asked again after
 * it, at the grant's `retryAt`.
 */
export function stepDownAfterRefusal(
  rt: WebgpuPagesRuntime,
  asked: AskedTargets & { retryAt?: number },
  view: WebgpuView,
  error?: unknown,
) {
  // A plan the budget refused for its layers' motion target is asked again at the same size without
  // it (`dropLayerMotion`), at once — the grant forgotten, a record kept aside or held asked again now
  // (`retryAt`) —: the next frame draws there, its layers' motion not followed — the scene's vector
  // alone —, before any step down or wait; the scale's clock told, the target counted again once its
  // wait is out.
  if (motionCoversRefusal(rt, asked, budgetRefusal(error))) {
    const now = refusalNow()
    dropLayerMotion(
      rt,
      asked.renderWidth,
      asked.renderHeight,
      rt.views.active.scale.memoryRefused(viewKey(rt), now),
    )
    asked.retryAt = now
    const gpu = viewGpu(rt, view)
    if ((gpu.targetGrant as object | undefined) === asked) gpu.targetGrant = undefined
    rt.diag.engineDiagnostic(
      'layer-motion-dropped',
      "The GPU budget holds the frame without the layers' motion target",
      {
        kind: 'warning',
        refusedWidth: asked.renderWidth,
        refusedHeight: asked.renderHeight,
        requestedBytes: asked.requestedBytes,
      },
    )
    return
  }
  const at = rt.views.active.scale.memoryRefused(viewKey(rt), refusalNow())
  if (
    !memoryRefusal(error) ||
    !scalesTargets(rt) ||
    !rt.views.active.scale.capMemory(viewKey(rt))
  ) {
    asked.retryAt = at
    return
  }
  // `asked` is the grant record (`startGrant`): forgotten on the view that asked it.
  const gpu = viewGpu(rt, view)
  if ((gpu.targetGrant as object | undefined) === asked) gpu.targetGrant = undefined
  rt.diag.engineDiagnostic(
    'render-scale-capped',
    'The GPU budget holds the frame at a lower scale',
    {
      kind: 'warning',
      refusedWidth: asked.renderWidth,
      refusedHeight: asked.renderHeight,
      requestedBytes: asked.requestedBytes,
    },
  )
}

/** The view's Hi-Z pyramid fits the render size, or there is none. */
function hizFits(hiz: { width: number; height: number } | null | undefined, size: FrameSize) {
  return !hiz || (hiz.width === size.renderWidth && hiz.height === size.renderHeight)
}

/** A grant in flight holds the next ask back: it is not settled, or it was refused at this size and
 *  its wait (`retryAt`) is not over at `now` (`refusalNow`). */
function grantBlocks(
  pending: NonNullable<ReturnType<typeof heldTargetGrant>>,
  size: FrameSize,
  now: number,
) {
  return !pending.settled || (sameFrameSize(pending, size) && now < (pending.retryAt ?? Infinity))
}

/**
 * Whether the ask of `size` waits on the targets made aside (`requestFrameTargets`), which are
 * swapped in at a frame's entry (`swapAsideTargets`): their answer in flight; granted at this
 * display size while those in place do not fit; or refused at this size while those in place stay
 * drawn into (`keepsPrevious`), the size asked again, aside, after its wait (`retryAt`). Else they
 * go: those in place fit, the display moved, or the wait is over.
 */
function asideWaits(
  rt: WebgpuPagesRuntime,
  aside: NonNullable<ReturnType<typeof asideTargets>>,
  size: FrameSize,
  fit: boolean,
  held: boolean,
) {
  if (!aside.settled) return true
  if (aside.granted) return !fit && aside.width === size.width && aside.height === size.height
  return (
    !held &&
    sameFrameSize(aside, size) &&
    refusalNow() < (aside.retryAt ?? Infinity) &&
    keepsPrevious(rt, size)
  )
}

/**
 * Asks the device for the frame targets of the view's sizes (`frameSizeOf`), unless those in place
 * fit, a grant held is still in flight — one at a time —, or this size was refused. A size the
 * device cannot make is refused at once, by name (`SURFACE_DEVICE_LIMIT`), before anything is
 * released. The answer lands on the view that asked, whichever is drawn when it comes (`onView`).
 * The targets are made in the frame that asks them, which draws into them at once — at the
 * display's size in place, beside those (`targetsAside.ts`) —; while those in place are a previous
 * state (`keepsPrevious`), the frames go on drawing in them till the new ones are granted, and a
 * refusal leaves them in place (#1576); `held`, or refused when they are none, the targets are asked
 * the held way: those in place released, the frames held until the device answers (`askTargets`).
 */
export function requestFrameTargets(rt: WebgpuPagesRuntime, device: GPUDevice, held = false) {
  const { gpu } = rt
  // The display moves: the targets in place stay till it rests, and the scale's bounds and history,
  // which a size fitted restarts (`displayMoving.ts`).
  if (!held && keepsTargets(rt)) return
  rt.views.active.scale.liftMemoryCap(refusalNow())
  const size = frameSizeOf(rt, wanted)
  const fit = targetsFit(rt, size),
    hiz = rt.vis.gpuHiz,
    aside = asideTargets(rt)
  // Targets of this size's allocation hold its scale's extent, whichever scale made them: an image is
  // drawn at it from now (`renderedSize`).
  if (fit) gpu.allocatedScale = size.scale
  // Targets made aside that go: refused, they leave the held way where those in place are no
  // previous state (`keepsPrevious`).
  if (aside) {
    if (asideWaits(rt, aside, size, fit, held)) return grantPending(aside)
    held ||= !aside.granted && !keepsPrevious(rt, size)
    dropAside(rt)
  }
  // The view's Hi-Z pyramid fits too, at the render size.
  if (fit && hizFits(hiz, size)) {
    return refreshTargetGrant(rt, size, (error) =>
      refuseTargets(rt, { ...size, requestedBytes: gpu.targetBytes }, 'budget', error),
    )
  }
  // Made aside, the grant went above: one asked the held way is left, if any.
  const pending = heldTargetGrant(gpu)
  // A size refused is asked again after its wait (`memoryRefused`): never every frame, never never;
  // and the held way, nothing drawn into what the device may refuse again.
  if (pending && grantBlocks(pending, size, refusalNow())) return pending.done
  held ||= !!pending
  const view = rt.views.active,
    // Granted, the record goes; refused, the size steps down on the view that asked, unless the
    // session stopped.
    settle: Settle = (asked) => (made) =>
      void (made
        ? (viewGpu(rt, view).targetGrant = undefined)
        : !stopped(rt) && stepDownOn(rt, asked, view))
  // The view's targets are in place, its pyramid is not: it alone is asked, refused as they are —
  // once the verdict on targets made at once came, which their record awaits.
  if (fit) {
    if (madePending(gpu)) return gpu.targetGrant!.done
    const asked: HeldTargets = { ...size, mode: 'held', requestedBytes: gpu.targetBytes }
    const done = grantHiz(rt, device, asked, view).then(settle(asked))
    gpu.targetGrant = startGrant(done, asked)
    return gpu.targetGrant.done
  }
  return askTargets(rt, device, size, held, !!hiz, view, settle)
}

/** Targets that settle `asked` on its view once the device answers (`requestFrameTargets`). */
type Settle = (asked: HeldTargets) => (made: boolean) => void

/**
 * Asks the device for the targets of `size` (`requestFrameTargets`): beside those in place when the
 * display keeps its size and the device has room for both (`targetsAside.ts`); while those in place
 * are a previous state, funded beside the frames first (`askBeside`); else made at once, the frame
 * drawing into them (`askNow`); the held way when `held`, or when the budget's split moves a pool
 * first (`askHeld`). The grant settles on `view`.
 */
function askTargets(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  size: FrameSize,
  held: boolean,
  hiz: boolean,
  view: WebgpuView,
  settle: Settle,
) {
  const { gpu, capture, diag, run } = rt,
    { width, height, renderWidth, renderHeight } = size
  diag.traceDiagnostic('targets-request', 'GPU frame targets request', () => ({
    frame: run.frame,
    width,
    height,
    renderWidth,
    renderHeight,
    previousSize: gpu.targetSize.slice(),
    additionalBytes: capture.captureAllocationBytes,
    // The view's pyramid, which the targets' bytes count while it exists (`frameTargetAllocation`).
    hiZReserved: hiz,
  }))
  // Thrown here, synchronously: a size beyond the device's limits releases nothing.
  const extra = frameExtraBytes(rt, size),
    requestedBytes = frameTargetAllocation(rt, size, extra),
    asked: HeldTargets = { ...size, mode: 'held', requestedBytes }
  if (!held && asksAside(rt, asked)) return makeTargetsAside(rt, device, asked, refusedAside(rt))
  if (!held && keepsPrevious(rt, size)) return askBeside(rt, device, asked, view)
  if (held || poolFundingPending(rt)) return askHeld(rt, device, asked, view, settle)
  try {
    // Funded first: a split that moves a pool is awaited, the held way.
    const funding = onView(rt, view, () => fundFrameTargets(rt, asked, asked.requestedBytes))
    return funding
      ? askHeld(rt, device, asked, view, settle, funding)
      : askNow(rt, device, asked, view)
  } catch (error) {
    // A refused funding, a size past the budget's limit: refused as the device's refusals are.
    refused(rt, asked, view, 'gpu-error', error)
  }
}

/**
 * Targets refused — by a throw, a refused funding, the device —: said by name, those in place
 * released unless the budget's split refused them before any was touched, and the refusal kept on
 * `view` as its grant: the frames hold on it while it waits to be asked again, or the size steps down
 * (`stepDownAfterRefusal`), unless the session stopped.
 */
function refused(
  rt: WebgpuPagesRuntime,
  asked: HeldTargets,
  view: WebgpuView,
  reason: string,
  error?: unknown,
) {
  // A refusal the layers' motion target covers is asked again at the same size without it
  // (`stepDownAfterRefusal`): at the same display size, the temporal history and the display shown are
  // kept for it, never restarted for a target the image can go without.
  const { displaySize } = viewGpu(rt, view),
    again =
      displaySize[0] === asked.width &&
      displaySize[1] === asked.height &&
      motionCoversRefusal(rt, asked, budgetRefusal(error))
  if (!/GPU_BUDGET_UNDER_MINIMUM/.test(String(error)))
    onView(rt, view, () => releaseTargets(rt, again))
  if (stopped(rt)) return
  refuseTargets(rt, asked, reason, error)
  const gpu = viewGpu(rt, view)
  if ((gpu.targetGrant as object | undefined) !== asked)
    gpu.targetGrant = startGrant(Promise.resolve(), asked)
  stepDownOn(rt, asked, view, error)
}

/**
 * Whether the drawn view's targets in place are a previous state the frames go on drawing in while
 * the targets of `size` are asked (#1576): a whole set as they are (`targetsHold`), at the display's
 * size asked, or at another as while the display moves (`drawnAtAnotherSize`), whatever loop leads
 * the frames and however far the size went. An image drawn in them is the one the old size gives —
 * at another display size, its resolution at the box's shape, where a held frame would show the
 * image before stretched —, never one missing a target: a set that lacks a member the frame now
 * draws into is no previous state, and the held way stays for it. Until the exact size is drawn,
 * the page is told a frame is owed (`displayOwed`).
 */
function keepsPrevious(rt: WebgpuPagesRuntime, size: FrameSize) {
  const { gpu } = rt,
    apart = displayApart(gpu)
  return gpu.displaySize[0] === size.width && gpu.displaySize[1] === size.height
    ? targetsHold(rt, apart)
    : drawnAtAnotherSize(rt, apart)
}

/**
 * The targets `asked` while those in place stay drawn into (`keepsPrevious`), as `grantTargets` asks
 * them the held way: the pools funded first — after a funding in flight —, once, then the targets
 * made in the same chain (`makeBeside`). Meanwhile the funding is the view's grant made aside: the
 * frames draw on in those in place, and the loop asks on till the targets made land and are drawn
 * (`asidePending`), a still view's too. A funding refused leaves those in place: said, its size
 * stepped down or asked again after its wait (`refusedAside`).
 */
function askBeside(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  asked: HeldTargets,
  view: WebgpuView,
) {
  const pending = poolFundingPending(rt),
    fund = () => onView(rt, view, () => fundFrameTargets(rt, asked, asked.requestedBytes))
  let funding: Promise<void> | undefined
  try {
    funding = pending ? pending.then(fund) : fund()
  } catch (error) {
    funding = Promise.reject(error)
  }
  if (!funding) return makeBeside(rt, device, asked, view)
  const record: AsideTargets = { ...asked, mode: 'aside', granted: false, dropped: false }
  // Still the view's grant: no release dropped it, nothing was asked since, the session lives.
  const ours = () => viewGpu(rt, view).targetGrant === grant && !record.dropped && !stopped(rt)
  const grant = startGrant(
    funding.then(
      () => {
        if (!ours()) return
        viewGpu(rt, view).targetGrant = undefined
        return makeBeside(rt, device, asked, view)
      },
      (error: unknown) => void (ours() && refusedAside(rt, view)(record, error, 'budget')),
    ),
    record,
  )
  // Two fundings never move the pools at once (`poolFundingPending`).
  rt.run.funding.refreshing = startGrant(funding.catch(() => {}))
  viewGpu(rt, view).targetGrant = grant
  return grant.done
}

/**
 * The targets `asked`, funded, made while those in place stay (`askBeside`): aside where the device
 * has room for both (`asksAside`), else at once in place of them (`askNow`), as a native renderer
 * remakes its scene textures — unless the budget cannot hold them once those are released: those
 * then stay, the size refused (`refusedBeside`), never released for a set the budget refuses.
 */
function makeBeside(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  asked: HeldTargets,
  view: WebgpuView,
) {
  return onView(rt, view, () => {
    if (asksAside(rt, asked)) return makeTargetsAside(rt, device, asked, refusedAside(rt, view))
    if (asked.requestedBytes > ledgerRoom(device) + releasedBytes(rt, asked))
      return refusedBeside(rt, asked, view, 'budget')
    try {
      return askNow(rt, device, asked, view)
    } catch (error) {
      // Made in place of those, which went first: refused as the device's refusals are.
      refused(rt, asked, view, 'gpu-error', error)
    }
  })
}

/** The bytes the drawn view's targets in place give back when those of `asked` are made in place of
 *  them (`makeTargets`), at that moment: all but what stays held — at the display's size, the
 *  temporal history and the display holding the image shown while a read under way keeps it
 *  (`displayHeldByRead`); at another render size, the view's Hi-Z pyramid (`hizRetiredBytes`). */
const releasedBytes = (rt: WebgpuPagesRuntime, asked: FrameSize) => {
  const { gpu } = rt
  const kept =
    gpu.displaySize[0] === asked.width && gpu.displaySize[1] === asked.height
      ? (gpu.temporal?.historyBytes ?? 0) + displayHeldByRead(rt)
      : 0
  return gpu.targetBytes - kept - hizRetiredBytes(rt.vis.gpuHiz, asked)
}

/** The bytes of the view's Hi-Z pyramid `hiz` that the targets of `asked` keep held as they are made
 *  (`makeTargets`): at another render size the pyramid is retired, freed once the frames that name it
 *  are done, the one of that size made beside it meanwhile (`hizResize`) — its level 0's opaque and
 *  front layers and its mips, as the targets count them (`frameTargetAllocation`). None where it keeps
 *  its size: neither made nor freed, it is in the bytes asked and in those given back alike. */
function hizRetiredBytes(hiz: { width: number; height: number } | undefined, asked: FrameSize) {
  if (!hiz?.width || hizFits(hiz, asked)) return 0
  return pyramidHeldBytes(hiz.width, hiz.height) + level0LayerBytes(hiz.width, hiz.height)
}

/**
 * Targets refused while those in place stay (`keepsPrevious`), before any was made: said by name,
 * nothing released, the refusal kept on `view` as its grant made aside — which holds no frame
 * (`frameTargetsAwaited`) — and the size steps down, or is asked again after its wait
 * (`stepDownAfterRefusal`).
 */
function refusedBeside(
  rt: WebgpuPagesRuntime,
  asked: AskedTargets,
  view: WebgpuView,
  reason: string,
) {
  if (stopped(rt)) return
  const record: AsideTargets = { ...asked, mode: 'aside', granted: false, dropped: false }
  viewGpu(rt, view).targetGrant = startGrant(Promise.resolve(), record)
  refusedAside(rt, view)(record, undefined, reason)
}

/** What a set refused aside on `view` does — the device's refusal, or a throw —: said by name, and
 *  its size steps down or waits to be asked again (`stepDownAfterRefusal`), whichever way the next
 *  frame asks it (`requestFrameTargets`). */
const refusedAside =
  (rt: WebgpuPagesRuntime, view = rt.views.active) =>
  (
    aside: AsideTargets,
    error?: unknown,
    reason = error === undefined ? 'gpu-out-of-memory' : 'gpu-error',
  ) => {
    if (stopped(rt)) return
    refuseTargets(rt, sizesOf(aside), reason, error)
    stepDownOn(rt, aside, view, error)
  }

/** The sizes and bytes a grant record asked, apart from what its record holds besides. */
const sizesOf = ({
  width,
  height,
  renderWidth,
  renderHeight,
  scale,
  apart,
  requestedBytes,
}: AskedTargets): AskedTargets => ({
  width,
  height,
  renderWidth,
  renderHeight,
  scale,
  apart,
  requestedBytes,
})

/** `stepDownAfterRefusal` on the view that asked, whichever is drawn when the answer comes: its
 *  scale, its wait. */
const stepDownOn = (
  rt: WebgpuPagesRuntime,
  asked: AskedTargets & { retryAt?: number },
  view: WebgpuView,
  error?: unknown,
) => onView(rt, view, () => stepDownAfterRefusal(rt, asked, view, error))

/** Whether `gpu`'s targets were made at once and the device's verdict on them has not come
 *  (`askNow`). */
export const madePending = (gpu: Pick<WebgpuPagesRuntime['gpu'], 'targetGrant'>) =>
  gpu.targetGrant?.mode === 'made' && !gpu.targetGrant.settled

/** What follows the verdict on targets made at once, said if it throws: the frame that made them
 *  drops the answer (`void requestFrameTargets`). */
const heard = (rt: WebgpuPagesRuntime, answer: Promise<unknown>) =>
  answer.then(
    () => {},
    (error: unknown) => rt.diag.diagnosticFailure('frame-targets-answer-failed', error),
  )

/** The targets `asked` the held way (`grantTargets`), after the pools' funding `funded` if given:
 *  those in place released, the frames held until the device answers. Granted, the record goes;
 *  refused — a throw too —, it stays, settled, and holds the frames at this size (`refused`). */
function askHeld(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  asked: HeldTargets,
  view: WebgpuView,
  settle: Settle,
  funded?: Promise<void>,
) {
  const done = grantTargets(rt, device, asked, view, funded).then(settle(asked), (error: unknown) =>
    refused(rt, asked, view, 'gpu-error', error),
  )
  rt.gpu.targetGrant = startGrant(done, asked)
  return rt.gpu.targetGrant.done
}

/**
 * The targets `asked` made in this frame (`makeTargetsNow`), the view's grant until the device's
 * verdict. Granted, the record goes. Refused while the session lives and still the view's — another
 * size made since is answered for itself —, they are refused as the held way's are (`refused`). A
 * device whose refusal made what the frames drew with invalid abandons the session first
 * (`madeNow`).
 */
function askNow(rt: WebgpuPagesRuntime, device: GPUDevice, asked: HeldTargets, view: WebgpuView) {
  const granted = makeTargetsNow(rt, device, asked, view)
  const record: MadeTargets = { ...asked, mode: 'made' }
  const verdict = granted.then((kept) => {
    // Read on the view when the verdict comes: drawn or not then, its grant lives with it.
    const gpu = viewGpu(rt, view)
    if (gpu.targetGrant !== record || stopped(rt)) return
    if (kept) gpu.targetGrant = undefined
    else refused(rt, asked, view, 'gpu-out-of-memory')
  })
  return (viewGpu(rt, view).targetGrant = startGrant(heard(rt, verdict), record)).done
}

/** Await or retry the current target grant before preparation or capture. */
export async function grantFrameTargets(rt: WebgpuPagesRuntime, device: GPUDevice) {
  // Awaited, never swapped later: targets made aside meanwhile go.
  await grantPending(rt.gpu.targetGrant)
  dropAside(rt)
  rt.gpu.targetGrant = undefined
  await requestFrameTargets(rt, device, true)
  if (!frameTargetsAwaited(rt)) return
  // A session stopped meanwhile says so, rather than a refusal.
  throwIfStopped(rt)
  throw new Error('WEBGPU_FRAME_TARGETS_REFUSED')
}
