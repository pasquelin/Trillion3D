// Whether an image would draw a terrain's blades with their code, read while the code has not
// arrived: from the world's blades alone, so a world whose grass holds no variety of blades fetches
// no byte of their code.
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

/** The blades the session's views draw: its world's (`EngineContext.grassBlades`) while a growing
 *  grass holds a variety of blades — none while the terrain module or its part `grass` is off,
 *  whose grass holds none then; none either in a session no world opened, which holds no blades —:
 *  the one reading of the row and the code, so what the row wants follows what the code draws. */
export function drawnGrassBlades(rt: Pick<WebgpuPagesRuntime, 'context'>) {
  const store = rt.context.grassBlades
  return store && store.entries.length > 0 ? store : undefined
}

/** Whether the image would draw blades: a growing grass holding a variety of blades
 *  (`drawnGrassBlades`). Allocation-free. */
export const grassBladesWanted = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  drawnGrassBlades(rt) !== undefined
