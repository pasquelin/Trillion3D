// A pool's steps of an image as the renderer takes them (`poolStep.ts`): the ring's slots and birth
// numbers, the rate's births, the clamp, the time scale and the pause, time asked ahead cut into
// steps — what leaves nothing alive skipped —, a restart that replays the same steps, and steps
// that allocate nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../sdk-core/src/fluids/emitter.ts'
import { MAX_STEP } from '../../../../sdk-core/src/fluids/particles.ts'
import { leastHeapGrowth } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { planSteps, restarted, ringOf, type ParticleStep } from './poolStep.ts'

/** Steps one pool takes in one image at the most (`MOST_STEPS`). */
const MOST_STEPS = 64

/** An emitter, its ring, and its image's steps, each as `first+count#born dt` with its clock. */
function stepping(spec: ParticleEmitterSpec) {
  const emitter = new ParticleEmitter(spec),
    { pool } = emitter,
    ring = ringOf(pool),
    step: ParticleStep = { first: 0, count: 0, dt: 0, born: 0, clock: 0, from: new Float64Array(3) }
  const planned = { taken: 0, emptied: false }
  /** An image `seconds` after the last: the pool's frame hook, then the page's (`move`), then its
   *  steps. */
  const image = (seconds = 0, share = 1, move?: () => void) => {
    pool.advance(seconds)
    move?.()
    restarted(pool, ring)
    ring.share = share
    const steps: { at: string; dt: number; clock: number; from: number[] }[] = []
    planSteps(
      pool,
      ring,
      step,
      (s) =>
        steps.push({
          at: `${s.first}+${s.count}#${s.born}`,
          dt: s.dt,
          clock: s.clock,
          from: [...s.from],
        }),
      planned,
    )
    return steps
  }
  return { emitter, pool, ring, image, planned }
}

test('births take the ring’s next slots, numbered from the first; an image’s past its room are dropped', () => {
  const { pool, image } = stepping({ capacity: 8, emitPerFrame: 4 })
  const slots = []
  for (const n of [4, 4, 3, 2]) {
    pool.birth(n)
    slots.push(image()[0].at)
  }
  // Slots 0..3, 4..7, then 0..2 overwrite the first image's births, then 3..4; the birth numbers
  // run on, the hash's inputs.
  assert.deepEqual(slots, ['0+4#0', '4+4#4', '0+3#8', '3+2#11'])
  assert.equal(pool.birth(5), 4)
  assert.deepEqual([pool.emitted, pool.dropped], [17, 1])
})

test('an image’s step clamps its time and consumes it; an idle pool takes none', () => {
  const { pool, image } = stepping({ capacity: 8, lifetime: [0.05, 0.1] })
  pool.birth(1)
  assert.deepEqual(
    image(1).map(({ dt }) => dt),
    [MAX_STEP],
    'a fifteenth of a second at most',
  )
  assert.deepEqual(image(), [], 'nothing twice')
  for (let i = 0; i < 3; i++) image(0.05)
  assert.equal(pool.moving, false, 'the lifetime and a step over have run out')
  assert.deepEqual(image(0.05), [])
})

test('a step remembers where the emitter stood: a move spreads the next births from there', () => {
  const { emitter, pool, image } = stepping({ capacity: 8, origin: [1, 2, 3] })
  pool.birth(2)
  const moved = image(0.01, 1, () => emitter.update({ origin: [4, 2, 3] }))
  assert.deepEqual(moved[0].from, [1, 2, 3], 'from where it stood at the frame before')
  pool.birth(1)
  assert.deepEqual(image(0.01)[0].from, [4, 2, 3], 'from the place it was moved to on')
})

test('the rate’s births over the steps, the fraction owed carried; inactive, none; a share scales them', () => {
  const { emitter, pool, image } = stepping({ capacity: 64, rate: 30, lifetime: [1, 2] })
  for (let i = 0; i < 10; i++) image(1 / 60)
  assert.equal(pool.emitted, 5, 'ten images of a sixtieth at thirty a second')
  emitter.burst(3)
  image(0)
  assert.equal(pool.emitted, 8, 'a burst at once')
  for (let i = 0; i < 10; i++) image(1 / 60, 0.5)
  assert.equal(pool.emitted, 10, 'half of them at a share of a half')
  emitter.update({ active: false })
  image(1)
  assert.equal(pool.emitted, 10, 'inactive: no rate')
  const capped = stepping({ capacity: 64, emitPerFrame: 4, rate: 600 })
  capped.image(MAX_STEP)
  capped.image(0.001)
  assert.equal(
    capped.pool.emitted,
    5,
    'births past a step’s room are not owed on: one more, not four',
  )
})

test('a time scale slows the steps and the births with them; paused, no step but those asked ahead', () => {
  const { emitter, pool, image } = stepping({ capacity: 64, rate: 60, timeScale: 0.5 })
  const steps = image(1 / 30)
  assert.deepEqual(
    [steps[0].dt, pool.emitted],
    [1 / 60, 1],
    'a sixtieth of the effect, its one birth',
  )
  emitter.update({ paused: true })
  assert.deepEqual(image(1 / 30), [], 'paused')
  emitter.advance(0.1)
  assert.deepEqual(
    image(1 / 30).map(({ dt }) => dt),
    [MAX_STEP, 0.1 - MAX_STEP],
    'an advance, in steps of a fifteenth, the pause kept',
  )
})

test('time asked ahead is cut in steps of a fifteenth, the image’s own folded in, the rest left for the next images', () => {
  const { emitter, pool, image } = stepping({ capacity: 4096, rate: 15, lifetime: 100 })
  emitter.advance(1)
  const steps = image(0.01)
  assert.equal(steps.length, 16, 'fifteen steps, and the image’s hundredth')
  assert.ok(Math.abs(steps.at(-1)!.dt - 0.01) < 1e-12)
  assert.deepEqual(
    steps.slice(0, 3).map(({ clock }) => clock),
    [0, MAX_STEP, 2 * MAX_STEP],
    'each step’s clock where the last left it',
  )
  assert.equal(pool.emitted, 15, 'the rate’s births over the second')
  emitter.advance(MOST_STEPS * MAX_STEP + 0.5)
  assert.equal(image().length, MOST_STEPS, 'at most this many an image')
  assert.ok(Math.abs(pool.ahead - 0.5) < 1e-9, 'the rest, for the next image')
  assert.equal(image().length, 8)
  assert.equal(pool.ahead, 0)
})

test('time ahead past what anything lives is skipped: its births counted, its clock run, the window emptied', () => {
  const { emitter, pool, ring, image, planned } = stepping({
    capacity: 64,
    rate: 10,
    lifetime: 1,
  })
  emitter.advance(30)
  const steps = image()
  assert.equal(planned.emptied, true, 'nothing alive at its end: the window emptied')
  // 30 s less the longest life and a step: the steps cover the last 1 + 1/15 s alone.
  assert.equal(steps.length, 16)
  assert.ok(Math.abs(steps[0].clock - (30 - 1 - MAX_STEP)) < 1e-9, `${steps[0].clock}`)
  assert.ok(Math.abs(pool.emitted - 300) <= 1, `every birth of the 30 s counted: ${pool.emitted}`)
  assert.equal(ring.born, pool.emitted, 'the skipped ones numbered too')
  assert.ok(Math.abs(ring.clock - 30) < 1e-9)
  emitter.advance(1)
  image()
  assert.equal(planned.emptied, false, 'a second ahead skips nothing: its particles live')
  const young = stepping({ capacity: 64, lifetime: 1 })
  young.pool.birth(1)
  young.emitter.advance(1.5)
  assert.equal(
    young.image().length,
    23,
    'its newborn outlives the time a skip would take: all stepped',
  )
  assert.equal(young.planned.emptied, false)
})

test('time skipped ahead numbers its births as its steps would, each step’s room capping them', () => {
  for (const spec of [
    { capacity: 4096, emitPerFrame: 4, rate: 600, lifetime: 1 },
    { capacity: 4096, emitPerFrame: 4, rate: 61, lifetime: 1 },
    { capacity: 4096, rate: 7.5, lifetime: 1 },
  ]) {
    const skipped = stepping(spec),
      stepped = stepping(spec)
    skipped.emitter.burst(3)
    stepped.emitter.burst(3)
    skipped.emitter.advance(30)
    skipped.image()
    assert.equal(skipped.planned.emptied, true, 'skipped')
    for (let i = 0; i < 30; i++) {
      stepped.emitter.advance(1)
      stepped.image()
      assert.equal(stepped.planned.emptied, false, 'stepped')
    }
    const counts = ({ ring, pool }: typeof skipped) => [ring.born, ring.cursor, pool.emitted]
    if (spec.emitPerFrame) assert.deepEqual(counts(skipped), counts(stepped), JSON.stringify(spec))
    // Below the room, the fraction carried over 450 steps rounds alike within one birth.
    else assert.ok(Math.abs(skipped.ring.born - stepped.ring.born) <= 1, JSON.stringify(spec))
  }
})

test('a restart numbers the births from 0 again: the same steps replay the same effect', () => {
  const { emitter, pool, image } = stepping({ capacity: 64, rate: 20, lifetime: 2, warmup: 0.5 })
  const first = image(1 / 60)
  for (let i = 0; i < 5; i++) image(1 / 60)
  pool.restart()
  assert.deepEqual(image(1 / 60), first, 'the warm-up asked again, the same slots, numbers, clock')
  emitter.update({ warmup: 0 })
  pool.restart()
  assert.deepEqual(image(1 / 60)[0].at, '0+0#0')
})

/** Pools whose pages wrote other options, in other orders: what a world steps beside a pool. */
const COMPANY: ParticleEmitterSpec[] = [
  { lifetime: [0.25, 0.75], capacity: 8, drag: 2, timeScale: 0.75, rate: 90 },
  { capacity: 16, rate: 30.5, wind: { velocity: [1, 0, 0.5] }, size: 0.2 },
  { curlNoise: { strength: 3 }, capacity: 32, sort: 'viewDepth', lifetime: 1.5, rate: 45 },
  { capacity: 12, warmup: 0.25, cull: { distance: 40.5 }, rate: 60, lifetime: 0.4 },
  { capacity: 24, inheritVelocity: 0.5, rate: 12.5, lifetime: 2.5 },
]

/** An emitter of `spec`, its pool and its ring. */
const ringed = (spec: ParticleEmitterSpec) => {
  const emitter = new ParticleEmitter(spec)
  return { emitter, pool: emitter.pool, ring: ringOf(emitter.pool) }
}

test('a pool’s steps of an image allocate nothing among pools of other options, its own time or time asked ahead', () => {
  const step: ParticleStep = {
    first: 0,
    count: 0,
    dt: 0,
    born: 0,
    clock: 0,
    from: new Float64Array(3),
  }
  const planned = { taken: 0, emptied: false }
  let taken = 0
  const took = () => void taken++
  // The company stepped first, as a world steps it: every site of the steps has seen its options,
  // whatever ran before.
  const company = COMPANY.map(ringed)
  for (let image = 0; image < 300; image++)
    for (const { pool, ring } of company) {
      pool.advance(1 / 60)
      planSteps(pool, ring, step, took, planned)
    }
  for (const ahead of [0, 1 / 240]) {
    const { emitter, pool, ring } = ringed({ capacity: 64, rate: 600, lifetime: 0.5 })
    const image = () => {
      pool.advance(1 / 60)
      if (ahead) emitter.advance(ahead)
      planSteps(pool, ring, step, took, planned)
    }
    taken = 0
    const least = leastHeapGrowth(image)
    assert.ok(least < 50_000, `${least} bytes over ten thousand images, ${ahead} s ahead`)
    assert.ok(taken > 0 && planned.taken === 1, 'one step an image')
  }
})
