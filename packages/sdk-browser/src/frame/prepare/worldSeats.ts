/**
 * THE WORLD'S HLOD ACTORS FOLLOW THE CELLS LOADED: the cut's packing keeps slots for as many as the
 * cells hold (`../../geometry/dag/pack/packSlots.ts`), and each cell that holds its actor — as
 * the table's one hold counts them, whatever the sessions and the instances that ask
 * (`../../geometry/hlod/worldBundles.ts`) — seats it there until it lets it go
 * (`../../geometry/dag/runtime/runtimeSeats.ts`). An actor no slot is left for waits as one whose
 * bytes are late, the coarser one drawing. The cut takes more slots before they run out
 * (`../../geometry/dag/slotGrowth.ts`). A cut made beside the running one, for roots that join, seats
 * the loaded cells' actors before it takes its place, off the frame (`seatSteps`).
 */
import { slotRoom } from '../../geometry/dag/pack/packSlots.ts'
import type { DagRoot } from '../../geometry/dag/types.ts'
import type { WorldChain } from '../../geometry/dag/worlds/worldLinks.ts'
import type { GpuSelection } from '../../gpu/core/selection.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { atOnce } from '../scheduling.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { WebgpuPagesCore } from '../backend/runtime.ts'

type World = Pick<EngineContext, 'worldRoots'>

/** The clusters every cut keeps slots for at least, whatever the cells loaded: at open none is. A
 *  test lowers it (`EngineContext.slotFloor`), to have a small world take slots. */
const SLOT_FLOOR = 1 << 16

/** The slots a cut over `roots` keeps for the actors of the world `context` draws, for the cells
 *  that hold theirs now, and as many again (`ahead`); none where it packs every actor. In steps (`slotRoom`). */
export function* worldSlots(
  { worldRoots: hold, slotFloor: room = SLOT_FLOOR }: World & Pick<EngineContext, 'slotFloor'>,
  roots: readonly DagRoot[],
  chain: WorldChain | undefined,
  ahead: boolean,
) {
  if (!hold || !chain) return undefined
  return yield* slotRoom(roots, chain, { wanted: new Set(hold.cells()), room, ahead })
}

/** The cells that hold their actor seat it in `cut`, which is or becomes the session's, a cell a
 *  step; one that let it go since it was seated there leaves first. */
export function* seatSteps({ worldRoots: hold }: World, { seats }: GpuSelection) {
  if (!seats || !hold) return
  const held = new Set(hold.cells())
  for (const cell of seats.cells()) if (!held.has(cell)) seats.release(cell)
  for (const cell of held) {
    seats.hold(cell)
    yield
  }
}

/** `seatSteps` at once: at an open, or for the few cells that moved since the cut was made. */
export function seatHeldCells(context: World, cut: GpuSelection) {
  atOnce(seatSteps(context, cut))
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
