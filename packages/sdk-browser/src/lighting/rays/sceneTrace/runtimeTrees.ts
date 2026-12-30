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
  /** Whether it is let go for good (`ClusterRoot.left`): it wears no surface to ask a flag. */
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

/** Whether the root places a run-time primitive with a tree, one that deforms among them: the trace moves its triangles by the
 *  placement's pose (`sceneTraceDeformWgsl.ts`). */
export const placesTree = (root: TracedRoot) =>
  !!root.rayTracing && root.mesh !== undefined && root.primitive !== undefined

/** What a root's surface asks of its primitive's record: a bit each. */
const TWO_SIDED = 1,
  MASKED = 2,
  TRANSLUCENT = 4,
  SKY = 8
const ASKED = [TWO_SIDED, MASKED, TRANSLUCENT, SKY]
/** What a rank asks whose root places no tree or is let go for good. */
const LEFT = 16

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
  /** The flags its roots last asked: those of a tree none of them places any more. */
  flags: number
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
    flags: held.roots ? (held.flags = flagsOf(held)) : held.flags,
    tree,
  }))

/** What the roots read place. */
interface Placing {
  readonly placed: Map<RayTracingTree, PlacedTree>
  /** By rank, the tree its root was counted for and what it asked. */
  trees: (RayTracingTree | undefined)[]
  asked: Uint8Array
  /** The trees whose first root places them no more: named again by the next. */
  readonly unnamed: Set<RayTracingTree>
  /** Whether a root came to a tree none placed. */
  came: boolean
}

/** What the root at `rank` was counted for counted no more. */
function forget({ placed, trees, asked, unnamed }: Placing, rank: number) {
  const tree = trees[rank],
    held = tree && placed.get(tree)
  if (!held || asked[rank] === LEFT) return
  count(held, asked[rank], -1)
  if (held.rank === rank) unnamed.add(tree)
}

/** `held` named by `root`, at `rank`. */
function name(held: PlacedTree, root: TracedRoot, rank: number) {
  held.rank = rank
  held.mesh = root.mesh!
  held.primitive = root.primitive!
}

/** `root`, at `rank`, counted for the tree it places and what it asks of it. */
function read(p: Placing, root: TracedRoot, rank: number) {
  const { placed, trees, asked } = p,
    tree = placesTree(root) ? root.rayTracing : undefined,
    asks = !tree || root.left ? LEFT : asksOf(root),
    joins = trees[rank] !== tree
  if (!joins && asked[rank] === asks) return
  forget(p, rank)
  trees[rank] = tree
  asked[rank] = asks
  if (!tree) return
  const held = placed.get(tree) ?? unasked(root, rank)
  placed.set(tree, held)
  if (asks === LEFT) return
  if (joins && !held.roots) {
    p.came = true
    name(held, root, rank)
  }
  count(held, asks, 1)
}

/** The tree `root`, at `rank`, places, no root counted yet. */
const unasked = (root: TracedRoot, rank: number): PlacedTree => ({
  rank,
  mesh: root.mesh!,
  primitive: root.primitive!,
  roots: 0,
  asks: [0, 0, 0, 0],
  flags: 0,
})

/** The trees whose first root left named by the next, and where one came, those none places any more let go. */
function settle(p: Placing, roots: readonly TracedRoot[]) {
  const { placed, trees, asked, unnamed } = p
  for (const tree of unnamed) {
    const held = placed.get(tree)
    if (!held?.roots) continue
    const rank = trees.findIndex((placing, at) => placing === tree && asked[at] !== LEFT)
    name(held, roots[rank], rank)
  }
  if (unnamed.size) unnamed.clear()
  if (p.came) for (const [tree, { roots: live }] of placed) if (!live) placed.delete(tree)
  p.came = false
}

/**
 * THE TREES OF THE RUN-TIME PRIMITIVES THE CUT'S ROOTS PLACE, each once, counted by the roots that place it: a root that joins,
 * leaves or is written is read alone (`createLookedRanks`), every one where a surface was written. A root let go for good asks
 * nothing of its tree, which stays, the last to place it gone, till another tree comes or the ranks are compacted: the structure
 * made of the trees is made again whole, which a departure alone never asks.
 */
export function createPlacedTrees() {
  const p: Placing = {
      placed: new Map(),
      trees: [],
      asked: new Uint8Array(0),
      unnamed: new Set(),
      came: false,
    },
    looked = createLookedRanks()
  let surfaces = -1,
    named = -1,
    list: readonly TracedRoot[] | undefined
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
      p.placed.clear()
      p.trees = []
    }
    p.asked = resized(p.asked, roots.length)
    looked(roots, roots.length, index, revision !== surfaces, (rank) => read(p, roots[rank], rank))
    surfaces = revision
    settle(p, roots)
    return p.placed.size ? listed(p.placed) : NO_TREES
  }
}
