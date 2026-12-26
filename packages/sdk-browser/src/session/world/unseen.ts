/**
 * THE MESHES NO IMAGE DREW YET. A drawn mesh given another material draws from the row it holds
 * until the row of its new one draws (`seats.ts`): the screen never loses it. One no image drew has
 * nothing on the screen to keep: drawn from its first row, it would show a material the page
 * already changed. It is held hidden instead until its new row's batch joined the session
 * (`contents.ts`, `holdUnseen`), what it replaces drawn meanwhile (`leaving.ts`), then drawn as any
 * mesh that enters: from the pages that cover it, refined as the others land. Handed over once, it
 * is held no more: a page that changes its material every frame sees it, in the last one that
 * joined. A join that never ends holds it `LIVE_MS` at most, one refused not at all.
 */
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { LIVE_MS } from './residentWait.ts'
import type { BatchState, Next } from './seats.ts'

/** Whether `seat`, one an unseen mesh moves to, draws: its rows taken and its batch joined, or it
 *  waited `LIVE_MS`, `dt` more counted. */
export function unseenDraws({ refusals, joining }: BatchState, seat: Next, dt: number) {
  const { batch, row } = seat
  if (!batch.rows || refusals.has(batch)) return false
  if (row >= 0 && !joining.has(batch)) return true
  return (seat.waited += dt) >= LIVE_MS && row >= 0
}

/** Whether `mesh`, which no image drew, waits to be drawn in the last material it was given: its
 *  newest row wears another than the row it is seated on, the session taking its batch. */
export function dressing({ unseen, next, seats, refusals }: BatchState, mesh: Mesh) {
  if (!unseen.has(mesh)) return false
  const moves = next.get(mesh)
  if (!moves) return false
  const { batch, waited } = moves[moves.length - 1]!
  if (batch.entry === seats.get(mesh)!.batch.entry || waited >= LIVE_MS) return false
  return !!batch.rows && !refusals.has(batch)
}

/** The unseen meshes before an image: each that `waits` for its last material told to `hold`, each
 *  other the image draws — its batch joined, not `hidden` — or never will — its batch refused, or
 *  handed to no session — unseen no more. */
export function settleUnseen(
  { unseen, seats, refusals, joining }: BatchState,
  hidden: (mesh: Mesh) => boolean,
  waits: (mesh: Mesh) => boolean,
  hold: (mesh: Mesh) => void,
) {
  for (const mesh of unseen) {
    const { batch, row } = seats.get(mesh)!
    if (waits(mesh)) hold(mesh)
    else if (!batch.rows || refusals.has(batch)) unseen.delete(mesh)
    else if (row >= 0 && !joining.has(batch) && !hidden(mesh)) unseen.delete(mesh)
  }
}
