// The ray query's walk of the placement tree (`traceRays`, the shipped WGSL run in JavaScript): a pointer's ray carries the cone its
// pixels open (`lineSlope`), and each cell of the tree is grown by that cone as wide as it is at the cell's farthest corner — as a
// placement's own nodes are (`rqBox`) —, never by the ray's whole reach: a pick that meets nothing leaves the cells beside its way
// unentered, where a growth by the reach (2²³ m) would enter every cell of the world.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { NODE_CHILD_COUNT, NODE_FIRST_CHILD } from '../../geometry/dag/nodeLayout.ts'
import { RAY_QUERY_WGSL } from './rayQueryWgsl.ts'
import { RAY_REACH_MAX } from './rayRecord.ts'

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
      params: { rays: 1, placements: cells.length, treeRoot: 0 },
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
        return word === NODE_CHILD_COUNT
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
