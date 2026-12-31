// The scene trace's walk of the placement tree (`stTrace`, the shipped WGSL run in JavaScript): a node that holds nothing — the
// refit's empty box, its bounds crossed (`treeRefitWgsl.ts`), a group whose members are all parked or a cell of such groups — is
// passed by as a node the ray misses. The slab test takes each axis's two planes in either order, so a crossed box read as a box
// is the whole world met from the ray's start: every ray entered every empty node, before any other, and scanned its cell again
// for each four of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { FINITE_SENTINEL, NO_INDEX } from '../../../../../math/src/constants.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { NODE_FIRST_CHILD, NODE_KIND, TREE_RAY_COUNT } from '../../../geometry/dag/nodeLayout.ts'
import {
  placementTreeShape,
  seatMembers,
  TREE_CELL,
  TREE_GROUP,
  treeNodeCount,
} from '../../../geometry/dag/placement/placementTree.ts'
import {
  joinPlacementTree,
  packPlacementTree,
} from '../../../geometry/dag/placement/placementTreePack.ts'
import { partitionRow } from '../../../geometry/dag/placement/placementOrder.ts'
import { DAG_NODE_FLOATS, type DagRoot } from '../../../geometry/dag/types.ts'
import { SCENE_TRACE_PROBE } from './sceneTraceProbe.fixture.ts'
import type { Hit } from './sceneTraceHit.fixture.ts'

/** A node of the tree: its box, its kind, its children (nodes for a cell, member slots for a group). */
type TreeNode = { low: number[]; high: number[]; kind: number; count: number; first: number }

const S = FINITE_SENTINEL
/** The refit's box of a node that holds nothing: its bounds crossed at the finite sentinel. */
const EMPTY = { low: [S, S, S], high: [-S, -S, -S] }

/** The members the walk enters along +x from the eye over the tree `nodes` (node 0 its top), member slot `k` naming placement `k`,
 *  every member's own box met at the ray's start; and the nodes whose words it read. */
function walk(nodes: TreeNode[]) {
  const entered: number[] = []
  const read = new Set<number>()
  const run = shaderRun<{ stTrace(ray: object): Hit }>(SCENE_TRACE_PROBE, ['stTrace'], {
    stParams: {
      eyeXY: [0, 0, 0, 0],
      eyeZ: [0, 0],
      treeRoot: 0,
      placements: 64,
      worlds: 0,
      blocks: 0,
    },
    doubleAsSingle: () => 0,
    treeWord: (n: number, word: number) => {
      read.add(n)
      const node = nodes[n]!
      return word === TREE_RAY_COUNT
        ? node.count
        : word === NODE_FIRST_CHILD
          ? node.first
          : word === NODE_KIND
            ? node.kind
            : 0
    },
    treeLow: (n: number) => nodes[n]!.low,
    treeHigh: (n: number) => nodes[n]!.high,
    treeMember: (k: number) => k,
    stPlacementEntry: () => 0,
    stEnter: (w: number, best: Hit) => (entered.push(w), best),
  })
  const hit = run.stTrace({ origin: [0, 0, 0], direction: [1, 0, 0], tMin: 0, tMax: 1e4, flags: 0 })
  assert.equal(hit.hit, false)
  return { entered, read }
}

const group = (box: { low: number[]; high: number[] }, first: number, count = 1): TreeNode => ({
  ...box,
  kind: TREE_GROUP,
  count,
  first,
})

test('a group that holds nothing is passed by: the ray enters the members of the group on its way alone', () => {
  const nodes: TreeNode[] = [
    { low: [-100, -100, -100], high: [100, 100, 100], kind: TREE_CELL, count: 3, first: 1 },
    group({ low: [10, -1, -1], high: [11, 1, 1] }, 0),
    // All its members parked: the refit gave it the empty box.
    group(EMPTY, 1, 4),
    group({ low: [10, 50, 50], high: [11, 51, 51] }, 5),
  ]
  const { entered, read } = walk(nodes)
  assert.deepEqual(entered, [0])
  assert.ok(!read.has(2), 'the empty group is never entered')
  assert.ok(!read.has(3), 'nor the group beside the ray')
})

test('a cell of empty groups is passed by whole, and the empty groups of a cell take no place among the children the scan keeps', () => {
  // A cell whose sixty-four groups hold nothing, then a cell whose first groups hold nothing before the one on the ray's way:
  // with each four of them kept first, at the least entry, the scan went over its children again for every four.
  const nodes: TreeNode[] = [
    { low: [-100, -100, -100], high: [100, 100, 100], kind: TREE_CELL, count: 2, first: 1 },
    { ...EMPTY, kind: TREE_CELL, count: 64, first: 3 },
    { low: [-100, -100, -100], high: [100, 100, 100], kind: TREE_CELL, count: 13, first: 67 },
  ]
  for (let k = 0; k < 64; k++) nodes.push(group(EMPTY, NO_INDEX, 0))
  for (let k = 0; k < 12; k++) nodes.push(group(EMPTY, 8 * k, 8))
  nodes.push(group({ low: [20, -1, -1], high: [21, 1, 1] }, 60))
  const { entered, read } = walk(nodes)
  assert.deepEqual(entered, [60])
  assert.deepEqual(
    [...read].sort((a, b) => a - b),
    [0, 2, 79],
    'the top, the cell on the ray’s way and its one group that holds something',
  )
})

test('the groups of HLOD actors cost a ray nothing, at the packing and once objects joined behind them', () => {
  const root = (at: number, hlod?: { cell: number; layer: number }) => ({
    world: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, at, 0, 0, 1] },
    ...(hlod && { hlod }),
  })
  // Seventy objects, five thousand actors, then ten objects a growth brings.
  const worldSources = [
    ...Array.from({ length: 70 }, (_, k) => root(k)),
    ...Array.from({ length: 5000 }, (_, cell) => root(cell, { cell, layer: 1 })),
  ] as unknown as DagRoot[]
  const packed = { worldSources, mark: new Uint32Array(8000) },
    tree = placementTreeShape(8000, 0)!
  seatMembers(tree, worldSources)
  packPlacementTree(packed, tree)
  const words = new Uint32Array(tree.nodes.buffer)
  const met = () => {
    const nodes = Array.from({ length: treeNodeCount(tree) }, (_, n): TreeNode => {
      const word = (at: number) => words[n * DAG_NODE_FLOATS + at]
      return {
        low: [-1, -1, -1],
        high: [1, 1, 1],
        kind: word(NODE_KIND),
        count: word(TREE_RAY_COUNT),
        first: word(NODE_FIRST_CHILD),
      }
    })
    const { entered, read } = walk(nodes)
    return { met: entered.map((slot) => tree.order[slot]).sort((a, b) => a - b), read: read.size }
  }
  const objects = Array.from({ length: 70 }, (_, w) => w)
  // The top, the one cell that holds objects and their two groups.
  assert.deepEqual(met(), { met: objects, read: 4 })
  const joined = Array.from({ length: 10 }, (_, k) => 5070 + k)
  for (const w of joined) worldSources.push(root(w) as unknown as DagRoot)
  const { nodes } = joinPlacementTree(packed, tree, joined)
  const after = met()
  assert.deepEqual(
    after.met.filter((w) => w < 70 || w >= 5070),
    [...objects, ...joined],
  )
  assert.ok(after.met.length === 80, 'no actor')
  // The top and the cell of the new group walk further, and the group: written again, increasing.
  assert.deepEqual([...nodes], [0, 2, tree.levels[2].base + 80])
})

test('an HLOD actor is no row a cell may seat: what trades keeps the seats a ray walks', () => {
  const placement = { rows: { cells: [] }, index: 0 }
  const roots = [{ placement }, { placement, hlod: { cell: 0, layer: 1 } }] as unknown as DagRoot[]
  assert.deepEqual([partitionRow(roots, 0), partitionRow(roots, 1)], [true, false])
})
