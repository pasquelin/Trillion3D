import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** A family whose arrival a runtime is told of (`../../session/host/onDemand.ts`, `waitArrival`). */
interface Awaited {
  waitArrival(
    holder: WebgpuPagesRuntime,
    tell: (rt: WebgpuPagesRuntime) => void,
    paused?: (rt: WebgpuPagesRuntime) => void,
  ): void
}

/**
 * THE ONE TELLING OF A RUNTIME THAT A CODE ITS FRAMES ASK MAY BE TAKEN IN: a pass slot's code
 * (`./run.ts`), the material graph's compiler (`../../materials/graph/graphCompiler.ts`). What is
 * returned files a runtime once, whatever asks it after, among those the family tells — held weakly,
 * so a session closed before leaves nothing —; the family tells it once the code arrived, whichever
 * round brings it, and at the end of each refused round's pause before: its resources move
 * (`CAUSE.programLanded`), so a view at rest draws again, the code taken in, or its next round asked
 * by the frame's entry. `asked` says whether the runtime is drawn again: one that never asked the
 * code is not.
 */
export function arrivalTelling(asked: (rt: WebgpuPagesRuntime) => boolean = () => true) {
  const filed = new WeakSet<WebgpuPagesRuntime>()
  // Captures no runtime: the family holds each weakly.
  const told = (rt: WebgpuPagesRuntime) => {
    if (asked(rt)) rt.run.gate.resourcesChanged(CAUSE.programLanded)
  }
  return (rt: WebgpuPagesRuntime, family: Awaited) => {
    if (filed.has(rt)) return
    filed.add(rt)
    family.waitArrival(rt, told, told)
  }
}
