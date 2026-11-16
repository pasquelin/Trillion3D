/**
 * WHEN A CELL OF THE WORLD IS LOADED AND MAY SWITCH (`worldFollow.ts`): whether an actor is one to
 * wait for, whether a cell is loaded, whether its switch to visible or to invisible may go on
 * once the actors in it, or its own, have had their warm-up; and what the distance rule draws, the
 * one rule of the cells' words (`worldFollowState.ts`, `writeState`) and of the files held under an
 * actor (`worldHeld.ts`): whether a cell draws what lies in it (`drawsIn`), whether its actor is
 * drawn (`actorDrawn`), and whether an actor draws over a cell not shown (`actorOver`).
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
 * Cost: O(children of the cell) per question, and of each child shown along; O(1) for what a cell
 * draws, O(levels of the chain) for the actor over a cell.
 */
import { CHAIN_ACTOR } from '../../../../../sdk-core/src/manifest/worldRoots.ts'
import type { PackedWorld } from './worldLinks.ts'
import type { createSwitchWarmth } from './worldWarm.ts'

/** What the readiness reads of the follower, per cell and instance: the words the partition told,
 *  what is visible, the actors' and the placements' residency counts — an actor's roots given up
 *  for good apart (`refused`) —; `below`, each cell's children; the warm-ups, and whether the HLOD
 *  actors are on and the cells activated (`warmth`); `bits`, the told bits it reads (`CELL_TOLD`):
 *  wished, its cell files placed, one of them refused for good, its actor's hold failed, only
 *  loaded. */
type ReadyState = {
  world: Pick<PackedWorld, 'actor' | 'layer' | 'parent' | 'rootsOf' | 'rowsOf'>
  below: readonly (readonly number[])[]
  told: Uint8Array
  visible: Uint8Array
  missing: Int32Array
  refused: Int32Array
  unready: Int32Array
  warmth: Pick<ReturnType<typeof createSwitchWarmth>, 'ready' | 'hlodOn' | 'drawn'>
  bits: {
    readonly wished: number
    readonly placed: number
    readonly lost: number
    readonly failed: number
    readonly dormant: number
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

/** Whether the actor of cell `cell` at `base` stands for it and does not come: told so — its hold
 *  failed for good, or its rows wait for room the session refused (`CELL_TOLD.failed`) —, it is
 *  not resident. */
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

/** Whether cell slot `at` draws what lies in it — is shown —: the cells activated, it visible and
 *  not only loaded (`dormant`). */
const drawsIn = (r: Ready, at: number) =>
  r.warmth.drawn && r.visible[at] === 1 && !toldAt(r.told, at, r.bits.dormant)

/** Whether the distance rule draws the actor of cell `cell` at `base` (`CELL_DRAW.hlod`): the HLOD
 *  actors on, the cell not shown, and the cell it lies in — its parent — shown, or none, an actor
 *  always loaded. The cells only loaded — all of them, or this one or its parent alone —, it is not
 *  shown: the actors always loaded draw over it, and one a cell holds has no cell shown to be drawn
 *  in. A cell only loaded whose child is activated — an activating source whose grids leave out
 *  the parent's, or a parent's range below its child's — draws its actor over the child's content,
 *  as the reference shows an HLOD object while its own cell is not shown
 *  (`UWorldPartitionHLODRuntimeSubsystem::OnCellShown`). */
function actorDrawn(r: Ready, base: number, cell: number) {
  const up = r.parent[cell]
  return r.warmth.hlodOn && !drawsIn(r, base + cell) && (up < 0 || drawsIn(r, base + up))
}

/** Whether the actor of cell `cell`, at cell slot `at`, every root and row of it there, draws
 *  nothing: each of its roots given up for good, and no row of its own. One with a part of its
 *  roots given up draws the rest, a hole where they lie — as it shows from afar. */
const drawsNothing = (r: Ready, at: number, cell: number) =>
  r.rowsOf[cell] === 0 && r.refused[at] === r.rootsOf[cell].length

/** Whether an actor draws over cell `cell` at `base`, not shown: the first up the chain — its own,
 *  or the actor of a cell over it — the distance rule draws (`actorDrawn`), there to be seen:
 *  built (`stands`), every root of it resident or given up for good, and its rows placed — which
 *  an actor whose hold failed for good never is —, drawing something (`drawsNothing`). None drawn,
 *  or one drawn that is not there, no actor draws over the cell. */
function actorOver(r: Ready, base: number, cell: number) {
  for (let over = cell; over >= 0; over = r.parent[over]) {
    if (!actorDrawn(r, base, over)) continue
    const at = base + over
    return stands(r, over) && r.missing[at] === 0 && !drawsNothing(r, at, over)
  }
  return false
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
  const { world, ...follower } = state
  const { actor, layer, parent, rootsOf, rowsOf } = world
  const r: Ready = { actor, layer, parent, rootsOf, rowsOf, ...follower }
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
    /** Whether cell slot `at` draws what lies in it (`drawsIn`). */
    drawsIn: (at: number) => drawsIn(r, at),
    /** Whether the distance rule draws the actor of cell `cell` at `base` (`actorDrawn`). */
    actorDrawn: (base: number, cell: number) => actorDrawn(r, base, cell),
    /** Whether an actor draws over cell `cell` at `base`, not shown (`actorOver`). */
    actorOver: (base: number, cell: number) => actorOver(r, base, cell),
  }
}
