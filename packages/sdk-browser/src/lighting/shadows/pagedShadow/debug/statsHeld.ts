import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { ReadbackRing } from '../../../../gpu/core/readbackRing.ts'
import type { createTextOverlay } from '../../../../diagnostic/see/textOverlay.ts'

/** What a statistics table over the image holds of a runtime: its text and the readback of its figures. */
interface StatsHeld {
  readonly overlay: ReturnType<typeof createTextOverlay>
  readonly ring: ReadbackRing<number>
}

/** Gives the text and the readback a table holds of a runtime back; whether it held them. */
export function disposeStatsHeld<K extends object>(
  states: WeakMap<K, StatsHeld>,
  rt: Pick<WebgpuPagesRuntime, 'gpu'>,
) {
  const state = states.get(rt as K)
  state?.overlay.dispose(rt.gpu.device)
  state?.ring.destroy()
  return states.delete(rt as K)
}

/** After the frame's submit: the copy of a table's figures maps, and lands a few frames late. */
export const statsHeldSubmitted = <K extends object>(states: WeakMap<K, StatsHeld>, rt: object) =>
  states.get(rt as K)?.ring.submitted()
