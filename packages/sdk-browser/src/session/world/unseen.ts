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

/** Whether `seat`, one unseen `mesh` moves to, draws: its rows taken and its batch joined. Once it
 *  waited `LIVE_MS`, `dt` more counted, the mesh is unseen no more: drawn from the row it is seated
 *  on, it waits as any other does. */
export function unseenDraws(state: BatchState, mesh: Mesh, seat: Next, dt: number) {
  const { batch, row } = seat
  if (!batch.rows || state.refusals.has(batch)) return false
  if (row >= 0 && !state.joining.has(batch)) return true
  if ((seat.waited += dt) >= LIVE_MS) {
    seat.waited = 0
    state.unseen.delete(mesh)
  }
  return false
}

/** Whether `mesh`, which no image drew, waits to be drawn in the last material it was given the
 *  session did not refuse: the newest row of one wears another than the row it is seated on. */
export function dressing({ unseen, next, seats, refusals }: BatchState, mesh: Mesh) {
  const moves = unseen.has(mesh) && next.get(mesh)
  if (!moves) return false
  let at = moves.length - 1
  while (at > 0 && refusals.has(moves[at]!.batch)) at--
  const { batch } = moves[at]!
  return !!batch.rows && !refusals.has(batch) && batch.entry !== seats.get(mesh)!.batch.entry
}

/** Whether the image draws `mesh` from the row it is seated on — its batch joined — or never will —
 *  its batch refused, or handed to no session. */
export function settled({ seats, refusals, joining }: BatchState, mesh: Mesh) {
  const { batch, row } = seats.get(mesh)!
  return !batch.rows || refusals.has(batch) || (row >= 0 && !joining.has(batch))
}
