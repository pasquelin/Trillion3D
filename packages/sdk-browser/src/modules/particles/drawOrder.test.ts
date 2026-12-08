// The pools an image draws, by their sort priority then far to near, one effect's by its hint and its
// emitters' order, the list's slots past them let go (`drawOrder.ts`), and a world
// pool's clip matrix and its inverse from its anchor (`drawWords.ts`, `poolClip`): the image's
// inverse taken once, each pool's moved to its anchor, a local pool's clip from its own place.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ParticleEmitter,
  type ParticleSpawn,
} from '../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/particles.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { nearRelative } from '../../../../math/src/float/near.fixture.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { matrixAtRenderOrigin } from '../../../../math/src/projection/renderOrigin.ts'
import { drawOrder } from './drawOrder.ts'
import { poolClip } from './drawWords.ts'

/** A pool at `x` along the x axis of sort priority `sortPriority`, drawn unless `gone`, its hint and
 *  its emitter's order in `order`. */
function pool(x: number, gone = false, sortPriority?: number, order: ParticleSpawn = {}) {
  const made = new ParticleEmitter({ capacity: 1, origin: [x, 0, 0], sortPriority, ...order }).pool
  made.liveFor = gone ? 0 : 1
  return made
}

/** The pools of `pools` that draw, in their order: the first of a list, as many as `drawOrder`
 *  counts. */
const ordered = (pools: readonly ParticlePool[]) => {
  const into: ParticlePool[] = []
  return into.slice(0, drawOrder(pools, [0, 0, 0], into))
}

test('pools draw by priority, then far to near whatever order they come in, those alike in the order they came', () => {
  const random = mulberry32(3)
  const pick = (values: readonly number[]) =>
    values[Math.floor(random() * values.length)] || undefined
  for (const [priorities, ranks] of [
    [[0], [0]],
    [[-2, 0, 1, 0.5], [0]],
    [
      [0, 1],
      [-1, 0, 2, 0.5],
    ],
  ])
    for (const count of [0, 1, 2, 3, 7, 16, 37, 100]) {
      const pools = Array.from({ length: count }, (_, i) =>
        pool(Math.floor(random() * 9) - 4, i % 5 === 4, pick(priorities), {
          sortOrderHint: pick(ranks),
          emitterOrder: pick(ranks),
        }),
      )
      const rank = ({ spawn }: ParticlePool) => [spawn.sortOrderHint ?? 0, spawn.emitterOrder ?? 0]
      const expected = pools
        .filter((p) => p.liveFor > 0)
        .map((p, i) => [p, p.spawn.sortPriority ?? 0, p.origin[0] ** 2, ...rank(p), i] as const)
        .sort((a, b) => a[1] - b[1] || b[2] - a[2] || a[3] - b[3] || a[4] - b[4] || a[5] - b[5])
        .map(([p]) => p)
      // A list of a former image's 50 pools: those past this image's let go, its length kept.
      const stale = pool(99),
        into = Array.from({ length: 50 }, () => stale)
      const n = drawOrder(pools, [0, 0, 0], into)
      assert.deepEqual(into.slice(0, n), expected, `${count} pools`)
      assert.equal(into.length, Math.max(50, n), 'the length kept')
      assert.ok(
        into.slice(n).every((p) => p === undefined),
        'the pools past those drawn let go',
      )
    }
  // Smoke of 0 under fire of 1 whatever their places; refused unless finite.
  const smoke = pool(1, false),
    fire = pool(9, false, 1)
  assert.deepEqual(ordered([fire, smoke]), [smoke, fire])
  for (const sortPriority of [Number.NaN, Infinity, '1'])
    assert.throws(
      () => new ParticleEmitter({ capacity: 1, sortPriority } as never),
      /^Error: PARTICLE_LOOK/,
    )
})

test('an image of few pools after one of many lets go of the pools past its own, and writes no slot past those the last image held', () => {
  const pools = Array.from({ length: 40 }, (_, i) => pool(i))
  // The list the draw keeps from image to image, each slot it writes noted.
  const list: ParticlePool[] = [],
    wrote: number[] = []
  const into = new Proxy(list, {
    set(target, key, value) {
      if (typeof key === 'string') wrote.push(Number(key))
      return Reflect.set(target, key, value)
    },
  })
  let last = 0
  for (const count of [40, 3, 3, 7, 0, 12, 12]) {
    wrote.length = 0
    const n = drawOrder(pools.slice(0, count), [0, 0, 0], into)
    assert.equal(n, count)
    assert.equal(list.length, 40, `${count} pools: the length kept`)
    assert.ok(
      list.slice(n).every((p) => p === undefined),
      `${count} pools: those past them let go`,
    )
    // Past the image's own pools, only the slots the last image held past them are written.
    const past = wrote.filter((k) => k >= n).length
    assert.equal(past, Math.max(0, last - n), `${count} pools: slots written past them`)
    last = n
  }
})

test('one effect’s pools draw by their hint then their emitter’s order, whatever order they were made in', () => {
  const at = (x: number, spawn: ParticleSpawn) => {
    const made = new ParticleEmitter({ capacity: 1, origin: [x, 0, 0], ...spawn })
    made.pool.liveFor = 1
    return made
  }
  const fire = at(1, { sortOrderHint: 1 }),
    smoke = at(1, { emitterOrder: 2 }),
    sparks = at(1, { sortOrderHint: 1, emitterOrder: -1 }),
    far = at(5, { sortOrderHint: 9 })
  const order = (made: ParticleEmitter[]) => ordered(made.map(({ pool }) => pool))
  assert.deepEqual(
    order([fire, sparks, smoke, far]),
    [far, smoke, sparks, fire].map(({ pool }) => pool),
  )
  // The smoke made again, after the others: it keeps its place, behind the fire.
  const again = at(1, { emitterOrder: 2 })
  assert.deepEqual(
    order([fire, sparks, far, again]),
    [far, again, sparks, fire].map(({ pool }) => pool),
  )
  // A dust of no rank, made last, comes before the smoke of rank 2; written live, it takes its place.
  const dust = at(1, {})
  assert.deepEqual(
    order([again, dust]),
    [dust, again].map(({ pool }) => pool),
  )
  dust.update({ emitterOrder: 3 })
  assert.deepEqual(
    order([again, dust]),
    [again, dust].map(({ pool }) => pool),
  )
  // A priority still wins over every place and rank.
  smoke.update({ sortPriority: 1 })
  assert.equal(order([smoke, fire, far]).at(-1), smoke.pool)
  for (const field of ['sortOrderHint', 'emitterOrder'])
    for (const value of [Number.NaN, Infinity, '1'])
      assert.throws(() => smoke.update({ [field]: value }), /^Error: PARTICLE_LOOK/, field)
})

test("a world pool's clip is the view's from its anchor, and its inverse the view's moved to it", () => {
  // The first matrix of the file's draws, of NaN numbers: its inverse is NaN, as `invertMatrix4`'s.
  const first = poolClip(pool(0), new Array(16).fill(Number.NaN))
  assert.ok(first.unclip.every(Number.isNaN), `${first.unclip}`)
  const view = [1.2, 0.1, 0, 0, -0.2, 0.9, 0, 0, 0.05, 0.3, -1.001, -1, 3e3, -40, 5e3, 7e3]
  const local = new ParticleEmitter({ capacity: 1, space: 'local', origin: [2.5, 0, 0] }).pool
  /** Each of `got` within a billionth of `want`'s, relative past 1. */
  const near = (got: ArrayLike<number>, want: ArrayLike<number>, what: string) => {
    for (let i = 0; i < want.length; i++) nearRelative(got[i], want[i], `${what} ${i}`)
  }
  for (const viewProj of [view, view.map((x, i) => (i === 12 ? x + 1 : x))])
    for (const x of [0, 2.5, 1e4]) {
      // A local pool reads the image's matrix first: its clip is the view's from its place, and
      // the world pool's inverse is still the image's.
      const moved = matrixAtRenderOrigin(new Float64Array(16), viewProj, [2.5, 0, 0])
      near(poolClip(local, viewProj).clip, moved, 'local')
      const { clip, unclip } = poolClip(pool(x), viewProj)
      const at = matrixAtRenderOrigin(new Float64Array(16), viewProj, [x, 0, 0])
      assert.deepEqual([...clip], [...at])
      const direct = invertMatrix4(new Float64Array(16), at)
      near(unclip, direct, `${x}`)
      const round = multiplyMatrix4(new Float64Array(16), unclip, clip)
      round.forEach((v, i) => assert.ok(Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-9))
    }
})
