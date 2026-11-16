// A sorted pool's draw order (`depthSortWgsl.ts`), the shipped program run on the processor: the
// range of its live window's keys folded a workgroup at a time, then the engine's pool sort
// (`sortRun.fixture.ts`) listing its live slots the farthest first — along the view or from the eye
// —, the slots of one key in slot order, the dead never; the total the draw's instances, the range
// emptied for the next image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { runPoolSort } from '../../../gpu/sort/sortRun.fixture.ts'
import { POOL_SORT_WORDS, poolScratchWords } from '../../../gpu/sort/sortWords.ts'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { depthSortWgsl, SORTED_HEAD, SORTED_START, type SortKey } from './depthSortWgsl.ts'
import { ParticleEmitter } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { drawModules } from './moduleSet.ts'
import { particleDrawShader } from './particlesWgsl.ts'
import { DRAW, DRAW_FLOATS, writeDrawWords } from '../drawWords.ts'
import { structOf } from './stepRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { drawScope } from './drawScope.fixture.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

const HOST = [
  'poolSlotCount',
  'poolSlotRank',
  'poolBurst',
  'poolPlaced',
  'poolEmit',
  'poolCountAdd',
  'poolCountLoad',
  'poolCountStore',
  'poolScratchLoad',
  'poolScratchStore',
]
type Range = { rangeStart(): void; rangeLane(k: number): void; rangeFlush(): void }

/** A particle at `place`, alive unless `dead`. */
const at = (place: number[], dead = false) => ({
  position: [...place, dead ? 2 : 0],
  velocity: [0, 0, 0, 1],
  shape: [0, 0, 0, 0],
  color: [0, 0, 0, 0],
})

/** The list of a sort of `particles` by `key` from `eye` along `forward`, its window from `first`,
 *  the pool at `member` of its arena from slot `base` — each member before it a window over the
 *  arena's slots before its, all dead —: the slots in the draw's order, the instances, and the
 *  range the sort left. */
function sorted(
  key: SortKey,
  particles: ReturnType<typeof at>[],
  first = 0,
  eye = [0, 0, 0],
  forward = [0, 0, -1],
  { member, base } = { member: 0, base: 0 },
) {
  const capacity = particles.length,
    instances = capacity - first
  const before = Array.from({ length: member }, () => ({ first: 0, instances: base }))
  const state = {
    heads: [...before, { first, instances }],
    particles: [...Array.from({ length: base }, () => at([0, 0, -50], true)), ...particles],
  }
  const list = [...SORTED_START, ...new Array<number>(capacity).fill(0)]
  const words = new Array<number>(POOL_SORT_WORDS + poolScratchWords(capacity, capacity)).fill(0)
  const sortStep = { eye, capacity, forward, member, base }
  const scope = { state, sorted: list, sortWords: words, sortStep }
  const code = depthSortWgsl(key)
  // The range, a workgroup of 64 lanes: started, every lane, then flushed — its two barriers.
  for (let group = 0; group * 64 < instances; group++) {
    const range = shaderRun<Range>(code, ['rangeStart', 'rangeLane', 'rangeFlush'], {
      ...scope,
      low: 0,
      high: 0,
    })
    range.rangeStart()
    for (let lane = 0; lane < 64; lane++) range.rangeLane(group * 64 + lane)
    range.rangeFlush()
  }
  runPoolSort(code, HOST, scope, capacity, mulberry32(7))
  return {
    slots: list.slice(SORTED_HEAD, SORTED_HEAD + list[1]),
    head: list.slice(0, SORTED_HEAD),
  }
}

test('a pool is drawn the farthest first along the view, its dead never, its range emptied', () => {
  // Depths 3, 8, 1, 5 (dead), 2 along the view: slots 1, 0, 4, 2.
  const pool = [
    at([0, 0, -3]),
    at([1, 0, -8]),
    at([0, 2, -1]),
    at([0, 0, -5], true),
    at([0, 0, -2]),
  ]
  const { slots, head } = sorted('viewDepth', pool)
  assert.deepEqual(slots, [1, 0, 4, 2])
  assert.deepEqual(head, [4, 4, 0, 0, 0x7f800000, 0, 0, 0], 'four drawn, the range empty again')
  // The range is the living's: a dead particle far away leaves their ranks apart.
  const far = [at([0, 0, -1]), at([0, 0, -1.5]), at([0, 0, -1e4], true)]
  assert.deepEqual(sorted('viewDepth', far).slots, [1, 0])
})

test('from the eye, the farthest first; behind the eye along the view, the nearest place', () => {
  const pool = [at([3, 0, 0]), at([0, 0, -1]), at([0, 4, 0]), at([0, 0, 2])]
  assert.deepEqual(sorted('viewDistance', pool).slots, [2, 0, 3, 1], 'distances 3, 1, 4, 2')
  // Along the view, x and y count for nothing and the particle behind the eye comes last.
  assert.deepEqual(sorted('viewDepth', pool).slots, [1, 0, 2, 3])
})

test('keys alike keep slot order; a window from a later slot lists its own slots', () => {
  const pool = [at([0, 0, -9]), at([0, 0, -4]), at([0, 0, -6]), at([0, 0, -4]), at([0, 0, -6])]
  assert.deepEqual(sorted('viewDepth', pool).slots, [0, 2, 4, 1, 3])
  assert.deepEqual(sorted('viewDepth', pool, 2).slots, [2, 4, 3], 'from slot 2')
  // An eye moved along the view keeps the order; one past them all sees them behind it, in slot order.
  assert.deepEqual(sorted('viewDepth', pool, 0, [0, 0, 10]).slots, [0, 2, 4, 1, 3])
  assert.deepEqual(sorted('viewDepth', pool, 0, [0, 0, -20]).slots, [0, 1, 2, 3, 4])
})

test('a pool at member 1 from slot 64 of its arena lists its own window’s slots, read from its own', () => {
  const pool = [at([0, 0, -9]), at([0, 0, -4]), at([0, 0, -6], true), at([0, 0, -2])]
  const placed = sorted('viewDepth', pool, 1, undefined, undefined, { member: 1, base: 64 })
  assert.deepEqual(placed.slots, [1, 3], 'from slot 1, the dead one left: its own slots')
  assert.deepEqual(placed.slots, sorted('viewDepth', pool, 1).slots, 'as the pool alone')
})

test('a hundred slots over two workgroups of the range: every live one listed, far to near', () => {
  const depths = Array.from({ length: 100 }, (_, i) => ((i * 37) % 100) + 1)
  const pool = depths.map((d, i) => at([0, 0, -d], i % 10 === 3))
  const { slots } = sorted('viewDepth', pool)
  const expected = depths
    .map((d, i) => [d, i])
    .filter(([, i]) => i % 10 !== 3)
    .sort((a, b) => b[0] - a[0])
    .map(([, i]) => i)
  assert.deepEqual(slots, expected)
})

test('a sort is none, viewDepth or viewDistance; its draw reads the list where it sorts', () => {
  assert.throws(
    () => new ParticleEmitter({ capacity: 1, sort: 'up' as 'none' }),
    /^Error: PARTICLE_LOOK/,
  )
  const look = (sort?: 'none' | 'viewDepth' | 'viewDistance') =>
    drawModules(new ParticleEmitter({ capacity: 1, sort }).pool.spawn).sorted
  assert.deepEqual(
    [look(), look('none'), look('viewDepth'), look('viewDistance')],
    [false, false, true, true],
  )
  // The draw of a sorted pool: its instance is its list's slot.
  const { pool } = new ParticleEmitter({ capacity: 3, sort: 'viewDepth' })
  const words = new Float32Array(DRAW_FLOATS)
  writeDrawWords(words, pool, IDENTITY)
  const axes = { clip: new Mat(IDENTITY), right: [1, 0, 0], up: [0, 1, 0] }
  const particles = [at([0, 0, -1]), at([0, 0, -2]), at([0, 0, -3])]
  const { vs } = shaderRun<{ vs: (v: number, i: number) => { local: number[] } }>(
    particleDrawShader(drawModules(pool.spawn)),
    ['vs'],
    drawScope({ ...structOf(DRAW, words.buffer), ...axes }, particles, {
      sorted: { slots: [2, 0, 1] },
    }),
  )
  assert.deepEqual([vs(0, 0).local[2], vs(0, 1).local[2]], [-3, -1], 'slot 2, then slot 0')
})
