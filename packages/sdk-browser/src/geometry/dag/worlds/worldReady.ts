/**
 * WHEN A CELL OF THE WORLD IS LOADED AND MAY SWITCH (`worldFollow.ts`): whether an actor is one to
 * wait for, whether a cell is loaded, whether its switch to visible or to invisible may go on
 * once the actors in it, or its own, have had their warm-up, and whether an actor stands over a
 * cell not visible — what a cell file of it waits under (`worldFiles.ts`).
 *
 * An actor stands for its cell while it is built and wears a page or a row; one not built stands
 * for nothing. An HLOD 0 cell is loaded once every cell file of it is placed and its placements
 * resident; a cell above it, once each actor of its children that stands for its cell is resident
 * or, its hold failed for good, once that child is wished and loaded itself: it shows along, in the
 * image the cell turns visible, what it draws — its content, or its own children's actors — drawn
 * over its area, never a hole where the actor that never comes would be. A child whose actor failed
 * that cannot show along — wished no more, its content lost, or held back so itself — keeps the cell
 * invisible, the coarser actor that stands for it drawing on, and nothing waits for it
 * (`waitsOnFailed`). A cell may turn visible once the actors in it — its children's, and those in a
 * child shown along — are warmed up, and invisible once its own actor — drawn then, its parent
 * visible, or none, the actor always loaded — is resident and warmed up: one whose hold failed for
 * good (`failedOut`) stays shown while its parent is visible, and hides with it, in the image its
 * parent's actor takes over — what it draws held no longer than its parent shows, its hold let go
 * with its parent's actors. A top whose actor failed stays shown, its children's actors drawn, never
 * its own unread one over the world.
 *
 * Cost: O(children of the cell) per question, and of each child shown along; O(levels of the
 * chain) for the actor over a cell.
 */
import { CHAIN_ACTOR } from '../../../../../sdk-core/src/manifest/worldRoots.ts'
import type { PackedWorld } from './worldLinks.ts'
import type { createSwitchWarmth } from './worldWarm.ts'

/** What the readiness reads of the follower, per cell and instance: the words the partition told,
 *  what is visible, the actors' and the placements' residency counts; `below`, each cell's
 *  children; `bits`, the told bits it reads (`CELL_TOLD`): wished, its cell files placed, one of them
 *  refused for good, its actor's hold failed. */
type ReadyState = {
  world: Pick<PackedWorld, 'actor' | 'layer' | 'parent' | 'rootsOf' | 'rowsOf'>
  below: readonly (readonly number[])[]
  told: Uint8Array
  visible: Uint8Array
  missing: Int32Array
  unready: Int32Array
  warmth: Pick<ReturnType<typeof createSwitchWarmth>, 'ready'>
  bits: {
    readonly wished: number
    readonly placed: number
    readonly lost: number
    readonly failed: number
  }
}

/** What the readiness reads, taken once as it is made: the world's arrays beside the follower's
 *  (`ReadyState`). */
type Ready = Omit<ReadyState, 'world'> & ReadyState['world']

/** Whether cell `cell` has an actor that stands for it: built, wearing a page or a row. */
const stands = (r: Ready, cell: number) =>
  (r.actor[cell] & CHAIN_ACTOR.built) !== 0 && (r.rootsOf[cell].length > 0 || r.rowsOf[cell] > 0)

/** Whether cell slot `at` of `told`, the words the partition told the follower (`CELL_TOLD`), holds
 *  `bit`: the one reader of a told bit, the follower's (`worldFollowState.ts`) and the
 *  readiness's. */
export const toldAt = (told: Uint8Array, at: number, bit: number) => (told[at] & bit) !== 0

/** Whether the actor of cell `cell` at `base` stands for it and never comes: its hold failed for
 *  good, it is not resident. */
const failedOut = (r: Ready, base: number, cell: number) =>
  stands(r, cell) && toldAt(r.told, base + cell, r.bits.failed) && r.missing[base + cell] !== 0

/** Whether cell `cell` at `base` is loaded: every actor of its children that stands for its
 *  cell resident, or, its hold failed, that child wished and loaded to show along. */
function loaded(r: Ready, base: number, cell: number): boolean {
  const at = base + cell
  if (r.layer[cell] === 0) return toldAt(r.told, at, r.bits.placed) && r.unready[at] === 0
  for (const child of r.below[cell]) {
    if (!stands(r, child) || r.missing[base + child] === 0) continue
    if (
      !failedOut(r, base, child) ||
      !toldAt(r.told, base + child, r.bits.wished) ||
      !loaded(r, base, child)
    )
      return false
  }
  return true
}

/** Whether cell `cell` at `base` stays unloaded for a child whose actor failed that cannot show
 *  along: wished no more, its content lost, or held back so itself. */
function waitsOnFailed(r: Ready, base: number, cell: number): boolean {
  for (const child of r.below[cell]) {
    if (!failedOut(r, base, child)) continue
    const at = base + child
    if (
      !toldAt(r.told, at, r.bits.wished) ||
      toldAt(r.told, at, r.bits.lost) ||
      waitsOnFailed(r, base, child)
    )
      return true
  }
  return false
}

/** Whether the actors in cell `cell` at `base` — its children's, and those in a child shown
 *  along — are warmed up, every one asked, none left for the next; else slot `asker` waits. */
function warm(r: Ready, base: number, cell: number, asker: number): boolean {
  let ready = true
  for (const child of r.below[cell]) {
    if (!stands(r, child)) continue
    if (failedOut(r, base, child)) ready = warm(r, base, child, asker) && ready
    else ready = r.warmth.ready(base, child, cell, asker) && ready
  }
  return ready
}

/** Whether an actor stands over cell `cell` at `base`, not visible: its own, while the cell it
 *  lies in — its parent — is visible, or always, a top's; its parent not visible either, the one
 *  over its parent, up the chain to the first cell whose parent is visible or that has none. An
 *  actor not built stands for nothing (`stands`): no actor stands over the cell then. */
function actorOver(r: Ready, base: number, cell: number) {
  let over = cell
  for (let up = r.parent[over]; up >= 0 && !r.visible[base + up]; up = r.parent[over]) over = up
  return stands(r, over)
}

/** Whether cell `cell` at `base` may turn invisible: its own actor, drawn once it hides — its
 *  parent visible, or none, the actor always loaded —, resident and warmed up. One that stands
 *  for nothing waits for nothing; one not resident — on its way, or its hold failed for good —
 *  keeps the cell shown, what it draws drawn until a resident actor replaces it: its own, or,
 *  its hold failed, its parent's, the cell hiding with its parent. */
function warmedOut(r: Ready, base: number, cell: number) {
  const up = r.parent[cell]
  if (!stands(r, cell) || (up >= 0 && !r.visible[base + up])) return true
  if (r.missing[base + cell] !== 0) return false
  return r.warmth.ready(base, cell, cell, base + cell)
}

/** The readiness of the cells of `state`. */
export function createCellReadiness(state: ReadyState) {
  const { world, below, told, visible, missing, unready, warmth, bits } = state
  const { actor, layer, parent, rootsOf, rowsOf } = world
  const r: Ready = {
    actor,
    layer,
    parent,
    rootsOf,
    rowsOf,
    below,
    told,
    visible,
    missing,
    unready,
    warmth,
    bits,
  }
  return {
    /** Whether cell `cell` at `base` is loaded (`loaded`). */
    loaded: (base: number, cell: number) => loaded(r, base, cell),
    /** Whether cell `cell` at `base` stays unloaded for a child whose actor failed that cannot show
     *  along (`waitsOnFailed`). */
    waitsOnFailed: (base: number, cell: number) => waitsOnFailed(r, base, cell),
    /** Whether the actor of cell `cell` at `base` stands for it and never comes (`failedOut`). */
    failedOut: (base: number, cell: number) => failedOut(r, base, cell),
    /** Whether cell `cell` at `base` may turn visible: the actors in it warmed up. */
    warmedIn: (base: number, cell: number) => warm(r, base, cell, base + cell),
    /** Whether cell `cell` at `base` may turn invisible (`warmedOut`). */
    warmedOut: (base: number, cell: number) => warmedOut(r, base, cell),
    /** Whether an actor stands over cell `cell` at `base`, not visible (`actorOver`). */
    actorOver: (base: number, cell: number) => actorOver(r, base, cell),
  }
}
