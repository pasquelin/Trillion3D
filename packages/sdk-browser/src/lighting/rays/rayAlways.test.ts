// The ray query enters every placement drawn whatever the view (`traceRays`, the shipped WGSL run in
// JavaScript) once, beside its walk of the placement tree, which passes them by: a sprite kept on
// screen grows with its distance and a placement deformed past every finite reach goes past its
// leaf, so no box of the tree bounds what they draw. A sprite kept on screen is passed by when the ray
// is cast through no view, which no sprite faces. The host hands the trace the count the cut read
// (`writeParams`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  NODE_CHILD_COUNT,
  NODE_FIRST_CHILD,
  NODE_KIND,
  TREE_RAY_COUNT,
} from '../../geometry/dag/nodeLayout.ts'
import { TREE_GROUP } from '../../geometry/dag/placement/placementTree.ts'
import { MARK_WORD } from '../../geometry/dag/frameTable.ts'
import { MARK_BITS } from '../../visibility/shader/castingMark.ts'
import { SPRITE_UNCULLED } from '../../visibility/shader/spriteWgsl.ts'
import { REACH_UNBOUNDED } from '../../geometry/dag/placement/placementTree.ts'
import { UNBOUNDED_EXTENT } from '../../geometry/dag/placement/rootReach.ts'
import { RAY_QUERY_WGSL } from './rayQueryWgsl.ts'
import { RAY_REACH_MAX } from './rayRecord.ts'

/** Members 5 and 6 of a group the ray along +x crosses: 5 drawn whatever the view, of mark `mark`. */
const MEMBERS = [5, 6]
const cells = [
  {
    low: [-200, -200, -200],
    high: [200, 200, 200],
    words: { [TREE_RAY_COUNT]: 1, [NODE_FIRST_CHILD]: 1 },
  },
  {
    ...{ low: [5, -1, -1], high: [6, 1, 1] },
    words: { [NODE_KIND]: TREE_GROUP, [TREE_RAY_COUNT]: 2, [NODE_FIRST_CHILD]: 0 },
  },
]

/** The placements the ray enters, in order: the tree's list naming member 5 when `listed`, its mark
 *  `mark`, the ray cast through a view when `faces`. */
function entered(listed: boolean, mark: number, faces = true) {
  const seen: number[] = []
  const facing = new Array<number>(16).fill(0)
  if (faces) facing[0] = facing[5] = facing[10] = facing[15] = 1
  const run = shaderRun<{ traceRays: (g: number[], n: number[]) => void }>(
    RAY_QUERY_WGSL,
    ['traceRays'],
    {
      params: { rays: 1, placements: 9, treeRoot: 0, liftUnits: 0, always: listed ? 1 : 0 },
      flatIndex: () => 0,
      rqRay: () => ({
        ...{ eyeXY: [0, 0, 0, 0], eyeZ: [0, 0], filterFirst: 0, filterWord: 0 },
        ...{ direction: [1, 0, 0], reach: RAY_REACH_MAX, lineReach: 0, lineSlope: 0 },
        facing: new Mat(facing),
      }),
      doubleAsSingle: () => 0,
      treeLow: (i: number) => cells[i]!.low,
      treeHigh: (i: number) => cells[i]!.high,
      treeWord: (node: number, word: number) =>
        (cells[node]!.words as Record<number, number>)[word] ?? 0,
      treeMember: (i: number) => MEMBERS[i],
      treeAlwaysAt: () => 5,
      framesWord: (w: number, word: number) => (word === MARK_WORD && w === 5 ? mark : 0),
      rqEnter: (w: number, _ray: object, best: object) => (seen.push(w), best),
      rqAnswer: () => {},
    },
  )
  run.traceRays([0, 0, 0], [1, 1, 1])
  return seen
}

test('a ray enters every placement drawn whatever the view once, from the tree’s list alone', () => {
  assert.deepEqual(entered(false, 0), [5, 6], 'two plain members, the walk enters both')
  const kept = MARK_BITS.sprite | SPRITE_UNCULLED
  assert.deepEqual(
    entered(true, kept),
    [6, 5],
    'the walk passes the listed one by, the list enters it',
  )
  const deformed = (REACH_UNBOUNDED << 16) >>> 0
  assert.deepEqual(
    entered(true, deformed, false),
    [6, 5],
    'deformed past every reach: whatever the view',
  )
  assert.deepEqual(
    entered(true, kept, false),
    [6],
    'a sprite kept on screen, with no view: passed by',
  )
})

test('a sprite kept on screen is walked down its hierarchy with no box bounding it', () => {
  const reaches: number[] = []
  const { rqEnter } = shaderRun<{ rqEnter(w: number, ray: object, best: object): object }>(
    RAY_QUERY_WGSL,
    ['rqEnter'],
    {
      framesWord: () => 0,
      rqAdmits: () => true,
      placementEnter: (_w: number, _xy: unknown, _z: unknown, _o: unknown, _d: unknown) => ({
        ...{ origin: [0, 0, 0], direction: [1, 0, 0], root: 1, mirrored: false, found: true },
        mark: MARK_BITS.sprite | SPRITE_UNCULLED,
        world: new Mat(new Array<number>(16).fill(0)),
      }),
      // A root with children: walked by its boxes (`rqDag`), the reach it is grown by read.
      nodesWord: (_n: number, word: number) => (word === NODE_CHILD_COUNT ? 2 : 0),
      rqDag: (...args: unknown[]) => (reaches.push(args[6] as number), { found: false }),
    },
  )
  const ray = {
    eyeXY: [0, 0, 0, 0],
    eyeZ: [0, 0],
    direction: [1, 0, 0],
    lineReach: 0,
    lineSlope: 0,
  }
  rqEnter(3, ray, { distance: 50, lift: 1, found: false })
  assert.ok(reaches[0]! >= Math.fround(UNBOUNDED_EXTENT), 'its boxes grown past every finite reach')
})
