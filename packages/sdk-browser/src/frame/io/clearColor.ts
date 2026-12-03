import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** A new clear colour, `0xrrggbb`: every pass reads it at the next frame, and the held frame is broken — the resource revision alone, nothing walked.
 *  The colour held already breaks nothing. */
export function setWebgpuClearColor(rt: WebgpuPagesRuntime, clearColor: number) {
  if (rt.run.clearColor === clearColor) return
  rt.run.clearColor = clearColor
  rt.run.gate.resourcesChanged(CAUSE.clearColor)
}
