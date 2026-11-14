/**
 * WHEN A CELL OF THE WORLD IS LOADED AND MAY SWITCH (`worldFollow.ts`): whether an actor is one to
 * wait for, whether a cell is loaded, and whether its switch to visible or to invisible may go on
 * once the actors in it, or its own, have had their warm-up.
 *
 * An actor stands for its cell while it is built and wears a page or a row; one not built stands
 * for nothing. An HLOD 0 cell is loaded once every cell file of it is placed and its placements
 * resident; a cell above it, once each actor of its children that stands for its cell is resident —
 * one whose hold failed for good too: it never is, and the cell stays invisible, the coarser actor
 * that stands for it drawing on over its children, a swap never made rather than a hole where the
 * failed actor's area would be drawn by nothing. Such a cell waits for nothing (`waitsOnFailed`):
 * no first image waits for it to show. A cell may turn visible once the actors in it — its
 * children's — are warmed up, and invisible once its own actor — drawn then, its parent visible,
 * or none, the actor always loaded — is resident and warmed up: a top whose actor failed stays
 * shown, its children's actors drawn, never its own unread one over the world.
 *
 * Cost: O(children of the cell) per question.
 */
import { CHAIN_ACTOR } from '../../../../../sdk-core/src/manifest/worldRoots.ts'
import type { PackedWorld } from './worldLinks.ts'
import type { createSwitchWarmth } from './worldWarm.ts'

/** What the readiness reads of the follower, per cell and instance: the words the partition told,
 *  what is visible, the actors' and the placements' residency counts; `below`, each cell's
 *  children; `bits`, the told bits it reads (`CELL_TOLD`): its cell files placed, its actor's hold
 *  failed. */
type ReadyState = {
  world: Pick<PackedWorld, 'actor' | 'layer' | 'parent' | 'rootsOf' | 'rowsOf'>
  below: readonly (readonly number[])[]
  told: Uint8Array
  visible: Uint8Array
  missing: Int32Array
  unready: Int32Array
  warmth: Pick<ReturnType<typeof createSwitchWarmth>, 'ready'>
  bits: { readonly placed: number; readonly failed: number }
}

/** The readiness of the cells of `state`. */
export function createCellReadiness(state: ReadyState) {
  const { world, below, told, visible, missing, unready, warmth, bits } = state
  const { actor, layer, parent, rootsOf, rowsOf } = world
  /** Whether cell `cell` has an actor that stands for it: built, wearing a page or a row. */
  const stands = (cell: number) =>
    (actor[cell] & CHAIN_ACTOR.built) !== 0 && (rootsOf[cell].length > 0 || rowsOf[cell] > 0)
  /** Whether the hold of the actor of cell `cell` at `base` failed for good. */
  const failed = (base: number, cell: number) => (told[base + cell] & bits.failed) !== 0
  /** Whether cell `cell` at `base` has an actor to wait for: one that stands for it, its hold not
   *  failed for good. */
  const usable = (base: number, cell: number) => stands(cell) && !failed(base, cell)
  return {
    /** Whether cell `cell` at `base` is loaded: every actor of its children that stands for its
     *  cell resident, a failed one never. */
    loaded(base: number, cell: number) {
      const at = base + cell
      if (layer[cell] === 0) return (told[at] & bits.placed) !== 0 && unready[at] === 0
      for (const child of below[cell])
        if (stands(child) && missing[base + child] !== 0) return false
      return true
    },
    /** Whether cell `cell` at `base` stays unloaded for an actor of its children whose hold failed
     *  for good, not resident: it will not turn visible, and nothing waits for it to. */
    waitsOnFailed(base: number, cell: number) {
      for (const child of below[cell])
        if (stands(child) && failed(base, child) && missing[base + child] !== 0) return true
      return false
    },
    /** Whether cell `cell` at `base` may turn visible: the actors in it warmed up, every one
     *  asked, none left for the next. */
    warmedIn(base: number, cell: number) {
      let ready = true
      for (const child of below[cell])
        if (usable(base, child)) ready = warmth.ready(base, child, cell, base + cell) && ready
      return ready
    },
    /** Whether cell `cell` at `base` may turn invisible: its own actor, drawn once it hides — its
     *  parent visible, or none, the actor always loaded —, resident and warmed up. One that stands
     *  for nothing waits for nothing; one not resident — on its way, or its hold failed for good —
     *  keeps the cell shown, what it draws drawn until a resident actor replaces it. */
    warmedOut(base: number, cell: number) {
      const up = parent[cell]
      if (!stands(cell) || (up >= 0 && !visible[base + up])) return true
      if (missing[base + cell] !== 0) return false
      return warmth.ready(base, cell, cell, base + cell)
    },
  }
}
