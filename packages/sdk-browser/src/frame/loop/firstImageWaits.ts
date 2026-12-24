import { msSince, cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { pipelinesCompiling, releaseLoadHeld } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { slotsArriving } from '../slots/run.ts'
import { bandOne } from './unsettled.ts'

/** The longest a session's first image waits for what draws the view whole, in milliseconds, once
 *  the view has loaded: past it, it is shown as it is. A network cut off leaves a pass's code neither
 *  arrived nor refused (`../../session/host/onDemand.ts`). */
export const FIRST_IMAGE_WAITS_MS = 5000

/** What was on its way as the view first had loaded, each let go for good once it landed. */
type Waits = {
  /** When the view first had loaded (`cpuNow`). */
  readonly since: number
  /** The roots in place then (`GpuSelection.rootsRevision`): a cut over them, or later ones, is read. */
  readonly roots: number
  /** The records that readback asked `visible` for; none while it is awaited. */
  room?: number
  /** Whether the code of the passes the view shows, and then their programs, are awaited still. */
  code: boolean
  programs: boolean
}
const waiting = new WeakMap<WebgpuPagesRuntime, Waits>()

/** Whether the list of visible clusters holds what the roots in place at the mark asked of it. */
function listed({ run: { gpuSelection: cut } }: WebgpuPagesRuntime, waits: Waits) {
  if (!cut) return true
  if (waits.room === undefined) {
    if (cut.readRevision < waits.roots) return false
    waits.room = cut.visibleAsked
  }
  // Refused, or in place, the room is asked no more.
  return cut.visibleCap >= waits.room || !(cut.visibleAsked > cut.visibleCap)
}

/**
 * Whether the session's first image waits still, its view loaded (`viewLoading`), for what draws that
 * view whole (#1745): the readback of a cut over the roots in place, which says how long a list of
 * visible clusters they ask, and that list; the code of each pass the first view shows
 * (`slotsArriving`); then the programs the frames are held on, that code's among them. Each is what
 * was on its way as the view first had loaded, waited for once: a scene that changes at every image
 * shows its first image all the same. All of them together wait `FIRST_IMAGE_WAITS_MS` at most; past it, the
 * programs held for the load alone hold no frame any more (`releaseLoadHeld`).
 */
export function firstImageWaits(rt: WebgpuPagesRuntime) {
  let waits = waiting.get(rt)
  if (!waits) {
    const roots = rt.run.gpuSelection?.rootsRevision ?? 0
    waiting.set(rt, (waits = { since: cpuNow(), roots, code: true, programs: true }))
  }
  const short = !listed(rt, waits)
  waits.code &&= slotsArriving(rt, bandOne(rt))
  if (!waits.code) waits.programs &&= pipelinesCompiling(rt.gpu.device)
  if (!short && !waits.code && !waits.programs) return false
  if (msSince(waits.since) < FIRST_IMAGE_WAITS_MS) return true
  if (rt.gpu.device) releaseLoadHeld(rt.gpu.device)
  return false
}

/** The first image is shown: nothing is kept of its waits. */
export const endFirstImageWaits = (rt: WebgpuPagesRuntime) => void waiting.delete(rt)
