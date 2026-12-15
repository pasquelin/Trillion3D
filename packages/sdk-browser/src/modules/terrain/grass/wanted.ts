// Whether an image would draw a terrain's blades with their code, read while the code has not
// arrived: from the world's blades and the terrain module's word alone, so a world whose grass holds
// no variety of blades fetches no byte of their code.
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/** The blades the session's views draw: its world's (`EngineContext.grassBladesGate`), none while
 *  the terrain module or its part `grass` is off, or no grass holds a variety of blades — none
 *  either in a session no world opened, which holds no blades —: the one reading of the row and
 *  the code, so what the row wants follows what the code draws. */
export function drawnGrassBlades(rt: Pick<WebgpuPagesRuntime, 'context'>) {
  const store = rt.context.grassBladesGate
  return store && slotGateRuns(store) && store.entries.length > 0 ? store : undefined
}

/** Whether the image would draw blades: the terrain module and its part `grass` on, a grass
 *  holding a variety of blades (`drawnGrassBlades`). Allocation-free. */
export const grassBladesWanted = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  drawnGrassBlades(rt) !== undefined
