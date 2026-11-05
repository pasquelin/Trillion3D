import { uniqueSortedInPlace } from '../../../../math/src/scalar/integers.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { appendRootsUnder, type RootsOwner } from '../../frame/render/movedNode.ts'
import { rowPlacement } from '../../geometry/partition/rowCells.ts'
import type { RayFilter, RayTarget } from '../../api/query/types.ts'

/** The placement ranks under `targets`, each once, increasing: the roots of `layout` whose node lies in
 *  a subtree of them (`appendRootsUnder`, by the node each draws: `rootSource`), read in the scene's
 *  own tree, O(subtree) — under a loaded model's graph, walked once whatever the placements named,
 *  those of its rows that draw one of them (`rowPlacement`, as a hit names it). */
function ranksUnder(layout: RootsOwner, targets: readonly RayTarget[]) {
  const out: number[] = []
  let at = 0
  const placed = new Map<Object3D, Set<number>>()
  for (const target of targets) {
    if ('isObject3D' in target) {
      at = appendRootsUnder(layout, target, out, at)
      continue
    }
    let placements = placed.get(target.graph)
    if (!placements) placed.set(target.graph, (placements = new Set()))
    placements.add(target.placement)
  }
  for (const [graph, placements] of placed) {
    const from = at
    at = appendRootsUnder(layout, graph, out, at)
    let kept = from
    for (let i = from; i < at; i++)
      if (placements.has(rowPlacement(layout.selectionRoots[out[i]]!.placement)))
        out[kept++] = out[i]
    at = kept
  }
  out.length = at
  uniqueSortedInPlace(out)
  return out
}

/**
 * What a ray's filter lists for the kernel (`rqAdmits`, `rayPlacementWgsl.ts`): the placements under
 * `objects` but not under `skip`, met alone (`include`), or, with no `objects`, those under `skip`,
 * passed by, among the roots of `layout`. Sorted ranks, each once: the kernel finds a placement
 * among them by halves.
 */
export function rayFilterRanks(layout: RootsOwner, filter: RayFilter = {}) {
  const skipped = ranksUnder(layout, filter.skip ?? [])
  if (!filter.objects) return { ranks: skipped, include: false }
  const passed = new Set(skipped)
  return { ranks: ranksUnder(layout, filter.objects).filter((w) => !passed.has(w)), include: true }
}
