import { refusalNow } from '../../gpu/core/refusal.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { heldTargetGrant } from '../backend/state/gpu.ts'

/** The whole milliseconds left before the targets' size the device refused is asked again
 *  (`retryAt` on `refusalNow`, rounded up: 0 once due), -1 with no refusal waiting: what a frame
 *  held on `targets refused` waits for. Its own module: the diagnostics read it without reaching
 *  the frame's device answers (`deviceAnswer.ts`), which reach back to them. */
export function targetsRetryInMs(rt: WebgpuPagesRuntime) {
  const retryAt = heldTargetGrant(rt.gpu)?.retryAt
  return retryAt === undefined ? -1 : Math.ceil(Math.max(0, retryAt - refusalNow()))
}
