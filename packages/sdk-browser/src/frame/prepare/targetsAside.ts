import { deviceMade, startGrant } from '../../gpu/core/errorScope.ts'
import { forgetCapturedImage } from '../backend/state/capture.ts'
import { keepShownDisplay } from '../io/displayRead.ts'
import { ledgerRoom, ledgerTentative } from '../../gpu/core/deviceLedger.ts'
import { invalidateOccluderHistory } from '../io/drops.ts'
import { makePagedShadowMask } from '../../lighting/shadows/pagedShadow/frame/pagedShadowFunding.ts'
import { onView } from '../backend/state/viewSwitch.ts'
import type { FrameSize } from '../backend/state/renderScale.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { buildTargets, targetAllocationOf, translucencyPixelsOf } from './targets.ts'
import { ensureTaaTargets } from '../../post/taa/prepare.ts'
import { syncFeedbackTarget } from './feedbackVariant.ts'
import { mainViewGpu } from '../backend/state/view.ts'
import {
  destroyAside,
  emptySet,
  releaseSet,
  tradeSet,
  type AskedTargets,
  type AsideTargets,
  type TargetGrant,
  type TargetSet,
} from './targetsSet.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { sortedTranslucencyCode } from '../../modules/sortedTranslucency/engine.ts'

/*
 * Targets of another render size or other members at the display's size in place are made BESIDE
 * those in place (#831): the frames go on drawing in the old ones — no frame held for the device's
 * answer, no history restarted — and the next frame's entry swaps them in (`swapAsideTargets`),
 * the old ones freed then. Both live at once, which the device's ledger counts: a set that does not
 * fit beside the one in place is refused, said, and those in place stay drawn into while they hold
 * all but the size (`requestFrameTargets`, #1576), else the targets are asked the held way. The way
 * `setWebgpuMemoryBudgets` rebuilds the pools while the old live.
 */

/** The drawn view's targets made aside, while it has some: its grant, asked aside. */
export const asideTargets = (rt: WebgpuPagesRuntime) => {
  const grant = rt.gpu.targetGrant
  return grant?.mode === 'aside' ? grant : undefined
}

/** Whether targets made aside — the main view's, the one view they are made for (`asksAside`) — are
 *  still asked of the device, or granted and not yet swapped in: a frame held meanwhile is not the
 *  still one the page waits for, since the swap draws the next. */
export const asidePending = (rt: WebgpuPagesRuntime) => {
  const grant = mainViewGpu(rt).targetGrant
  return grant?.mode === 'aside' && (!grant.settled || grant.granted)
}

/** Whether the targets `asked`, `asked.requestedBytes` of them, are asked aside: the main view's
 *  targets in place at the same display size, which the visibility pass goes on drawing into
 *  (#816), nothing asked of them otherwise, the room for both — and for the sorted translucency's
 *  buffers of their extent, asked with them (`oitBytesFor`, #1576). */
export function asksAside(rt: WebgpuPagesRuntime, asked: AskedTargets) {
  const { gpu, vis, views, capture } = rt
  return (
    views.active === views.main &&
    !capture.capturing &&
    !!vis.visView &&
    gpu.targetGrant === undefined &&
    !!gpu.hdrTexture &&
    gpu.displaySize[0] === asked.width &&
    gpu.displaySize[1] === asked.height &&
    asked.requestedBytes +
      (sortedTranslucencyCode()?.oitBytesFor(rt, gpu.device!, translucencyPixelsOf(rt, asked)) ??
        0) <=
      ledgerRoom(gpu.device)
  )
}

/** Asks the device for the targets `asked` beside those in place, the view's grant
 *  (`gpu.targetGrant`) meanwhile; their answer is read at the next frame's entry
 *  (`swapAsideTargets`), or by `requestFrameTargets` when refused. A refusal — the device's, a
 *  throw — of a set no release dropped meanwhile is told to `refused` with the throw. */
export function makeTargetsAside(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  asked: AskedTargets,
  refused: (aside: AsideTargets, error?: unknown) => void,
) {
  const aside: AsideTargets = {
      ...asked,
      mode: 'aside',
      granted: false,
      dropped: false,
      refused,
    },
    view = rt.views.active
  const make = () =>
    ledgerTentative(device, () => onView(rt, view, () => buildAside(rt, device, aside)))
  const done = deviceMade(device, make).then(
    (made) => {
      aside.granted = !!made && !aside.dropped
      if (!made && !aside.dropped) refused(aside)
    },
    (error: unknown) => {
      destroyAside(aside)
      if (!aside.dropped) refused(aside, error)
    },
  )
  const grant: TargetGrant = startGrant(done, aside)
  rt.gpu.targetGrant = grant
  // The sorted translucency's buffers of their extent, asked with them: the swap waits for both.
  sortedTranslucencyCode()?.oitReadyFor(rt, device, aside.set?.gpu.translucency, true)
  return grant.done
}

/** Makes `aside`'s targets in the runtime's groups, those in place held apart meanwhile and put
 *  back: synchronous, no frame sees the groups between. A new render size has its own Hi-Z pyramid,
 *  made the same way. Refused — a creation that throws, a pyramid not made —, what was made goes. */
function buildAside(rt: WebgpuPagesRuntime, device: GPUDevice, aside: AsideTargets) {
  const held = emptySet(),
    made = emptySet(),
    hiz = resizes(rt, aside) ? rt.vis.gpuHiz : undefined
  aside.set = made
  tradeSet(rt, held, made)
  const pyramid = hiz?.swap(undefined)
  try {
    buildTargets(rt, device, aside, aside.requestedBytes, true)
    if (hiz && !hiz.resize(device, aside.renderWidth, aside.renderHeight))
      throw new Error('WEBGPU_HIZ_REFUSED')
  } finally {
    tradeSet(rt, made, held)
    if (hiz) aside.hiz = hiz.swap(pyramid)
  }
  return { destroy: () => destroyAside(aside) }
}

/** Whether `aside` is of another render size than the targets in place. */
const resizes = (rt: WebgpuPagesRuntime, aside: FrameSize) =>
  rt.gpu.allocatedSize[0] !== aside.renderWidth || rt.gpu.allocatedSize[1] !== aside.renderHeight

/**
 * At a frame's entry, before anything is drawn: the targets the device granted aside replace those
 * in place, which are freed — the frames before drew into them —, once the sorted translucency's
 * buffers serve them (`oitReadyFor`). The temporal history, the display's, stays; a new render
 * size restarts the occlusion history, whose pyramid is another. Returns whether they did: this
 * frame is then drawn, never held on a display colour the new targets never had
 * (`holdWebgpuFrame`).
 */
export function swapAsideTargets(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const aside = asideTargets(rt)
  if (!aside?.set || (aside.settled && !aside.granted)) return false
  // The sorted translucency's buffers of the extent swapped in, asked with the set, kept for it till
  // then, made first; refused, or fewer than the image sorts, the set is, and those in place stay
  // (#1576): never swapped into an image that waits or sums fragments.
  const oit =
    sortedTranslucencyCode()?.oitReadyFor(rt, device, aside.set.gpu.translucency) ?? 'ready'
  if (oit === 'refused') {
    destroyAside(aside)
    aside.refused?.(aside)
  }
  if (!aside.granted || oit !== 'ready') return false
  rt.gpu.targetGrant = undefined
  const { vis, run } = rt,
    resized = resizes(rt, aside),
    old: TargetSet = emptySet()
  // Made at the display's size (`asksAside`): its display, holding the image the canvas shows, kept
  // until a frame composes into the targets swapped in.
  keepShownDisplay(rt, true)
  tradeSet(rt, old, aside.set)
  // The temporal pass's render-resolution targets follow the render size swapped in, its history
  // the display's, the same (`asksAside`).
  ensureTaaTargets(rt, aside)
  // Made for the pipelines in place when they were asked: a feedback variant installed since makes
  // or releases their feedback target (`followFeedback` runs before this entry swaps them in).
  syncFeedbackTarget(rt, device)
  // Hi-Z dropped meanwhile: the pyramid made for it goes too.
  if (aside.hiz) (vis.gpuHiz ? vis.gpuHiz.swap(aside.hiz) : aside.hiz)?.destroy()
  releaseSet(old.gpu, old.vis)
  forgetCapturedImage(rt.capture)
  // The shadows' mask is a frame target: made with them, as a grant makes it.
  makePagedShadowMask(rt, device)
  if (resized) {
    invalidateOccluderHistory(run)
    run.gate.resourcesChanged(CAUSE.targetsResized)
  }
  rt.diag.engineDiagnostic('frame-allocation', 'GPU targets allocated', targetAllocationOf(rt))
  return true
}
