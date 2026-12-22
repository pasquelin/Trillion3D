/**
 * THE WORLD'S HLOD ACTORS FOLLOW THE CELLS LOADED: the cut's packing keeps slots for as many as the
 * cells hold (`../../geometry/dag/pack/packSlots.ts`), and each cell that holds its actor — as
 * the table's one hold counts them, whatever the sessions and the instances that ask
 * (`../../geometry/hlod/worldBundles.ts`) — seats it there until it lets it go
 * (`../../geometry/dag/runtime/runtimeSeats.ts`). An actor no slot is left for waits as one whose
 * bytes are late, the coarser one drawing, while a cut of more slots is made beside the running one
 * (`../../placement/growth/grownCutStart.ts`).
 */
import { slotRoom } from '../../geometry/dag/pack/packSlots.ts'
import type { DagRoot } from '../../geometry/dag/types.ts'
import type { GpuSelection } from '../../gpu/core/selection.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { WebgpuPagesCore, WebgpuPagesRuntime } from '../backend/runtime.ts'

type World = Pick<EngineContext, 'worldRoots'>

/** The slots a cut over `roots` keeps for the actors of the world `context` draws, for the cells
 *  that hold theirs now; none where it packs every actor. */
export const worldSlots = ({ worldRoots: hold }: World, roots: readonly DagRoot[]) =>
  hold?.dag && slotRoom(roots, new Set(hold.cells()))

/** Each cell that holds its actor seats it in `cut`, which becomes the session's. */
export function seatHeldCells({ worldRoots: hold }: World, cut: GpuSelection) {
  if (cut.seats && hold) for (const cell of hold.cells()) cut.seats.hold(cell)
}

/** Each cell that starts or stops holding its actor seats it in the session's cut, or lets it go,
 *  until the backend ends. */
export function followHeldCells(rt: Pick<WebgpuPagesCore, 'context' | 'signal' | 'run'>) {
  const stop = rt.context.worldRoots?.watchCells((cell, held) => {
    const seats = rt.run.gpuSelection?.seats
    if (held) seats?.hold(cell)
    else seats?.release(cell)
    // The next image reads the pages of the actor seated, or none of the one that leaves.
    if (seats) rt.run.gate.resourcesChanged(CAUSE.worldCover)
  })
  if (stop) rt.signal.addEventListener('abort', stop, { once: true })
}

/** Whether a cut of more slots is owed: actors wait for one that none leaves, more of them than
 *  waited when the device refused the last such cut (`GrowthInFlight.refusedSeats`). */
export const seatsDue = ({ run, growth }: Pick<WebgpuPagesRuntime, 'run' | 'growth'>) =>
  (run.gpuSelection?.seats?.waiting ?? 0) > (growth?.refusedSeats ?? 0)
