import { uniqueSortedInPlace } from '../../../../math/src/scalar/integers.ts'
import type { RootsOwner } from '../../frame/render/movedNode.ts'
import { appendTargetRoots } from '../../frame/render/targetRoots.ts'
import type { PlacedTargets, RayFilter, RootTarget } from '../../api/query/types.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** The placement ranks `targets` name (`appendTargetRoots`), each once, increasing. */
function ranksUnder(layout: RootsOwner, targets: readonly RootTarget[]) {
  const out: number[] = []
  out.length = appendTargetRoots(layout, targets, out, 0)
  uniqueSortedInPlace(out)
  return out
}

/**
 * What a ray's filter lists for the kernel (`rqAdmits`, `rayPlacementWgsl.ts`): the placements under
 * `objects` but not under `skip`, met alone (`include`), or, with no `objects`, those under `skip`,
 * passed by, among the roots of `layout` — the page's nodes named as the world names them
 * (`placed`), a loaded model one placement at a time. Sorted ranks, each once: the kernel finds a
 * placement among them by halves.
 */
export function rayFilterRanks(layout: RootsOwner, filter: RayFilter = {}, placed?: PlacedTargets) {
  const named = (nodes: readonly RootTarget[]) =>
    placed ? placed.of(nodes as readonly Object3D[]) : nodes
  const skipped = ranksUnder(layout, named(filter.skip ?? []))
  if (!filter.objects) return { ranks: skipped, include: false }
  const passed = new Set(skipped)
  const met = ranksUnder(layout, named(filter.objects))
  return { ranks: met.filter((w) => !passed.has(w)), include: true }
}
