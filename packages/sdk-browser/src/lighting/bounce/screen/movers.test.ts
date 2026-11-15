// The movers' clusters (`moversWgsl.ts`) and the screen probes' rays traced through them past their reach (`traceTracedWgsl.ts`), the shipped
// WGSL run in JavaScript: a placement the culling told moved joins the cluster of its cell, none other; a ray that crosses a cluster past its
// end is traced on to where it leaves it, within the furthest a ray looks; a still world's rays end where they did.
import test from 'node:test'
import assert from 'node:assert/strict'
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { MISS } from '../../rays/sceneTrace/sceneTraceHit.fixture.ts'
import { SCENE_CULL_MOVED, SCENE_CULL_UNDRAWN } from '../../rays/sceneTrace/sceneTraceWgsl.ts'
import { assertProgramAssembles } from '../../../gpu/core/wgslNames.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { SCREEN_PROBE_FLAGS } from './screenProbeLayout.ts'
import {
  CLEAR_MOVERS,
  LIST_MOVERS,
  MOVER_LIGHT_WORDS,
  MOVERS_BINDING,
  MOVERS_WGSL,
  MOVERS_WORDS,
} from './moversWgsl.ts'
import { TRACE_TRACED_BINDINGS, traceTracedShader } from './traceTracedWgsl.ts'

const PROGRAM = traceTracedShader(8, [4, 4], false)

test('the listing assembles and binds what its one group holds; the scene stage reads the list as the uniform of its own', () => {
  assertProgramAssembles(MOVERS_WGSL, CLEAR_MOVERS)
  assertProgramAssembles(MOVERS_WGSL, LIST_MOVERS)
  const declared = [...MOVERS_WGSL.matchAll(/@group\(0\) @binding\((\d+)\)/g)].map((m) =>
    Number(m[1]),
  )
  assert.deepEqual(declared.sort(), Object.values(MOVERS_BINDING).sort())
  assert.match(
    PROGRAM,
    new RegExp(
      `@group\\(0\\) @binding\\(${TRACE_TRACED_BINDINGS.at.movers}\\) var<uniform> spMovers:SpMovers;`,
    ),
  )
  const { MOVER_CLUSTERS } = wgslConstants(MOVERS_WGSL)
  assert.equal(MOVERS_WORDS * 4, 16 + MOVER_CLUSTERS * 32, 'the head, then two vec4u a cluster')
})

/** A placement of the culling's table: its word, and its world box's corners (none known: zeros). */
interface Placed {
  word: number
  box?: [number[], number[]]
}

/** The list the shipped kernels write over the culling's words of `placements`: cleared over what a list held before — the movers' light
 *  with it, kept in `light` —, then listed. */
function listed(placements: Placed[], light: number[] = []) {
  const stTable = placements.flatMap(({ word, box }) => [
    word,
    ...(box ? [...box[0], ...box[1]] : [0, 0, 0, 0, 0, 0]).map(f32Bits),
  ])
  const movers = new Array<number>(MOVERS_WORDS).fill(0xdead)
  light.length = MOVER_LIGHT_WORDS
  light.fill(0xdead)
  const kernels = shaderRun<Record<string, (id: number[], n: number[]) => void>>(
    MOVERS_WGSL,
    [CLEAR_MOVERS, LIST_MOVERS],
    {
      movers,
      moverLight: light,
      stTable,
      stParams: { placements: placements.length, cullWord: 0 },
    },
  )
  const words = Math.max(MOVERS_WORDS, MOVER_LIGHT_WORDS)
  for (let word = 0; word < words; word++) kernels[CLEAR_MOVERS]([word, 0, 0], [1, 1, 1])
  const n = [placements.length, 1, 1]
  for (let w = 0; w < placements.length; w++) kernels[LIST_MOVERS]([w, 0, 0], n)
  return movers
}

/** Where a ray from `origin` along +x, traced to `end`, is to be traced to over the list `movers`, the furthest a ray looks `most`, where a pose
 *  moved (`moving`) or not. The eye at the world's origin. */
function reachOf(movers: number[], origin: number[], end: number, most = 50, moving = true) {
  const clusters = Array.from({ length: (movers.length - 4) / 4 }, (_, k) =>
    movers.slice(4 + 4 * k, 8 + 4 * k),
  )
  return shaderRun<{ spMoversReach(o: number[], d: number[], end: number): number }>(
    PROGRAM,
    ['spMoversReach'],
    {
      sp: {
        mode: [0, 0, moving ? SCREEN_PROBE_FLAGS.posesMoving : 0, 0],
        spatial: [0, 0, 0, most],
      },
      stParams: { eyeXY: [0, 0, 0, 0], eyeZ: [0, 0] },
      spMovers: { held: movers.slice(0, 4), clusters },
    },
  ).spMoversReach(origin, [1, 0, 0], end)
}

const MOVED = SCENE_CULL_MOVED
/** A still placement; two movers in one cell of the world, whose boxes one cluster holds; one far off, in a cluster of its own; a mover
 *  culled, one whose box is not known and one no ray meets, in none. */
const WORLD: Placed[] = [
  {
    word: 0,
    box: [
      [0, 0, 0],
      [2, 1, 4],
    ],
  },
  {
    word: MOVED,
    box: [
      [0, 0, 0],
      [2, 1, 4],
    ],
  },
  {
    word: MOVED,
    box: [
      [1, 0, 1],
      [3, 1, 3],
    ],
  },
  {
    word: MOVED,
    box: [
      [100, 0, 0],
      [102, 1, 2],
    ],
  },
  {
    word: 1 | MOVED,
    box: [
      [0, 5, 0],
      [9, 6, 9],
    ],
  },
  { word: MOVED },
  {
    word: SCENE_CULL_UNDRAWN | MOVED,
    box: [
      [0, 5, 0],
      [9, 6, 9],
    ],
  },
]

test('a placement the culling told moved, that a ray may meet and whose box is known, joins the cluster of its cell: two movers of one cell one cluster, a far one another, none other', () => {
  const movers = listed(WORLD)
  let held = movers[0]
  let count = 0
  for (; held; held &= held - 1) count++
  assert.equal(count, 2, `clusters held: ${movers[0].toString(2)}`)
  assert.deepEqual(movers.slice(1, 4), [0, 0, 0], 'the head’s spare words cleared')
  assert.equal(listed([WORLD[0], WORLD[4], WORLD[5], WORLD[6]])[0], 0, 'a still world lists none')
  const light: number[] = []
  listed(WORLD, light)
  assert.ok(
    light.every((word) => word === 0),
    'the movers’ light of the last image cleared with the list',
  )
})

test('a ray that crosses a cluster past its end is traced on to where it leaves the cluster’s box — both movers of the cell held —, no further than the furthest a ray looks', () => {
  const movers = listed(WORLD)
  // From x = -10 at y = 0.5, z = 1.5: the cell's box spans x 0..3 (the second mover's reaches 3), the far one's x 100..102.
  const at = [-10, 0.5, 1.5]
  assert.equal(
    reachOf(movers, at, 5),
    13,
    'through the cell’s cluster, the far one past the furthest look',
  )
  assert.equal(reachOf(movers, at, 5, 200), 112, 'through both')
  assert.equal(reachOf(movers, at, 5, 111), 111, 'held to the furthest a ray looks')
  assert.equal(
    reachOf(movers, at, 20),
    20,
    'a cluster the ray leaves before its end changes nothing',
  )
  assert.equal(reachOf(movers, [-10, 5.5, 1.5], 5), 5, 'a ray that crosses none ends where it did')
})

test('where no pose moved since the last drawn frame the list is not read: a ray ends where it did, whatever it holds', () => {
  const movers = listed(WORLD)
  assert.equal(reachOf(movers, [-10, 0.5, 1.5], 5, 200, false), 5)
})

/** The end and the start the traced ray asks the trace of, the movers' reach standing in as `reach` past the ray's: none asked where it traces none. */
function tracedRay(missed: number, past: number) {
  let asked: number[] | undefined
  const { spTracedRay } = shaderRun<{
    spTracedRay(
      probe: object,
      d: number[],
      missed: number,
      reach: number,
      side: number,
    ): { distance: number; hit: boolean }
  }>(PROGRAM, ['spTracedRay'], {
    sp: { traced: [0.125, 0, 0, 0.25], tracedHit: [0, 0, 0, 0] },
    view: { display: [0, 0, 0, 0] },
    spMoversReach: (_origin: number[], _d: number[], end: number) => end + past,
    stTraceAvoiding: (_o: number[], _d: number[], tMin: number, tMax: number) => (
      (asked = [tMin, tMax]),
      MISS
    ),
    stComplete: true,
  })
  const probe = { P: [0, 0, 0], N: [0, 1, 0], hair: false, foliage: false }
  const ray = spTracedRay(probe, [1, 0, 0], missed, 3.5, 8)
  return { asked, end: ray.distance, hit: ray.hit }
}

test('the screen probes’ ray is traced to the movers’ reach past its own, a ray the screen lost past its reach included; a still world’s to its reach', () => {
  assert.deepEqual(tracedRay(0.5, 0), { asked: [0.25, 3.5], end: 3.5, hit: false })
  assert.deepEqual(tracedRay(0.5, 4), { asked: [0.25, 7.5], end: 7.5, hit: false })
  assert.deepEqual(
    tracedRay(5, 0),
    { asked: undefined, end: 3.5, hit: false },
    'past its reach: the cache answers',
  )
  assert.deepEqual(
    tracedRay(5, 4),
    { asked: [4.75, 7.5], end: 7.5, hit: false },
    'a mover past it: traced',
  )
})
