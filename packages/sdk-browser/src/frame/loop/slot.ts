// The paced image's slot (`../framePace.ts`): the main image the loop draws goes on the canvas a
// fixed number of ticks after its frame began, and a frame drawn before the last image went on the
// canvas holds its submit till that present.
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { onView } from '../backend/state/viewSwitch.ts'
import { frameTargetsAwaited } from '../prepare/targetGrant.ts'
import { abandonFrameEncoder, submitColorCopy } from '../render/encoder.ts'
import type { KeptComposition } from '../../lighting/deferred/deferred.ts'
import { presentHeld } from './present.ts'

/** The image owed at its slot while a frame drawn before it holds its submit, and that submit. */
type Owed = {
  /** When the image goes on the canvas, ms on the frames' clock (`presentDue`); NaN, none owed. */
  due: number
  /** What it was composed into: the canvas alone (`canvasOnly`) or the display colour. */
  kept: KeptComposition | undefined
  display: GPUTexture | undefined
  /** The held image: its last part, the selection riding in it, what `submitColorCopy` sends it
   *  with, and what follows its submit (`afterImage`). None while no frame holds its submit. */
  part: GPUCommandEncoder | undefined
  selection: WebgpuPagesRuntime['timing']['frameSelection']
  device: GPUDevice | undefined
  width: number
  height: number
  presented: boolean
  then: ((rt: WebgpuPagesRuntime) => void) | undefined
}

/** Each runtime's owed image, by its run state: made at its first hold, reused after. */
const owedOf = new WeakMap<object, Owed>()

function owed({ run }: WebgpuPagesRuntime) {
  let owing = owedOf.get(run)
  if (!owing) {
    owing = {
      due: NaN,
      kept: undefined,
      display: undefined,
      part: undefined,
      selection: undefined,
      device: undefined,
      width: 0,
      height: 0,
      presented: false,
      then: undefined,
    }
    owedOf.set(run, owing)
  }
  return owing
}

/** Whether an image is owed at its slot while a frame drawn before it went on: no present of the
 *  main view's puts anything on the canvas before it (`hold.ts`). */
export const owesPresent = (rt: WebgpuPagesRuntime) =>
  Number.isFinite(owedOf.get(rt.run)?.due ?? NaN)

/** Whether the frame drawn now holds its image's submit (`sendImage`): an image drawn, not sent. */
export const holdsImage = (rt: WebgpuPagesRuntime) => !!owedOf.get(rt.run)?.part

/**
 * A PACED IMAGE IS PUT ON THE CANVAS AT ITS SLOT. At each tick the loop reads, `at`, where the
 * pace spaces the frames (`ScaleControl.presentsAfter`), the main image the loop draws goes on the
 * canvas `presentsAfter` ticks later, never with its frame (`../render/encoder.ts`
 * `waitsForSlot`): shown a refresh later whether its work ends a refresh before or within that
 * one, as the reference's pacer presents at the frame's start and its interval. The device runs
 * its work in the order submitted, and a present behind the next frame's work would wait for it:
 * a tick the loop draws puts an image still owed on the canvas first (a tick lost, a hidden page)
 * — unless the image is the only one the loop draws and goes at its slot (`alone`, `slot`), where
 * the frame drawn now holds its submit till that present (`sendImage`), the pace's images a
 * refresh later (`../framePace.ts` `late`). A tick the loop leaves out (`skips`) puts the image
 * owed on the canvas once due (`presentDue`), the frame held behind it then sent; a tick it draws
 * dates its own (`presentFrom`) where the images go at their `slot`, not under a view placed over
 * the canvas.
 */
export function presentAtSlot(
  rt: WebgpuPagesRuntime,
  at: number,
  skips: boolean,
  slot: boolean,
  alone: boolean,
) {
  const { run, gpu } = rt,
    owing = owed(rt)
  if (Number.isFinite(owing.due) && (!skips || owing.due <= at)) release(rt, owing)
  if (Number.isFinite(run.presentDue) && (!skips || run.presentDue <= at)) {
    if (!skips && run.presentDue > at && slot && alone) {
      owing.due = run.presentDue
      owing.kept = gpu.canvasOnly
      owing.display = gpu.composedDisplay
    } else if (gpu.device && !run.lost) presentHeld(rt, gpu.device, frameTargetsAwaited(rt))
    run.presentDue = NaN
  }
  if (!skips) run.presentFrom = slot ? at : NaN
}

/** The owed image put on the canvas from what it was composed into — the frame held since composed
 *  its own —, then the held frame sent behind it; on a lost device, dropped (`dropHeld`). */
function release(rt: WebgpuPagesRuntime, owing: Owed) {
  const { gpu, run } = rt,
    { canvasOnly, composedDisplay } = gpu
  if (run.lost || !gpu.device) return dropHeld(rt)
  // A frame held since composed its own image — into the same display colour where the owed one
  // was copied from it, whatever the records say.
  const composedSince =
    !!owing.part || owing.kept !== canvasOnly || owing.display !== composedDisplay
  owing.due = NaN
  gpu.canvasOnly = owing.kept
  gpu.composedDisplay = owing.display
  try {
    presentHeld(rt, gpu.device, frameTargetsAwaited(rt))
  } finally {
    gpu.canvasOnly = canvasOnly
    gpu.composedDisplay = composedDisplay
    // The canvas holds the owed image, not the one the frame drawn since composed.
    if (composedSince) gpu.presenter?.forget()
  }
  owing.kept = owing.display = undefined
  const { part, then } = owing
  if (!part) return
  owing.part = owing.then = undefined
  rt.timing.frameEncoder = part
  rt.timing.frameSelection = owing.selection
  owing.selection = undefined
  submitColorCopy(rt, owing.device!, part, owing.height, owing.width, owing.presented)
  then?.(rt)
}

/** The main image's submit (`submitColorCopy`): held where an image is owed at its slot, `part` is
 *  the frame's own last part — a frame drawn before the slot (`presentAtSlot`) — and its image
 *  waits for its own slot, taking no canvas texture now (`presentDue`); the frame's encoder and
 *  the selection riding in it set aside till then. Sent now otherwise, the image owed put on the
 *  canvas first. */
export function sendImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  part: GPUCommandEncoder,
  height: number,
  width: number,
  presented: boolean,
) {
  const owing = owedOf.get(rt.run),
    { timing, run } = rt
  if (
    !owing ||
    !Number.isFinite(owing.due) ||
    owing.part ||
    part !== timing.frameEncoder ||
    !Number.isFinite(run.presentDue)
  ) {
    // An image sent now — one that takes the canvas itself — never goes before the one owed.
    if (owing && Number.isFinite(owing.due) && !owing.part) release(rt, owing)
    return submitColorCopy(rt, device, part, height, width, presented)
  }
  owing.part = part
  owing.selection = timing.frameSelection
  owing.device = device
  owing.height = height
  owing.width = width
  owing.presented = presented
  timing.frameEncoder = timing.frameSelection = undefined
}

/** What follows the main image's submit, `then`: once the image is sent — at once, or behind the
 *  present its frame holds its submit for. */
export function afterImage(rt: WebgpuPagesRuntime, then: (rt: WebgpuPagesRuntime) => void) {
  const owing = owedOf.get(rt.run)
  if (owing?.part) owing.then = then
  else then(rt)
}

/** A held frame sent at once, the image it waits for put on the canvas first, the main view's
 *  state drawn for it: before any other image begins, a wait for the device, a capture — nothing
 *  reaches the device ahead of the held frame's work, which its writes would change. */
export function releaseHeld(rt: WebgpuPagesRuntime) {
  if (!holdsImage(rt)) return
  if (rt.views.active === rt.views.main) release(rt, owed(rt))
  else onView(rt, rt.views.main, releaseMain)
}

const releaseMain = (rt: WebgpuPagesRuntime) => release(rt, owed(rt))

/** The session goes: a held frame is dropped unsent (`abandonFrameEncoder`), nothing owed. */
export function dropHeld(rt: WebgpuPagesRuntime) {
  const owing = owedOf.get(rt.run)
  if (!owing) return
  const { part } = owing
  owing.due = NaN
  owing.kept = owing.display = owing.then = owing.part = undefined
  if (!part) return
  rt.timing.frameEncoder = part
  rt.timing.frameSelection = owing.selection
  owing.selection = undefined
  abandonFrameEncoder(rt)
}
