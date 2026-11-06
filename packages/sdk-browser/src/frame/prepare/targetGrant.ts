import { grantPending, startGrant } from '../../gpu/core/errorScope.ts'
import { throwIfStopped } from '../io/lost.ts'
import { refusalNow } from '../../gpu/core/refusal.ts'
import { releaseTargets, targetsFit } from './targets.ts'
import { frameExtraBytes, frameTargetAllocation } from './targetAllocation.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { viewGpu, type WebgpuView } from '../backend/state/view.ts'
import { heldTargetGrant } from '../backend/state/gpu.ts'
import { onView } from '../backend/state/viewSwitch.ts'
import {
  frameSizeOf,
  sameFrameSize,
  scalesTargets,
  viewKey,
  type FrameSize,
} from '../backend/state/renderScale.ts'
import { fundFrameTargets, poolFundingPending, refreshTargetGrant } from './targetFunding.ts'
import { grantHiz, grantTargets, makeTargetsNow, refuseTargets } from './targetDevice.ts'
import { stopped } from '../io/lost.ts'
import { asideTargets, asksAside, makeTargetsAside } from './targetsAside.ts'
import { keepsTargets } from './displayMoving.ts'
import { dropAside, type HeldTargets, type MadeTargets } from './targetsSet.ts'

/** True while no frame can be drawn: its targets are asked of the device the held way, or were
 *  refused at this size. The frame is then held (`holdWebgpuFrame`), and nothing is presented. */
export const frameTargetsAwaited = (rt: WebgpuPagesRuntime) => heldTargetGrant(rt.gpu) !== undefined

/** The size asked this frame: copied only when a grant starts, never allocated per frame. */
const wanted = {} as FrameSize

/** A refusal for memory: the device's, or the budget's limit (`GPU_BUDGET_EXCEEDED`). */
const memoryRefusal = (error?: unknown) =>
  error === undefined || /GPU_BUDGET_(EXCEEDED|UNDER_MINIMUM)/.test(String(error))

/**
 * Targets refused for memory at a size the controller scales (`scalesTargets`): the render scale
 * is held one eighth below the targets' at this view size (`ScaleControl.capMemory`), said, and
 * the grant forgotten so the next frame asks that smaller size — the frame always draws, at the
 * resolution the budget holds. The cap is lifted again after a wait that doubles at each refusal
 * (`ScaleControl.memoryRefused`, `liftMemoryCap`): the resolution comes back once the budget holds
 * it. At the scale's floor, or for a scale the page fixed, the refused size is asked again after
 * it, at the grant's `retryAt`.
 */
function stepDownAfterRefusal(
  rt: WebgpuPagesRuntime,
  asked: HeldTargets,
  view: WebgpuView,
  error?: unknown,
) {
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
 * Asks the device for the frame targets of the view's sizes (`frameSizeOf`), unless those in place
 * fit, a grant held is still in flight — one at a time —, or this size was refused. A size the
 * device cannot make is refused at once, by name (`SURFACE_DEVICE_LIMIT`), before anything is
 * released. The answer lands on the view that asked, whichever is drawn when it comes (`onView`).
 * The targets are made in the frame that asks them, which draws into them at once — at the
 * display's size in place, beside those (`targetsAside.ts`) —; `held`, or refused aside, they are
 * asked the held way: those in place released, the frames held until the device answers
 * (`askTargets`).
 */
export function requestFrameTargets(rt: WebgpuPagesRuntime, device: GPUDevice, held = false) {
  const { gpu } = rt
  // The display moves: the targets in place stay till it rests, and the scale's bounds and history,
  // which a size fitted restarts (`displayMoving.ts`).
  if (!held && keepsTargets(rt)) return
  rt.views.active.scale.liftMemoryCap(refusalNow())
  const size = frameSizeOf(rt, wanted),
    { width, height } = size
  const fit = targetsFit(rt, size),
    hiz = rt.vis.gpuHiz,
    aside = asideTargets(rt)
  // Targets made aside are swapped in at a frame's entry (`swapAsideTargets`); they go once those
  // in place fit or the display moved, and refused, the held way is taken.
  if (aside && !aside.settled) return aside.done
  if (aside?.granted && !fit && aside.width === width && aside.height === height) return
  if (aside) {
    held ||= !aside.granted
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
 * display keeps its size and the device has room for both (`targetsAside.ts`); else made at once,
 * the frame drawing into them (`askNow`); the held way when `held`, or when the budget's split moves
 * a pool first (`askHeld`). The grant settles on `view`.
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
  if (!held && asksAside(rt, asked)) return makeTargetsAside(rt, device, asked)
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
  if (!/GPU_BUDGET_UNDER_MINIMUM/.test(String(error))) onView(rt, view, () => releaseTargets(rt))
  if (stopped(rt)) return
  refuseTargets(rt, asked, reason, error)
  const gpu = viewGpu(rt, view)
  if ((gpu.targetGrant as object | undefined) !== asked)
    gpu.targetGrant = startGrant(Promise.resolve(), asked)
  stepDownOn(rt, asked, view, error)
}

/** `stepDownAfterRefusal` on the view that asked, whichever is drawn when the answer comes: its
 *  scale, its wait. */
const stepDownOn = (
  rt: WebgpuPagesRuntime,
  asked: HeldTargets,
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
