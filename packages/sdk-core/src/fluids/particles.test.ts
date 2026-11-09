import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter, type ParticleEmitterSpec } from './emitter.ts'

const poolOf = (spec: ParticleEmitterSpec) => new ParticleEmitter(spec).pool

test('births take the ring’s next slots, numbered from the first, and the pool allocates nothing after creation', () => {
  const pool = poolOf({ capacity: 8, emitPerFrame: 4 })
  const step = pool.flush(),
    slots = []
  for (const n of [4, 4, 3, 2]) {
    pool.birth(n)
    assert.equal(pool.flush(), step, 'the same step object every image')
    slots.push(`${step.first}+${step.count}#${step.born}`)
  }
  // Slots 0..3, 4..7, then 0..2 overwrite the first image's births, then 3..4; the birth numbers
  // run on, the hash's inputs.
  assert.deepEqual(slots, ['0+4#0', '4+4#4', '0+3#8', '3+2#11'])
  assert.equal(pool.emitted, 13)
})

test('a full image refuses the births past it and counts them; the step clamps its time and consumes it', () => {
  const pool = poolOf({ capacity: 8, emitPerFrame: 2 })
  assert.equal(pool.birth(3), 2)
  assert.equal(pool.dropped, 1)
  pool.advance(1)
  const { first, count, dt } = pool.flush()
  assert.deepEqual([first, count, dt], [0, 2, 1 / 15], 'a fifteenth of a second at most')
  const again = pool.flush()
  assert.deepEqual([again.first, again.count, again.dt], [2, 0, 0], 'nothing twice')
})

test('a pool out of bounds is refused by name', () => {
  assert.throws(() => poolOf({ capacity: 0 }), /^Error: PARTICLE_CAPACITY/)
  assert.equal(poolOf({ capacity: 64 }).emitPerFrame, 64, 'as many births a frame as it holds')
  assert.equal(poolOf({ capacity: 2 ** 21, emitPerFrame: 1 }).capacity, 2 ** 21)
  assert.throws(() => poolOf({ capacity: 2 ** 31 + 1 }), /^Error: PARTICLE_CAPACITY/)
  assert.throws(() => poolOf({ capacity: 4, emitPerFrame: 5 }), /^Error: PARTICLE_EMISSION/)
  const space = 'screen' as 'world'
  assert.throws(() => poolOf({ capacity: 4, space }), /^Error: PARTICLE_SPACE/)
})

test('an idle pool stops moving: its step takes no time once its longest life is over', () => {
  const pool = poolOf({ capacity: 8, lifetime: [0.05, 0.1] })
  assert.equal(pool.moving, false, 'nothing born')
  pool.birth(1)
  assert.equal(pool.moving, true)
  // The longest life, 0.1 s, and one step over: the GPU's 32-bit age lags.
  for (const dt of [0.05, 0.05, 0.05, 0.05]) {
    pool.advance(dt)
    assert.equal(pool.flush().dt, dt)
  }
  assert.equal(pool.moving, false, 'the lifetime has run out')
  pool.advance(0.05)
  assert.equal(pool.flush().dt, 0)
})

test('the step remembers where the emitter stood: a move spreads the next births from there', () => {
  const pool = poolOf({ capacity: 8, origin: [1, 2, 3] })
  assert.deepEqual([...pool.anchor], [1, 2, 3], 'the anchor: where the pool was made')
  pool.place([4, 2, 3])
  pool.birth(2)
  assert.deepEqual([...pool.flush().from], [1, 2, 3])
  assert.deepEqual([...pool.flush().from], [4, 2, 3], 'from the place it was moved to on')
  assert.deepEqual([...pool.anchor], [1, 2, 3], 'the anchor never moves')
})

test('an emitter asks its rate over the images, the fraction owed carried, and a burst at once', () => {
  const emitter = new ParticleEmitter({ capacity: 64, rate: 30, lifetime: [1, 2], seed: 7 })
  for (let i = 0; i < 10; i++) emitter.advance(1 / 60)
  assert.equal(emitter.pool.emitted, 5, 'ten images of a sixtieth at thirty a second')
  emitter.burst(3)
  assert.equal(emitter.pool.emitted, 8)
  emitter.update({ active: false })
  emitter.advance(1)
  assert.equal(emitter.pool.emitted, 8, 'inactive: no rate')
  assert.equal(emitter.pool.seed, 7)
})

test('a move of the emitter alone writes its place and turn, nothing of its modules', () => {
  const emitter = new ParticleEmitter({ capacity: 8, drag: 1 })
  const { pool } = emitter,
    spawn = pool.spawn
  emitter.update({ origin: [5, 0, 0], orientation: [0, 0, 1, 0] })
  assert.deepEqual(
    [[...pool.origin], [...pool.orientation]],
    [
      [5, 0, 0],
      [0, 0, 1, 0],
    ],
  )
  assert.deepEqual([pool.spawn, pool.revision], [spawn, 0], 'the same modules, nothing to write')
  emitter.update({ drag: 2 })
  assert.deepEqual([pool.spawn.drag, pool.spawn.origin, pool.revision], [2, [5, 0, 0], 1])
  assert.throws(() => emitter.update({ origin: [Number.NaN, 0, 0] }), /^Error: PARTICLE_PLACE/)
  assert.throws(() => emitter.update({ orientation: [0, 0, 2, 0] }), /^Error: PARTICLE_PLACE/)
})

test('the blend, the size, the softness and the pass are resolved, and changed in place', () => {
  const emitter = new ParticleEmitter({ capacity: 8, size: [0.1, 0.4] })
  const { pool } = emitter
  assert.deepEqual(
    [pool.spawn.blend, pool.spawn.softness, pool.spawn.translucencyPass],
    ['additive', 0.4, 'afterDepthOfField'],
    'soft over its largest size',
  )
  emitter.update({ blend: 'premultiplied', softness: 2, acceleration: [0, 0, 0] })
  assert.deepEqual(
    [pool.spawn.blend, pool.spawn.softness, pool.spawn.acceleration],
    ['premultiplied', 2, [0, 0, 0]],
  )
})
