import type { DagRoot, PackedDag } from '../types.ts'
import { memberShift, seatMembers } from '../placement/placementTree.ts'
import { packPlacementTree } from '../placement/placementTreePack.ts'
import { countRoots } from './packCapacity.ts'
import type { PackShared } from './packRoots.ts'

/**
 * THE TREE ASLEEP IN A PACKING'S ROOM WOKEN IN PLACE (`PackedDag.roomTree`), once its rule asks it
 * (`treeAsked`, `packAppend.ts`): every placement but the world DAG's seated in the order of the
 * full build, its nodes written open (`packPlacementTree`), and the levels laid as a packing of
 * every root with that tree lays them — each member's below the tree's. The tables were laid out
 * for it from the first: the packing reads as one made with the tree seated, at that capacity.
 */
export function wakeRoomTree(packed: PackedDag, shared: PackShared) {
  const tree = packed.roomTree!,
    world = new Set(packed.world?.roots),
    // The packing's sources are its roots (`appendDagRoots`).
    sources = packed.worldSources as readonly DagRoot[]
  seatMembers(tree, sources, world)
  packPlacementTree(packed, tree)
  packed.placementTree = tree
  packed.roomTree = undefined
  const shift = memberShift(tree),
    { levels } = countRoots(sources, shared, (w) => (world.has(w) ? 0 : shift))
  tree.levels.forEach(({ count }, l) => (levels[l] = (levels[l] ?? 0) + count))
  packed.levelSizes.fill(0)
  levels.forEach((count, l) => (packed.levelSizes[l] = count))
}
