// The ray query enters every placement drawn whatever the view (`traceRays`, the shipped WGSL run in
// JavaScript), beside its walk of the placement tree: a sprite kept on screen grows with its distance
// and a placement deformed past every finite reach goes past its leaf, so no box of the tree bounds
// what they draw, and the walk alone passes them by. The host hands the trace the count the cut
// read (`writeParams`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { NODE_CHILD_COUNT, NODE_FIRST_CHILD } from '../../geometry/dag/nodeLayout.ts'
import { RAY_QUERY_WGSL } from './rayQueryWgsl.ts'
import { RAY_REACH_MAX } from './rayRecord.ts'

/** The placements a ray along +x enters: the tree's root holding one cell 100 m off its way, and
 *  the members drawn whatever the view `always`, as the tree's list holds them. */
function entered(always: number[]) {
  const cells = [
    { low: [-200, -200, -200], high: [200, 200, 200], count: 1, first: 1 },
    { low: [10, 100, 0], high: [11, 101, 1], count: 0, first: 0 },
  ]
  const seen: number[] = []
  const run = shaderRun<{ traceRays: (g: number[], n: number[]) => void }>(
    RAY_QUERY_WGSL,
    ['traceRays'],
    {
      params: { rays: 1, placements: 9, treeRoot: 0, liftUnits: 0, always: always.length },
      flatIndex: () => 0,
      rqRay: () => ({
        ...{ eyeXY: [0, 0, 0, 0], eyeZ: [0, 0], filterFirst: 0, filterWord: 0 },
        ...{ direction: [1, 0, 0], reach: RAY_REACH_MAX, lineReach: 0, lineSlope: 0 },
      }),
      doubleAsSingle: () => 0,
      treeLow: (i: number) => cells[i]!.low,
      treeHigh: (i: number) => cells[i]!.high,
      treeWord: (node: number, word: number) =>
        word === NODE_CHILD_COUNT
          ? cells[node]!.count
          : word === NODE_FIRST_CHILD
            ? cells[node]!.first
            : 0,
      treeMember: () => 0,
      treeAlwaysAt: (j: number) => always[j],
      rqEnter: (w: number, _ray: object, best: object) => (seen.push(w), best),
      rqAnswer: () => {},
    },
  )
  run.traceRays([0, 0, 0], [1, 1, 1])
  return seen
}

test('a ray enters every placement drawn whatever the view, which no box of the tree bounds', () => {
  assert.deepEqual(entered([]), [], 'the cell beside its way, none entered')
  assert.deepEqual(entered([5, 7]), [5, 7], 'each member drawn whatever the view, once')
})
