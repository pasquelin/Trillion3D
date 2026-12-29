import {
  RAY_TRACING_FLAG_MASKED,
  RAY_TRACING_FLAG_SKY,
  RAY_TRACING_FLAG_TRANSLUCENT,
  RAY_TRACING_FLAG_TWO_SIDED,
} from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import type { RuntimeTree } from '../../../../../sdk-core/src/lighting/rayTracingRuntime.ts'
import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { createLookedRanks } from '../../../geometry/selection/lookedRanks.ts'
import { castsFrosted } from '../../../materials/surface/transparentShadow.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'

/** The roots of the cut, as `layout.selectionRoots` lists them, that place a run-time primitive with a tree. */
export interface TracedRoot {
  readonly mesh?: number
  readonly primitive?: number
  readonly rayTracing?: RayTracingTree
  /** Whether it is let go for good (`ClusterRoot.left`): it places nothing, and wears no surface to ask a flag. */
  readonly left?: boolean
  readonly worn?: {
    readonly surface: {
      readonly side: string
      readonly alphaTest: number
      readonly transparent: boolean
      readonly sky?: boolean
      readonly transmission?: number
      readonly roughness?: number
    }
  }
}

/** Whether the root places a run-time primitive with a tree. */
export const placesTree = (root: TracedRoot) =>
  !!root.rayTracing && !root.left && root.mesh !== undefined && root.primitive !== undefined

/** What a root's surface asks of its primitive's record: a bit each. */
const TWO_SIDED = 1,
  MASKED = 2,
  TRANSLUCENT = 4,
  SKY = 8
const ASKED = [TWO_SIDED, MASKED, TRANSLUCENT, SKY]

function asksOf({ worn }: TracedRoot) {
  const surface = worn?.surface
  if (!surface) return 0
  return (
    (surface.side === 'double' ? TWO_SIDED : 0) |
    (surface.alphaTest > 0 ? MASKED : 0) |
    // A frosted surface stops a shadow ray as it casts into the maps (`castsFrosted`).
    (surface.transparent && !castsFrosted(surface) ? TRANSLUCENT : 0) |
    (surface.sky === true ? SKY : 0)
  )
}

/** A tree placed: the numbers the root at `rank`, the first that places it, names its primitive by, how many roots place it, and how many of them ask each of `ASKED`. */
interface PlacedTree {
  rank: number
  mesh: number
  primitive: number
  roots: number
  readonly asks: number[]
}

/** The flags a run-time primitive's record takes from the materials of the roots that place it: double-sided or masked where one is, translucent where all are, a sky material where all wear one. */
const flagsOf = ({ roots, asks: [twoSided, masked, translucent, sky] }: PlacedTree) =>
  (sky === roots ? RAY_TRACING_FLAG_SKY : 0) |
  (twoSided > 0 ? RAY_TRACING_FLAG_TWO_SIDED : 0) |
  (masked > 0 ? RAY_TRACING_FLAG_MASKED : 0) |
  (translucent === roots ? RAY_TRACING_FLAG_TRANSLUCENT : 0)

/** The trees of a cut whose roots place none: read only, never kept. */
const NO_TREES: readonly RuntimeTree[] = []

/** One root more, or less (`by`), places `tree` and asks `asks` of it. */
function count(tree: PlacedTree, asks: number, by: 1 | -1) {
  tree.roots += by
  ASKED.forEach((bit, k) => void (asks & bit && (tree.asks[k] += by)))
}

/** The trees `placed` holds, as the table reads them. */
const listed = (placed: ReadonlyMap<RayTracingTree, PlacedTree>): RuntimeTree[] =>
  Array.from(placed, ([tree, held]) => ({
    mesh: held.mesh,
    primitive: held.primitive,
    flags: flagsOf(held),
    tree,
  }))

/**
 * THE TREES OF THE RUN-TIME PRIMITIVES THE CUT'S ROOTS PLACE, each once, counted by the roots that place it: a root that joins,
 * leaves or is written is read alone (`createLookedRanks`), every one where a surface was written.
 */
export function createPlacedTrees() {
  const placed = new Map<RayTracingTree, PlacedTree>(),
    looked = createLookedRanks(),
    /** The trees whose first root places them no more: named again by the next. */
    unnamed = new Set<RayTracingTree>()
  /** By rank, the tree its root was counted for and what it asked. */
  let trees: (RayTracingTree | undefined)[] = [],
    asked = new Uint8Array(0),
    surfaces = -1,
    named = -1,
    list: readonly TracedRoot[] | undefined
  const forget = (rank: number) => {
    const tree = trees[rank],
      held = tree && placed.get(tree)
    if (!held) return
    count(held, asked[rank], -1)
    if (!held.roots) placed.delete(tree)
    else if (held.rank === rank) unnamed.add(tree)
  }
  const read = (root: TracedRoot, rank: number) => {
    const tree = placesTree(root) ? root.rayTracing : undefined,
      asks = tree ? asksOf(root) : 0
    if (trees[rank] === tree && asked[rank] === asks) return
    forget(rank)
    trees[rank] = tree
    asked[rank] = asks
    if (!tree) return
    let held = placed.get(tree)
    if (!held)
      placed.set(
        tree,
        (held = {
          rank,
          mesh: root.mesh!,
          primitive: root.primitive!,
          roots: 0,
          asks: [0, 0, 0, 0],
        }),
      )
    count(held, asks, 1)
  }
  const rename = (roots: readonly TracedRoot[]) => {
    for (const tree of unnamed) {
      const held = placed.get(tree)
      if (!held) continue
      held.rank = trees.indexOf(tree)
      held.mesh = roots[held.rank].mesh!
      held.primitive = roots[held.rank].primitive!
    }
    unnamed.clear()
  }
  /** The trees of `roots`, whose ranks name them since `index` (the layout's `ranksEpoch`), with what their surfaces ask at
   *  `revision` (`surfacesRevision`). */
  return (
    roots: readonly TracedRoot[],
    index: number,
    revision: number,
  ): readonly RuntimeTree[] => {
    // Ranks that name other roots: the first to place a tree, which names its primitive, may be another.
    if (roots !== list || index !== named) {
      list = roots
      named = index
      placed.clear()
      trees = []
    }
    asked = resized(asked, roots.length)
    looked(roots, roots.length, index, revision !== surfaces, (rank) => read(roots[rank], rank))
    surfaces = revision
    if (unnamed.size) rename(roots)
    if (!placed.size) return NO_TREES
    return listed(placed)
  }
}
