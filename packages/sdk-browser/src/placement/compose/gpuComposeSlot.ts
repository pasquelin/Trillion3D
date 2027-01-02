/**
 * A PARENT'S MOVE FOLLOWED (`gpuCompose.ts`): its world held, its rows' draw bins made again when
 * its winding turned, the tree groups and the transparent entries of its roots told, its move told
 * to the shadow mobility.
 */
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import { matrixWindingCw } from '../../../../math/src/matrix/orientation.ts'
import { sameElements } from '../../../../math/src/matrix/matrixElements.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { followTurn, moveRootRows, poseEntries } from '../../frame/render/movedRoot.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { slotRanks, type ComposeState, type SlotGroups } from './gpuComposeState.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { noteMovedRank } from '../roots/rootMoves.ts'
import { partitionRow } from '../../geometry/dag/placement/placementOrder.ts'

/** The draw bins of the rows of `slot`'s roots are made again, from the world the GPU composes:
 *  a mirror changes which face each row's bin culls (`pipelineFor.ts`). Called when the parent's
 *  move turned its winding, decided off the two worlds the move compares (`settleSlot`), no
 *  winding held beside them; the rows are written as a row moved is (`moveRootRows`), once a turn,
 *  never a move. */
function remakeBins(rt: WebgpuPagesRuntime, state: ComposeState, slot: number) {
  for (const rank of slotRanks(state, slot)) moveRootRows(rt, rt.layout.selectionRoots[rank], rank)
}

type Selection = NonNullable<WebgpuPagesRuntime['run']['gpuSelection']>

/** One root more (`by` 1) or less (-1) in group `g` of a slot's list; none outside the tree. */
function countIn(held: SlotGroups, g: number, by: number) {
  if (g < 0) return
  const now = (held.count.get(g) ?? 0) + by
  if (now) held.count.set(g, now)
  else held.count.delete(g)
}

/** The groups `slot`'s roots stand in now, each counted, its partition's rows' noted. */
function slotGroups(
  rt: WebgpuPagesRuntime,
  state: ComposeState,
  selection: Selection,
  slot: number,
) {
  const held: SlotGroups = {
    groups: undefined,
    count: new Map(),
    rows: new Map(),
    treeless: selection.treeSeating < 0,
  }
  for (const rank of slotRanks(state, slot)) {
    const g = selection.groupOf(rank)
    countIn(held, g, 1)
    if (partitionRow(rt.layout.selectionRoots, rank)) held.rows.set(rank, g)
  }
  return held
}

/** The groups of the placement tree `slot`'s roots stand in fit again before the next cut: their
 *  leaves moved with the parent. One name a group, never one a root; the list is made once, as the
 *  slot's roots change, a cut is made over the tree again or a tree wakes where none was, and kept
 *  as the tree's seats trade: each placement they traded since (`takeTraded`) — a partition's row,
 *  the only kind they trade (`../../geometry/dag/tree/treeSeats.ts`) — moves in the list of the
 *  slot that composes it, which no other root is read again for. */
function moveGroups(rt: WebgpuPagesRuntime, state: ComposeState, slot: number) {
  const selection = rt.run.gpuSelection
  if (!selection) return
  if (state.groups?.cut.deref() !== selection)
    state.groups = { cut: new WeakRef(selection), bySlot: new Map() }
  const { bySlot } = state.groups
  selection.takeTraded((w) => {
    const traded = w < state.roots ? bySlot.get(state.parentOf[w]) : undefined,
      was = traded?.rows.get(w)
    if (!traded || was === undefined) return
    const now = selection.groupOf(w)
    if (now === was) return
    countIn(traded, was, -1)
    countIn(traded, now, 1)
    traded.rows.set(w, now)
    traded.groups = undefined
  })
  let held = bySlot.get(slot)
  if (!held || (held.treeless && selection.treeSeating >= 0)) {
    held = slotGroups(rt, state, selection, slot)
    bySlot.set(slot, held)
  }
  held.groups ??= Int32Array.from(held.count.keys())
  selection.groupsMoved(held.groups)
}

/** No root linked anew: a parent's world sent alone. */
const NO_RANKS: readonly number[] = []

/** What follows root `rank` once its composed world moved: the corners of a blended root's transparent
 *  entries are written again, from the world the GPU composes, and a sprite's turn is taken again at
 *  it (`followTurn`). */
function followComposed(rt: WebgpuPagesRuntime, root: ClusterRoot<PageRec>, rank: number) {
  followTurn(rt, root, rank)
  poseEntries(rt, root)
}

/** The roots of `slot`, whose parent moved, composed again by the next worlds pass, their world
 *  versions moved, each followed where the CPU knows its world (`follows`): one walk of the slot's
 *  roots a move, for a model carries every HLOD actor of its world, tens of thousands of them. */
function composeAgain(rt: WebgpuPagesRuntime, state: ComposeState, slot: number, follows: boolean) {
  const ranks = slotRanks(state, slot),
    roots = rt.layout.selectionRoots
  for (let k = 0; k < ranks.length; k++) {
    const rank = ranks[k],
      root = roots[rank]
    worldMoved(root, rank)
    noteMovedRank(state.composed, rank)
    if (follows) followComposed(rt, root, rank)
  }
}

/** The parent at `slot` moved where the GPU alone knows (`gpuParents.ts`): what follows a move follows
 *  it (`settleSlot`), but for a turn of its winding, which a body's pose never makes, and what the CPU
 *  reads a world for. */
export function moveSlotOnGpu(rt: WebgpuPagesRuntime, state: ComposeState, slot: number) {
  state.movedSince = true
  rt.lights.mobility.moveLead(slot, state.ranksOf[slot])
  state.slotVersions[slot] = ++state.version
  composeAgain(rt, state, slot, false)
  moveGroups(rt, state, slot)
}

/** The parent's world at `slot`, held, the slot's version drawn anew when it or a link moved; its
 *  move told to the shadow mobility and the temporal pyramid. `anew` are the roots this call linked
 *  anew or at a new local (`linkRanks`). The one decision of whether a parent moved, whoever sends
 *  its world: true when it did. */
export function settleSlot(
  rt: WebgpuPagesRuntime,
  state: ComposeState,
  {
    slot,
    p,
    world,
    relinked,
    anew = NO_RANKS,
  }: {
    slot: number
    p: number | undefined
    world: ArrayLike<number>
    relinked: boolean
    anew?: readonly number[]
  },
) {
  // Whether the parent moved: one linked now, or sent at the world it held, did not.
  const moved = p !== undefined && !sameElements(state.worlds, world, slot * MATRIX_VALUES)
  // A parent's move moves its roots: its first makes them moving casters (`mobility.moveLead`); a
  // turn of its winding, their bins.
  let turned = false
  if (moved) {
    state.movedSince = true
    const held = state.worlds.subarray(slot * MATRIX_VALUES, slot * MATRIX_VALUES + MATRIX_VALUES)
    rt.lights.mobility.moveLead(slot, state.ranksOf[slot])
    turned = matrixWindingCw(held) !== matrixWindingCw(world)
  }
  if (moved || p === undefined) state.parentsMoved.mark(slot)
  state.worlds.set(world, slot * MATRIX_VALUES)
  // The slot's composition moves only with its world or a link: a still parent sent again, and
  // every other slot, keep their composed worlds and every memo keyed by their roots' world
  // versions (`worldMoved`); its readers' views read the slot's version. A parent's move moves
  // every root it composes, composed again on the GPU (`ComposeState.composed`); a link, the roots
  // it linked alone, their versions moved and each composed again where it was linked
  // (`linkRanks`): the others stand where they stood.
  if (moved || relinked || p === undefined) state.slotVersions[slot] = ++state.version
  if (moved) {
    composeAgain(rt, state, slot, true)
    if (turned) remakeBins(rt, state, slot)
    // The groups a move moved fit again; a root linked anew is touched by its link
    // (`composedPlacement`), its group fitted with it.
    moveGroups(rt, state, slot)
  } else if (relinked)
    for (const rank of anew) followComposed(rt, rt.layout.selectionRoots[rank], rank)
  return moved
}
