// The movers' list (#1598, `moverListWgsl.ts`): listed from the cut's own tables and the poses the last drawn frame drew — what every path
// that draws holds, the rays marched or cast through the triangles —, and from the word the scene trace's table holds of a pose that
// moved (#1867), where there is one. A placement whose pose moved at all
// joins the cluster of its cell, its box now and its box at the last drawn image grown into the cluster's; a still one, one with no root,
// one no traced ray meets and one of unbounded reach join none. The readers decode what the listing wrote.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { f32Bits } from '../../../../math/src/float/bits.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { assertProgramAssembles } from '../../gpu/core/wgslNames.fixture.ts'
import { POSE_MOVED } from '../rays/sceneTrace/sceneTracePoseLayout.ts'
import { MARK_WORD, ROOT_WORD } from '../../geometry/dag/frameTable.ts'
import { REACH_UNBOUNDED } from '../../geometry/dag/placement/placementTree.ts'
import { NO_RAY_TRACING_ROOT } from '../../visibility/shader/castingMark.ts'
import {
  CLEAR_MOVERS,
  LIST_MOVERS,
  MOVER_LIST_BINDING,
  MOVER_LIST_WGSL,
  MOVER_LIST_WORDS,
  moverListRead,
} from './moverListWgsl.ts'

const NO_INDEX = 0xffffffff
/** A placement of the cut: its root (none, `NO_INDEX`), its mark, its translation now and at the last drawn image. */
interface Placed {
  root: number
  mark?: number
  now: number[]
  before: number[]
  /** The word of its pose in the scene trace's table, and how far it reached at most in this image and the last. */
  pose?: number
  reached?: number
}
/** The one root every placement draws: a box a metre a side, from the ground up. */
const ROOT = { low: [-0.5, 0, -0.5], high: [0.5, 1, 0.5] }
const pose = (t: number[]) => new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0]!, t[1]!, t[2]!, 1])

/** A still placement; two that moved in one cell of the world, a tenth of a metre an image; one far off; one with no root, one no traced ray
 *  meets and one of unbounded reach, all three moved. */
const WORLD: Placed[] = [
  { root: 0, now: [5, 0, 5], before: [5, 0, 5] },
  { root: 0, now: [2, 0, 1], before: [1.875, 0, 1] },
  { root: 0, now: [3, 0, 1], before: [2.875, 0, 1] },
  { root: 0, now: [100, 0, 0], before: [100, 0, 0.125] },
  { root: NO_INDEX, now: [0, 0, 0], before: [1, 0, 0] },
  { root: 0, mark: NO_RAY_TRACING_ROOT, now: [0, 0, 0], before: [1, 0, 0] },
  { root: 0, mark: (REACH_UNBOUNDED << 16) >>> 0, now: [0, 0, 0], before: [1, 0, 0] },
]

/** The list the shipped kernels write over `world`, cleared over what a list held before, then listed a thread a placement. */
function listed(world: Placed[], poses = false) {
  const moverWords = new Array<number>(MOVER_LIST_WORDS).fill(0xdead)
  const kernels = shaderRun<Record<string, (id: number[], n: number[]) => void>>(
    MOVER_LIST_WGSL,
    [CLEAR_MOVERS, LIST_MOVERS],
    {
      moverWords,
      moverParams: {
        eyeXY: [0, 0, 0, 0],
        eyeZ: [0, 0, 0, 0],
        placements: [world.length, poses ? 1 : NO_INDEX, world.length, 0],
      },
      // A word of the table before them.
      moverPoses: [
        0xdead,
        ...world.map((placed) => placed.pose ?? 0),
        ...world.map((placed) => f32Bits(placed.reached ?? 0)),
      ],
      framesWord: (w: number, k: number) =>
        k === ROOT_WORD ? world[w]!.root : k === MARK_WORD ? (world[w]!.mark ?? 0) : 0,
      worldsWorldAtEye: (w: number) => pose(world[w]!.now),
      previousWorldAtEye: (w: number) => pose(world[w]!.before),
      nodesLow: () => ROOT.low,
      nodesHigh: () => ROOT.high,
    },
  )
  for (let word = 0; word < MOVER_LIST_WORDS; word++)
    kernels[CLEAR_MOVERS]!([word, 0, 0], [1, 1, 1])
  for (let w = 0; w < world.length; w++) kernels[LIST_MOVERS]!([w, 0, 0], [world.length, 1, 1])
  return moverWords
}

/** The boxes the readers decode of the list `words` (`moverListRead`): of each cluster held, its box now and before. */
function decoded(words: number[]) {
  const clusters = Array.from({ length: 128 }, (_, k) => words.slice(4 + 4 * k, 8 + 4 * k))
  const run = shaderRun<Record<string, (c: number) => number[]>>(
    wgslModule(moverListRead(0)),
    ['moverLow', 'moverHigh', 'moverLowBefore', 'moverHighBefore'],
    { moverList: { held: words.slice(0, 4), clusters } },
  )
  const held: number[] = []
  for (let c = 0; c < 32; c++) if (words[0]! & (1 << c)) held.push(c)
  return held.map((c) => ({
    now: [run.moverLow!(c), run.moverHigh!(c)],
    before: [run.moverLowBefore!(c), run.moverHighBefore!(c)],
  }))
}

/** Whether two boxes are the same within the culling's growth past rounding (a 2^-16 share of the farthest coordinate). */
const near = (box: number[][], low: number[], high: number[]) =>
  [...box[0]!, ...box[1]!].every((x, k) => Math.abs(x - [...low, ...high][k]!) < 0.01)

test('the listing assembles and binds the cut’s tables, the last drawn poses, the poses of what deforms, the list and its parameters alone', () => {
  assertProgramAssembles(MOVER_LIST_WGSL, LIST_MOVERS)
  assertProgramAssembles(MOVER_LIST_WGSL, CLEAR_MOVERS)
  assert.doesNotMatch(
    MOVER_LIST_WGSL,
    /stParams|stTable|stCulled/,
    'no other word of the scene trace',
  )
  for (const binding of Object.values(MOVER_LIST_BINDING))
    assert.match(MOVER_LIST_WGSL, new RegExp(`@binding\\(${binding}\\)`))
})

test('a placement whose pose moved at all joins the cluster of its cell, its box now and its box before grown in; none other joins', () => {
  const clusters = decoded(listed(WORLD))
  assert.equal(clusters.length, 2, 'the cell of the two near movers, and the far one’s')
  const cell = clusters.find(({ now }) => now[0]![0]! < 50)!
  assert.ok(near(cell.now, [1.5, 0, 0.5], [3.5, 1, 1.5]), `now ${cell.now}`)
  assert.ok(near(cell.before, [1.375, 0, 0.5], [3.375, 1, 1.5]), `before ${cell.before}`)
  const far = clusters.find(({ now }) => now[0]![0]! > 50)!
  assert.ok(near(far.before, [99.5, 0, -0.375], [100.5, 1, 0.625]), `far before ${far.before}`)
  assert.equal(
    listed([WORLD[0]!, WORLD[4]!, WORLD[5]!, WORLD[6]!])[0],
    0,
    'a still world, a root none, a placement no traced ray meets, one unbounded: none listed',
  )
})

test('a pose moved by the least a float holds is a mover: the listing asks no share of a depth', () => {
  const step = 2 ** -20
  assert.notEqual(f32Bits(2 - step), f32Bits(2), 'the two poses differ as floats')
  const moved = listed([{ root: 0, now: [2, 0, 1], before: [2 - step, 0, 1] }])
  assert.equal(decoded(moved).length, 1)
})

// Review of #1874, #3 (#1867): a character animated in place keeps its world, so the listing told it still: the light and the shadow its last
// pose left in the reflections were kept. Red before: nothing listed.
test('a placement whose pose moved in place joins, its box the same now and before; one whose pose stands, or without a trace, does not', () => {
  const still = { root: 0, now: [5, 0, 5], before: [5, 0, 5] }
  const [moved, ...others] = decoded(listed([{ ...still, pose: POSE_MOVED + 9 }], true))
  assert.equal(others.length, 0)
  assert.ok(near(moved!.now, [4.5, 0, 4.5], [5.5, 1, 5.5]), `now ${moved!.now}`)
  assert.deepEqual(moved!.before, moved!.now)
  assert.equal(listed([{ ...still, pose: 9 }], true)[0], 0, 'a pose that stands')
  assert.equal(listed([{ ...still, pose: POSE_MOVED + 9 }])[0], 0, 'no trace: no word read')
  const hidden = { ...still, mark: NO_RAY_TRACING_ROOT, pose: POSE_MOVED + 9 }
  assert.equal(listed([hidden], true)[0], 0, 'no traced ray meets it')
})

// Second review of #1874, C (#1867): the box before was grown by this image's reach, so an arm drawn back at once left the box its light was
// last in. Red before: the box before that of the arm drawn back.
test('a pose that drew back joins with its box before as far as it reached', () => {
  const still = { root: 0, now: [5, 0, 5], before: [5, 0, 5] }
  const [arm] = decoded(listed([{ ...still, pose: POSE_MOVED + 9, reached: 2 }], true))
  assert.ok(near(arm!.now, [4.5, 0, 4.5], [5.5, 1, 5.5]), `now ${arm!.now}`)
  assert.ok(near(arm!.before, [2.5, -2, 2.5], [7.5, 3, 7.5]), `before ${arm!.before}`)
})
