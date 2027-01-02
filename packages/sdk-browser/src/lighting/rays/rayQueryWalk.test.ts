// The ray query's walk of the placement tree (`traceRays`, the shipped WGSL run in JavaScript): a pointer's ray carries the cone its
// pixels open (`lineSlope`), and each cell of the tree is grown by that cone as wide as it is at the cell's farthest corner — as a
// placement's own nodes are (`rqBox`) —, never by the ray's whole reach: a pick that meets nothing leaves the cells beside its way
// unentered, where a growth by the reach (2²³ m) would enter every cell of the world; a cell that holds nothing, its box
// crossed, it never enters. Of surfaces of one plane met in
// any order, the walk passes by no cell nor node that holds the one the image draws over the others: it compares hits
// and passes boxes by one measure (`rqLift`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { FINITE_SENTINEL, NO_INDEX } from '../../../../math/src/constants.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import {
  NODE_CHILD_COUNT,
  TREE_RAY_COUNT,
  NODE_FIRST_CHILD,
  NODE_FIRST_PAGE,
  NODE_KIND,
  NODE_PAGE_COUNT,
} from '../../geometry/dag/nodeLayout.ts'
import { TREE_GROUP } from '../../geometry/dag/placement/placementTree.ts'
import { PAGE_BASE_WORD } from '../../geometry/dag/frameTable.ts'
import { PLACEMENT_LAYER_SHIFT } from '../../geometry/dag/info/placementInfoLayout.ts'
import { depthLayerUnits, MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { RAY_QUERY_WGSL } from './rayQueryWgsl.ts'
import { RAY_REACH_MAX } from './rayRecord.ts'
import { RECORD_DEPTH_SHIFT, RECORD_DRAWABLE } from './rayRecords.ts'

/** The nodes of a tree its walk reads (each a box, a child count and a first child) and the cells it entered. */
function walk(
  cells: { low: number[]; high: number[]; count?: number; first?: number }[],
  slope: number,
) {
  const read = new Set<number>()
  const run = shaderRun<{ traceRays: (g: number[], n: number[]) => void }>(
    RAY_QUERY_WGSL,
    ['traceRays'],
    {
      params: { rays: 1, placements: cells.length, treeRoot: 0, liftUnits: 0 },
      flatIndex: () => 0,
      rqRay: () => ({
        eyeXY: [0, 0, 0, 0],
        eyeZ: [0, 0],
        filterFirst: 0,
        filterWord: 0,
        direction: [1, 0, 0],
        reach: RAY_REACH_MAX,
        lineReach: 0,
        lineSlope: slope,
      }),
      doubleAsSingle: () => 0,
      treeLow: (i: number) => cells[i]!.low,
      treeHigh: (i: number) => cells[i]!.high,
      treeWord: (node: number, word: number) => {
        read.add(node)
        const cell = cells[node]!
        return word === TREE_RAY_COUNT
          ? (cell.count ?? 0)
          : word === NODE_FIRST_CHILD
            ? (cell.first ?? 0)
            : 0
      },
      treeMember: () => 0,
      rqEnter: (_w: number, _ray: object, best: object) => best,
      rqAnswer: () => {},
    },
  )
  run.traceRays([0, 0, 0], [1, 1, 1])
  return read
}

test('a pick that meets nothing enters no cell beside its way: each is grown by the cone at its own farthest corner', () => {
  // The root holds two cells: one 100 m off the ray, one on its way 50 m ahead.
  const cells = [
    { low: [-200, -200, -200], high: [200, 200, 200], count: 2, first: 1 },
    { low: [10, 100, 0], high: [11, 101, 1] },
    { low: [50, -1, -1], high: [51, 1, 1] },
  ]
  // A pointer's cone of a thousandth: 0.1 m at the far cell, nowhere near its 100 m.
  const read = walk(cells, 0.001)
  assert.ok(read.has(2), 'the cell on its way is entered')
  assert.ok(!read.has(1), 'the cell beside it is not')
  // A cone wide enough to reach it at its farthest corner enters it.
  assert.ok(walk(cells, 1.2).has(1))
})

test('a cell that holds nothing is never entered, whatever the cone: the refit’s empty box, its bounds crossed, is no box a ray meets', () => {
  // The slab test takes each axis's two planes in either order: read as a box, the crossed one is the whole world.
  const S = FINITE_SENTINEL
  const cells = [
    { low: [-200, -200, -200], high: [200, 200, 200], count: 2, first: 1 },
    { low: [S, S, S], high: [-S, -S, -S] },
    { low: [50, -1, -1], high: [51, 1, 1] },
  ]
  for (const slope of [0, 0.001, 1.2]) {
    const read = walk(cells, slope)
    assert.ok(read.has(2), `the cell on its way, cone ${slope}`)
    assert.ok(!read.has(1), `the empty cell, cone ${slope}`)
  }
})

/** A node of a hierarchy the walk reads: its box and its words. */
type Node = { low: number[]; high: number[]; words: Record<number, number> }
/** Every page meets the ray along +x 8 along, in the plane x = 8, which every cell and leaf below lies in. */
const ROOM = { low: [-100, -100, -100], high: [100, 100, 100] },
  FLAT = { low: [8, -1, -1], high: [8, 1, 1] }
const wordOf = (nodes: Node[]) => (n: number, word: number) => nodes[n]!.words[word] ?? 0
const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b), 0)

/** What the ray along +x names (`rqAnswer`), the shipped trace run whole: the placement tree's nodes `tree` (none, the
 *  placements entered in turn), each placement's own hierarchy, placement `w`'s root being `nodes[w]` and its first page
 *  `w`, the placements' coplanar layers `layers`, and the depth units of page `p`'s record, `units[p]` — the batch lifted
 *  by at most what the host writes (`rayQuery.ts`, `writeParams`). */
function pick(tree: Node[], nodes: Node[], layers: number[], units: number[]) {
  let named = { placement: -1, page: -1 }
  const liftUnits = Math.min(
    most(units) + depthLayerUnits(most(layers)),
    depthLayerUnits(MAX_DEPTH_LAYER),
  )
  const run = shaderRun<{ traceRays: (g: number[], n: number[]) => void }>(
    RAY_QUERY_WGSL,
    ['traceRays'],
    {
      params: {
        rays: 1,
        placements: layers.length,
        treeRoot: tree.length ? 0 : NO_INDEX,
        recordWord: 0,
        liftUnits,
      },
      query: units.flatMap((u) => [
        1,
        (RECORD_DRAWABLE | (u << RECORD_DEPTH_SHIFT)) >>> 0,
        0,
        3,
        0,
      ]),
      rqPlacements: layers.map((layer) => ({ switches: layer << PLACEMENT_LAYER_SHIFT })),
      flatIndex: () => 0,
      rqRay: () => ({
        ...{ eyeXY: [0, 0, 0, 0], eyeZ: [0, 0], filterFirst: 0, filterWord: 0 },
        ...{ direction: [1, 0, 0], reach: 50, lineReach: 0, lineSlope: 0 },
      }),
      doubleAsSingle: () => 0,
      treeLow: (i: number) => tree[i]!.low,
      treeHigh: (i: number) => tree[i]!.high,
      treeWord: wordOf(tree),
      treeMember: (i: number) => i,
      rqAdmits: () => true,
      framesWord: (w: number, word: number) => (word === PAGE_BASE_WORD ? w : 0),
      placementEnter: (w: number) => {
        const entry = { origin: [0, 0, 0], direction: [1, 0, 0], root: w, mark: 0 }
        return { ...entry, mirrored: false, found: true }
      },
      nodesWord: wordOf(nodes),
      nodesLow: (n: number) => nodes[n]!.low,
      nodesHigh: (n: number) => nodes[n]!.high,
      deformedOf: () => [0, 0],
      pageHeaderFor: () => ({}),
      pageTriangle: () => 0,
      pageTrianglePositions: () => [
        [8, 0, 0],
        [8, 1, 0],
        [8, 0, 1],
      ],
      rayTriangleHit: () => [8, 0, 0, 1],
      faceNormal: () => [-1, 0, 0],
      rqAnswer: (_k: number, best: typeof named) => (named = best),
    },
  )
  run.traceRays([0, 0, 0], [1, 1, 1])
  return named
}

test('of two placements of one plane, a pick names the one drawn over the other whichever cell the walk enters first', () => {
  // Each placement in a cell of its own, both met 8 along: of the tie, the walk enters the first cell first.
  const tree: Node[] = [
    { ...ROOM, words: { [TREE_RAY_COUNT]: 2, [NODE_FIRST_CHILD]: 1 } },
    { ...FLAT, words: { [NODE_KIND]: TREE_GROUP, [TREE_RAY_COUNT]: 1, [NODE_FIRST_CHILD]: 0 } },
    { ...FLAT, words: { [NODE_KIND]: TREE_GROUP, [TREE_RAY_COUNT]: 1, [NODE_FIRST_CHILD]: 1 } },
  ]
  const own: Node = { ...FLAT, words: { [NODE_FIRST_PAGE]: 0, [NODE_PAGE_COUNT]: 1 } }
  for (const layers of [
    [1, 2],
    [2, 1],
    [0, 1],
  ]) {
    const upper = layers.indexOf(most(layers))
    assert.equal(pick(tree, [own, own], layers, [0, 0]).placement, upper, `layers ${layers}`)
  }
})

test('of two clusters of one placement in one plane, a pick names the one its own layer draws over, whichever leaf comes first', () => {
  // The placement's root holds two leaves, a page each, both met 8 along: the walk tests the first leaf first.
  const nodes: Node[] = [
    { ...ROOM, words: { [NODE_CHILD_COUNT]: 2, [NODE_FIRST_CHILD]: 1 } },
    { ...FLAT, words: { [NODE_FIRST_PAGE]: 0, [NODE_PAGE_COUNT]: 1 } },
    { ...FLAT, words: { [NODE_FIRST_PAGE]: 1, [NODE_PAGE_COUNT]: 1 } },
  ]
  const step = depthLayerUnits(1)
  for (const units of [
    [step, 2 * step],
    [2 * step, step],
    [0, step],
  ]) {
    const upper = units.indexOf(most(units))
    assert.equal(pick([], nodes, [0], units).page, upper, `units ${units}`)
  }
})
