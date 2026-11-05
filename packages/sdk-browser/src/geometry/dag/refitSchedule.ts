import { uniqueSortedInPlace } from '../../../../math/src/scalar/integers.ts'
import { TREE_SPAN, type PlacementTree } from './placement/placementTree.ts'

/** The first `count` of `ids`, increasing, replaced by their parents, each once and increasing too:
 *  how many there are. A parent is written no further on than its child was read. */
function parentsInPlace(ids: Uint32Array, count: number) {
  let parents = 0
  for (let i = 0; i < count; i++) {
    const parent = Math.floor(ids[i] / TREE_SPAN)
    if (!parents || ids[parents - 1] !== parent) ids[parents++] = parent
  }
  return parents
}

/**
 * THE ONE REFIT SCHEDULE: the nodes to fit at each level of `tree` once `groups` changed, bottom up
 * — the deepest level first, level 0 the root's —, each level's, as their index within it, increasing:
 * the groups at the deepest, then the parents of those the level below holds. The placement tree's
 * refit fits its boxes by it.
 */
export function refitLevels(tree: PlacementTree, groups: Iterable<number>) {
  const schedule: { level: number; ids: Uint32Array<ArrayBuffer> }[] = []
  const ids = Uint32Array.from(groups)
  let count = uniqueSortedInPlace(ids)
  for (let level = tree.levels.length - 1; level >= 0 && count; level--) {
    schedule.push({ level, ids: ids.slice(0, count) })
    if (level) count = parentsInPlace(ids, count)
  }
  return schedule
}
