/**
 * A CLASS MOVE'S NEW GENERATION LANDS (`classMove.ts`), in the step that joins the roots waiting
 * between two images (`../webgpuGrownCut.ts`, `adoptGrownCut`). The generation that leaves — the
 * one its rows drew, or the new one where the last write asks another class, its rows were grown
 * meanwhile, its source left, or the pass did not take its items — is parked for good and read by
 * no row's follow any more (`ClusterRoot.retired`), its items drawn no more, in that same step: the
 * image that follows draws the source once, in the class it asks, at the residency of the pages
 * both generations read. The rows' index is read again, and each source moved again where the last
 * write asks it. A generation that left is kept by its source for the move back, which takes it
 * again in place of a join (`classMoveParked.ts`): a source holds one per class and surface. The
 * step is one walk of the items and of the roots joining, whatever the moves landing.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import { forgetRowRoots, rootsOfRows } from '../update.ts'
import { handOverComposed } from '../compose/gpuCompose.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import {
  drawsAsWanted,
  followBlendedRows,
  pendingClassMoves,
  tellClassKept,
  wantOf,
  type ClassMove,
  type Generation,
} from './classMoves.ts'
import { retire, type Leaving, type Ranked } from './classMoveParked.ts'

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
  let landed: Landing[] | undefined, joining: Set<object> | undefined
  for (const [source, move] of moves) {
    const generation = move.generation
    if (!generation) continue
    joining ??= new Set(added)
    if (!joining.has(generation.roots[0])) continue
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

/** How many items of the blend pass stand on the views of each of `generations`: one walk of the
 *  items for them all, none where no generation brought copies. */
function itemsOn(rt: WebgpuPagesRuntime, generations: readonly (readonly Ranked[])[]) {
  const of = new Map<object, number>()
  generations.forEach((roots, k) => {
    for (const { root } of roots) of.set(root.world, k)
  })
  const held = generations.map(() => 0)
  for (const item of rt.blendState.blendGpu) {
    const k = of.get(item.matrix)
    if (k !== undefined) held[k]++
  }
  return held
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
  const rankOf = new Map(added.map((root, k) => [root, first + k]))
  const fresh = landed.map(({ generation }) =>
    generation.roots.map((root) => ({ root, rank: rankOf.get(root)! })),
  )
  const copied = landed.some(({ generation }) => generation.copies.length > 0)
  const held = copied ? itemsOn(rt, fresh) : undefined
  const refused = new Set<ClassMove>()
  const leave = landed.map(({ source, move, generation, keeps, leaving }, k): Leaving => {
    // An item per copy, or the old class stays: never half a move.
    const taken = !generation.copies.length || held![k] === generation.copies.length
    if (keeps && !taken) {
      tellClassKept(rt, source, 'the transparent pass did not take its items')
      refused.add(move)
    }
    if (keeps && taken) return { source, roots: leaving }
    return { source: move.left ? undefined : source, roots: fresh[k] }
  })
  retire(rt, leave)
  forgetRowRoots(rt.layout.selectionRoots)
  for (const { source } of landed) followBlendedRows(rt, source)
  // The rows a parent composes follow it in the generation drawn now, where the new one is kept.
  leave.forEach(({ roots }, k) => {
    if (roots !== fresh[k]) handOverComposed(rt, roots)
  })
  rt.run.gate.movedInPlace(CAUSE.materialChanged)
  for (const { move } of landed) if (!move.left && !refused.has(move)) move.again()
}
