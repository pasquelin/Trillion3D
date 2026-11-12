/**
 * A CLASS MOVE'S NEW GENERATION LANDS (`classMove.ts`), in the step that joins the roots waiting
 * between two images (`../webgpuGrownCut.ts`, `adoptGrownCut`). The generation that leaves — the
 * one its rows drew, or the new one where the last write asks another class, its rows were grown
 * meanwhile, its source left, or the pass did not take its items — is parked for good and read by
 * no row's follow any more (`ClusterRoot.retired`), its items drawn no more, in that same step: the
 * image that follows draws the source once, in the class it asks, at the residency of the pages
 * both generations read. The rows' index is read again, and each source moved again where the last
 * write asks it. The tables keep the entries of a generation that left, parked, as they keep a
 * released source's (`webgpuRelease.ts`): a session's tables only grow.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import { rootBlends } from '../../geometry/selection/collectBlend.ts'
import { forgetRowRoots, rootsOfRows } from '../update.ts'
import { settleRoot } from '../hidden.ts'
import { flipWorld } from '../webgpuPlacements.ts'
import { noteKeyRecord } from '../../blend/keyRecords.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import {
  drawsAsWanted,
  liveRoot,
  pendingClassMoves,
  tellClassKept,
  wantOf,
  type ClassMove,
  type Generation,
} from './classMoves.ts'

/** A root and its rank among the roots the cut walks. */
type Ranked = { root: ClusterRoot<PageRec>; rank: number }

/** A move whose generation lands: its source, its generation, whether that one is kept, and the
 *  roots it replaces then, read by row before it joins. */
type Landing = {
  source: DrawSource
  move: ClassMove
  generation: Generation
  keeps: boolean
  leaving: readonly Ranked[]
}

/**
 * The moves whose generation is among `added`, the roots joining now, taken out of the moves: each
 * kept where its source is still drawn at the rows it was collected at and asks the class and
 * surface it was collected in, and then with the live roots it replaces, read by row before
 * `added` join the rows' index. None, in one look, while no move is in flight.
 */
export function landedClassMoves(
  rt: WebgpuPagesRuntime,
  added: readonly ClusterRoot<PageRec>[],
): Landing[] | undefined {
  const moves = pendingClassMoves(rt)
  if (!moves?.size) return undefined
  let landed: Landing[] | undefined
  for (const [source, move] of moves) {
    const generation = move.generation
    if (!generation || !added.includes(generation.roots[0])) continue
    moves.delete(source)
    const keeps =
      !move.left &&
      generation.rows === source.rows &&
      drawsAsWanted(generation.roots[0], wantOf(rt, source))
    const leaving = keeps ? rootsOfRows(rt.layout.selectionRoots, generation.rows) : []
    ;(landed ??= []).push({ source, move, generation, keeps, leaving })
  }
  return landed
}

/** The items of the blend pass standing on the views of `roots`. */
function itemsOn(rt: WebgpuPagesRuntime, roots: readonly Ranked[]) {
  const views = new Set<object>(roots.map(({ root }) => root.world))
  let held = 0
  for (const item of rt.blendState.blendGpu) if (views.has(item.matrix)) held++
  return held
}

/** `ranked` leave for good: parked and read by no row (`ClusterRoot.retired`), their copies out of
 *  the table keyed by their views, their items drawn no more — their key records written again. */
function retire(rt: WebgpuPagesRuntime, ranked: readonly Ranked[]) {
  const flip = flipWorld(rt),
    { blendState, setup, layout } = rt
  const views = new Set<object>()
  for (const { root, rank } of ranked) {
    root.retired = true
    settleRoot(root, rank, flip, false, layout.viewHidden)
    if (rootBlends(root)) views.add(root.world)
    setup.pagedBlendCopies.delete(root.world)
  }
  if (!views.size) return
  const items = blendState.blendGpu
  for (let rank = 0; rank < items.length; rank++) {
    const item = items[rank]
    if (item.retired || !views.has(item.matrix)) continue
    item.retired = true
    noteKeyRecord(blendState, rank)
  }
}

/**
 * The landed moves change hands, `added` joined from rank `first` and their copies the pass: the
 * replaced generation leaves (`retire`) — or the new one, where it is not kept or the pass did not
 * take its items, said by name —; the rows' index is read again, the rows no item reads any more
 * are no blended rows (`PlacementRows.blended`), and each source is moved again where the last
 * write asks another class than the one it draws in now — not one the pass refused, which keeps
 * its old class until a write asks again: a refusal is said once, never retried image after image.
 */
export function settleClassMoves(
  rt: WebgpuPagesRuntime,
  landed: readonly Landing[],
  added: readonly ClusterRoot<PageRec>[],
  first: number,
) {
  const refused = new Set<ClassMove>()
  for (const { source, move, generation, keeps, leaving } of landed) {
    const at = first + added.indexOf(generation.roots[0])
    const fresh = generation.roots.map((root, k) => ({ root, rank: at + k }))
    // An item per copy, or the old class stays: never half a move.
    const taken = !generation.copies.length || itemsOn(rt, fresh) === generation.copies.length
    if (keeps && !taken) {
      tellClassKept(rt, source, 'the transparent pass did not take its items')
      refused.add(move)
    }
    retire(rt, keeps && taken ? leaving : fresh)
  }
  forgetRowRoots(rt.layout.selectionRoots)
  for (const { source } of landed) {
    const live = source.rows && liveRoot(rt, source.rows)
    if (source.rows && !(live && rootBlends(live))) delete source.rows.blended
  }
  rt.run.gate.movedInPlace(CAUSE.materialChanged)
  for (const { move } of landed) if (!move.left && !refused.has(move)) move.again()
}
