import { DAG_NODE_FLOATS } from '../types.ts'
import {
  dagNodeFloor,
  dagNodeVerdict,
  dagTreeVerdict,
  leafOpen,
  outsideRootDrawDistance,
} from './nodeVerdict.fixture.ts'
import { drawDistanceAt } from '../drawDistance.ts'
import { NODE_FIRST_CHILD, NODE_KIND, NODE_MAX, NODE_MIN } from '../nodeLayout.ts'
import { drawnAlways, TREE_GROUP, type PlacementTree } from '../placement/placementTree.ts'
import type { DagViewFrames } from './math.fixture.ts'
import type { PlacementIndex } from '../../selection/placements.ts'

/** The eye of the render frame, whose worlds have it taken off. */
const AT_THE_EYE = [0, 0, 0]

/** One view's verdict on node `n` read by placement `w`: `-1` rejected — outside, too fine or too
 *  coarse —, else its children. A leaf is open when a cluster of it waits for its finer group, by
 *  `childReady` (`leafOpen`, `dagNodeFloor`). A node of the placement tree is read in the tree
 *  (`treeNode`). */
function keeps(
  frames: DagViewFrames,
  packed: Descended,
  nodeInts: Uint32Array,
  n: number,
  w: number,
  childReady: ArrayLike<number> | undefined,
) {
  const { nodes } = packed,
    t = treeNode(packed, n)
  if (t >= 0) {
    const tree = packed.placementTree!
    return dagTreeVerdict(frames, tree.nodes, treeInts(tree), t)
  }
  // The root of a placement that names the distances it is drawn at is tested first, as the kernel
  // does: its world is the render frame's, the eye taken off it already, so the eye is the origin.
  if (n === packed.rootNodes[w] && packed.worlds) {
    const base = n * DAG_NODE_FLOATS
    if (
      outsideRootDrawDistance(
        drawDistanceAt(packed.drawDistance, w),
        packed.worlds.subarray(16 * w, 16 * w + 16),
        AT_THE_EYE,
        nodes.subarray(base + NODE_MIN, base + NODE_MIN + 3),
        nodes.subarray(base + NODE_MAX, base + NODE_MAX + 3),
      )
    )
      return -1
  }
  const children = dagNodeVerdict(frames, nodes, nodeInts, n, w)
  if (children < 0) return -1
  const open = leafOpen(packed, nodeInts, n, w, childReady)
  return dagNodeFloor(frames, nodes, nodeInts, n, w, open) > frames.pixelError ? -1 : children
}

/**
 * Each (placement, node) verdict a descent spoke: `1`, never reached, by default — a primitive's
 * nodes are its placements' alike, so a verdict is a placement's.
 */
function createDescentFlags() {
  const byPlacement = new Map<number, Map<number, number>>(),
    read = new Set<number>()
  return {
    at: (w: number, n: number) => byPlacement.get(w)?.get(n) ?? 1,
    /** Whether the descent read a node of placement `w`'s own hierarchy: its root, kept or
     *  rejected (a placement tree's node is no placement's). */
    reached: (w: number) => read.has(w),
    /** Says the descent read a node of placement `w`'s hierarchy. */
    read: (w: number) => void read.add(w),
    set(w: number, n: number, flag: number) {
      let flags = byPlacement.get(w)
      if (!flags) byPlacement.set(w, (flags = new Map()))
      flags.set(n, flag)
    },
  }
}
export type DescentFlags = ReturnType<typeof createDescentFlags>

type Descended = {
  nodeCount: number
  worldCount: number
  nodes: Float32Array
  rootNodes: Uint32Array
  mark?: Uint32Array
  /** The placements' worlds and the distances they name they are drawn at (`DagRoot.drawDistance`). */
  worlds?: Float32Array
  drawDistance?: Float32Array
  placementTree?: PlacementTree
  pageIndex: PlacementIndex
}

/** Node `n` of the descent as a node of the placement tree — past the placements' own nodes, from
 *  `cellBase` on (`../shader/placementTreeWgsl.ts`) —, or -1. */
const treeNode = (packed: Descended, n: number) => {
  const tree = packed.placementTree
  return tree && n >= tree.cellBase ? n - tree.cellBase : -1
}
/** The words of the tree's nodes. */
const treeInts = (tree: PlacementTree) =>
  new Uint32Array(tree.nodes.buffer, tree.nodes.byteOffset, tree.nodes.length)

/**
 * The first child a kept node opens: a cell of the placement tree its child nodes, past the
 * placements' own; a group its members, entries past the nodes (`../shader/placementTreeWgsl.ts`);
 * every other node its child nodes.
 */
function firstChild(packed: Descended, nodeInts: Uint32Array, n: number) {
  const t = treeNode(packed, n)
  if (t < 0) return nodeInts[n * DAG_NODE_FLOATS + NODE_FIRST_CHILD]
  const tree = packed.placementTree!,
    ints = treeInts(tree),
    first = ints[t * DAG_NODE_FLOATS + NODE_FIRST_CHILD]
  return ints[t * DAG_NODE_FLOATS + NODE_KIND] === TREE_GROUP
    ? packed.nodeCount + first
    : tree.cellBase + first
}

/** Whether a placement draws nothing, its cell drawn by its HLOD or nothing (`./worldGate.fixture.ts`). */
type Covers = (w: number) => boolean

/** The placement a member entry (`nodeCount + k`, member `k` of the tree's order) names, and the
 *  root it opens, or none: parked, or drawn by the world DAG — or drawn whatever the view, which
 *  queue 0 opens (`drawnAlways`). */
function memberRoot(packed: Descended, k: number, covers: Covers) {
  const w = packed.placementTree!.order[k]
  const always = w !== 0xffffffff && drawnAlways(packed.mark?.[w] ?? 0)
  return { w, root: w === 0xffffffff || always ? -1 : placementRoot(packed, w, covers) }
}

/** The root placement `w` opens, or none: parked, or drawn by the world DAG. */
function placementRoot(packed: Descended, w: number, covers: Covers) {
  const root = packed.rootNodes[w]
  return root === 0xffffffff || covers(w) ? -1 : root
}

/**
 * Oracle descent: the Node mirror of `../shader/levelWgsl.ts`, each entry a node and the placement
 * that reads it.
 *
 * A rejected node yields nothing, and a never-reached leaf stays rejected. The flags carry each
 * (placement, node) verdict — non-zero means « the camera does not descend here » —, and only kept
 * leaves fall back to zero: they alone are what clusters consult next. With a placement tree, the
 * descent starts at its top nodes and the members drawn whatever the view — the world DAG's
 * placements among them (`always`); a placement the world DAG draws in its place (`covers`) opens
 * nothing.
 *
 * Top-down pruning drops a leaf whose least own error is above the threshold, unless the leaf is
 * open — it holds the nearest resident ancestor of something missing (`../shader/floorWgsl.ts`):
 * by `childReady`, a flag a packed page, none open when none is given (`leafOpen`).
 *
 * `levels`: the levels the cut dispatches (`levelsDispatched`, `../encode.ts`): an entry deposited
 * at a later level is never read, as on the device, and its node keeps no verdict.
 *
 * `asking`: the rows waiting on their hand-over the camera's cut walks (`../shader/askingWgsl.ts`),
 * a placement then its root node each, their roots named in `packed` (`evaluateDagSelectionKernel`).
 *
 * Split from `oracle.fixture.ts`: it is a whole step, it has its own WGSL mirror.
 */
export function dagOracleDescent(
  packed: Descended,
  frames: DagViewFrames,
  covers: Covers = () => false,
  levels = Infinity,
  asking: readonly number[] = [],
  childReady?: ArrayLike<number>,
) {
  const nodeInts = new Uint32Array(packed.nodes.buffer),
    tree = packed.placementTree
  const nodeFlags = createDescentFlags()
  /** Triples: the node, the placement reading it, then its level. */
  const frontier: number[] = []
  const always = tree ? Array.from(tree.always.set.list.subarray(0, tree.always.set.count)) : []
  const opened = tree ? always : packed.rootNodes.keys()
  for (const w of opened)
    if (placementRoot(packed, w, covers) >= 0) frontier.push(packed.rootNodes[w], w, 0)
  // The rows waiting on their hand-over, behind them (`openAsked`): among the placements' roots
  // without a tree — `packed` names theirs —, behind its entries with one.
  if (tree) for (let k = 0; k < asking.length; k += 2) frontier.push(asking[k + 1], asking[k], 0)
  const top = tree?.levels[0]
  for (let c = 0; c < (top?.count ?? 0); c++) frontier.push(tree!.cellBase + top!.base + c, 0, 0)
  // The entries each level's queue holds, as the kernel counts them: queue 0 a slot a root (a
  // placement's without a tree, the top nodes and the world DAG's with one), then the rows asking.
  const work = {
    levels: [(tree ? (top?.count ?? 0) + always.length : packed.worldCount) + asking.length / 2],
  }
  while (frontier.length) {
    const level = frontier.pop() as number
    let w = frontier.pop() as number
    let n = frontier.pop() as number
    if (level >= levels) continue
    if (n >= packed.nodeCount) {
      const member = memberRoot(packed, n - packed.nodeCount, covers)
      if (member.root < 0) continue
      ;({ w, root: n } = member)
    }
    if (treeNode(packed, n) < 0) nodeFlags.read(w)
    const children = keeps(frames, packed, nodeInts, n, w, childReady)
    if (children < 0) {
      nodeFlags.set(w, n, 2)
      continue
    }
    if (children) {
      const first = firstChild(packed, nodeInts, n)
      // A group's members are tested a level later than a cell's children, as the kernel does: the
      // group is opened at the next level, which hands them on untested (`openCell`, `memberShift`).
      const next = level + (first >= packed.nodeCount ? 2 : 1)
      for (let c = 0; c < children; c++) frontier.push(first + c, w, next)
      work.levels[next] = (work.levels[next] ?? 0) + children
      continue
    }
    // A group of the tree with no member yet opens nothing: it is no leaf.
    if (treeNode(packed, n) >= 0) continue
    nodeFlags.set(w, n, 0)
  }
  return Object.assign(nodeFlags, { work })
}
