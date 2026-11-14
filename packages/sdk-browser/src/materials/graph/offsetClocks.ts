import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { presentClassKeys, type PresentClasses } from '../../gpu/core/presentClasses.ts'
import { clockMoves, clocksReadBy } from './clocks.ts'
import { graphClassOf } from './surfaceClasses.ts'

/** @internal The clocks the offsets of the classes among `keys` read (`timeReadOf`), 0 for none —
 *  what each class's compiled offset output alone uses (`CompiledGraph.outputs`): a class whose
 *  offset reads a clock moves its vertices with it; one whose colour alone reads it moves none. */
export const offsetClocksOf = (keys: readonly number[]) =>
  clocksReadBy(
    keys,
    (key) =>
      graphClassOf(key)?.program.compiled.outputs.find((o) => o.name === 'worldPositionOffset')
        ?.uses,
  )

/** The offsets' clocks of each tally of drawn classes, made again only when its classes change. */
const offsetClocksHeld = new WeakMap<PresentClasses, { revision: number; clocks: number }>()

/**
 * Whether an offset that reads a clock moves this image's vertices: one of the classes the views draw
 * (`drawnClasses`), its clock moving (`clockMoves`) — a placement at rest whose offsets sway with the
 * clock moves. What the image's stillness counts (`imageStill`, `../../post/taa/velocityFrame.ts`), and
 * what keeps the temporal pass's convergence from naming an image that clock draws
 * (`../../frame/loop/everyImage.ts`). A view with no such offset, or whose clocks stand, reads one
 * tally.
 */
export function offsetsMoving(rt: WebgpuPagesRuntime) {
  const drawn = rt.vis.drawnClasses
  let held = offsetClocksHeld.get(drawn)
  if (!held || held.revision !== drawn.revision) {
    held = { revision: drawn.revision, clocks: offsetClocksOf(presentClassKeys(drawn)) }
    offsetClocksHeld.set(drawn, held)
  }
  return clockMoves(rt, held.clocks)
}
