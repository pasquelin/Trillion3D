import { deviceMade, madeNow, validated } from '../../gpu/core/errorScope.ts'
import { ledgerTentative } from '../../gpu/core/deviceLedger.ts'
import { makePagedShadowMask } from '../../lighting/shadows/pagedShadow/frame/pagedShadowFunding.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { drawnViewChanged, type WebgpuView } from '../backend/state/view.ts'
import { onView } from '../backend/state/viewSwitch.ts'
import { makeTargets, type targetAllocationOf } from './targets.ts'
import { stopped } from '../io/lost.ts'
import { fundFrameTargets, poolFundingPending } from './targetFunding.ts'
import type { AskedTargets, HeldTargets } from './targetsSet.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/* What the device is asked for one view's frame targets (`targetGrant.ts`): made under its
 * out-of-memory check — awaited the held way, read after when made at once —, or refused by name. */

/** The frame targets `asked` refused by name, and why. */
export const refuseTargets = (
  rt: WebgpuPagesRuntime,
  asked: AskedTargets,
  reason: string,
  error?: unknown,
) =>
  rt.diag.engineDiagnostic('frame-targets-refused', 'The device refused the frame targets', {
    kind: 'error',
    code: 'WEBGPU_FRAME_TARGETS_REFUSED',
    reason,
    ...asked,
    ...(error === undefined ? {} : { error: String(error) }),
  })

/** What makes `asked` on `view`, tentatively (`GpuDeviceLedger.tentative`): targets past the
 *  budget's limit are refused without refusing the session, and the scale steps down
 *  (`stepDownAfterRefusal`). Returns what they cost, and what releases them on the view. */
const targetsMaker =
  (rt: WebgpuPagesRuntime, device: GPUDevice, asked: AskedTargets, view: WebgpuView) => () =>
    ledgerTentative(device, () =>
      onView(rt, view, () => {
        const made = makeTargets(rt, device, asked, asked.requestedBytes)
        return { allocation: made.allocation, destroy: () => onView(rt, view, made.destroy) }
      }),
    )

/** Targets made on `view`: the shadows' mask with them — a frame target, in the room funded for
 *  it —, their cost said, and the view's drawing told. */
function targetsMade(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  view: WebgpuView,
  allocation: ReturnType<typeof targetAllocationOf>,
) {
  const { diag } = rt
  onView(rt, view, () => makePagedShadowMask(rt, device))
  diag.traceDiagnostic(
    'targets-transition',
    'GPU targets allocated after transition',
    () => allocation,
  )
  diag.engineDiagnostic('frame-allocation', 'GPU targets allocated', allocation)
  onView(rt, view, () => drawnViewChanged(rt, CAUSE.targetsMade))
}

/** Admit and allocate this view's targets, its Hi-Z pyramid among them (#1483): a refusal
 *  releases the attempt, never the device. `funded`: the pools' funding for them already under way
 *  (`targetGrant.ts`, `askTargets`). */
export async function grantTargets(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  asked: HeldTargets,
  view: WebgpuView,
  funded?: Promise<void>,
) {
  await poolFundingPending(rt) // One funding moves the pools at a time (#1362).
  await (funded ?? onView(rt, view, () => fundFrameTargets(rt, asked, asked.requestedBytes)))
  const made = await deviceMade(device, targetsMaker(rt, device, asked, view))
  if (stopped(rt) || !made) {
    made?.destroy()
    if (!stopped(rt)) refuseTargets(rt, asked, 'gpu-out-of-memory')
    return false
  }
  targetsMade(rt, device, view, made.allocation)
  return true
}

/**
 * The targets `asked` made at once on `view`, in the frame that asks them, funded — as a native
 * renderer makes its scene textures of a new size and draws that frame at it: never an image shown
 * stretched to the new box while the device answers. Returns the device's out-of-memory verdict on
 * them, which comes frames later (`madeNow`): false when refused. A size past the budget's limit
 * throws, nothing kept.
 */
export function makeTargetsNow(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  asked: AskedTargets,
  view: WebgpuView,
) {
  const { made, granted } = madeNow(device, targetsMaker(rt, device, asked, view))
  targetsMade(rt, device, view, made.allocation)
  return granted
}

/** `view`'s own Hi-Z pyramid at its size, under the device's out-of-memory check: false when
 *  refused, as frame targets are (`stepDownAfterRefusal`). */
export async function grantHiz(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  asked: HeldTargets,
  view: WebgpuView,
) {
  const hiz = rt.vis.gpuHiz!,
    { renderWidth: width, renderHeight: height } = asked
  // A resize that throws is refused like one the device declines: the grant never stays settled.
  const size = () => ledgerTentative(device, () => hiz.resize(device, width, height)) || undefined
  const fits = await validated(device, size, 'out-of-memory').catch(() => undefined)
  if (!fits && !stopped(rt)) refuseTargets(rt, asked, 'gpu-out-of-memory')
  onView(rt, view, () => drawnViewChanged(rt, CAUSE.targetsMade))
  return !!fits
}
