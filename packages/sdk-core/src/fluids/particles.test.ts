import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter, type ParticleEmitterSpec } from './emitter.ts'
import { MAX_STEP } from './particles.ts'

const poolOf = (spec: ParticleEmitterSpec) => new ParticleEmitter(spec).pool

test('a pool out of bounds is refused by name', () => {
  assert.throws(() => poolOf({ capacity: 0 }), /^Error: PARTICLE_CAPACITY/)
  assert.equal(poolOf({ capacity: 64 }).emitPerFrame, 64, 'as many births a frame as it holds')
  assert.equal(poolOf({ capacity: 2 ** 21, emitPerFrame: 1 }).capacity, 2 ** 21)
  assert.throws(() => poolOf({ capacity: 2 ** 31 + 1 }), /^Error: PARTICLE_CAPACITY/)
  assert.throws(() => poolOf({ capacity: 4, emitPerFrame: 5 }), /^Error: PARTICLE_EMISSION/)
  const space = 'screen' as 'world'
  assert.throws(() => poolOf({ capacity: 4, space }), /^Error: PARTICLE_SPACE/)
})

test('a pool moves while it has births, live particles, a rate that spawns or time asked ahead', () => {
  const pool = poolOf({ capacity: 8, lifetime: 0.1 })
  assert.equal(pool.moving, false, 'nothing born, no rate')
  pool.advance(0.05)
  assert.equal(pool.pending, 0, 'an idle pool lets the time pass')
  pool.birth(1)
  assert.deepEqual([pool.moving, pool.liveFor], [true, 0.1 + MAX_STEP], 'its life, one step over')
  pool.liveFor = pool.staged = 0
  assert.equal(pool.moving, false, 'its longest life is over')
  assert.equal(poolOf({ capacity: 8, rate: 1 }).moving, true, 'a rate spawns')
  assert.equal(poolOf({ capacity: 8, rate: 1, active: false }).moving, false, 'an inactive one not')
  pool.ahead = 1
  assert.equal(pool.moving, true, 'time asked ahead')
})

test('a pool’s time runs at its time scale and stands still while it is paused, time asked ahead apart', () => {
  const emitter = new ParticleEmitter({ capacity: 8, rate: 10, timeScale: 0.5 })
  const { pool } = emitter
  pool.advance(0.04)
  assert.equal(pool.pending, 0.02, 'half the world’s time')
  emitter.update({ paused: true })
  pool.advance(0.04)
  assert.deepEqual([pool.pending, pool.moving], [0.02, false], 'paused: no time, no frame asked')
  emitter.advance(0.5)
  assert.deepEqual([pool.ahead, pool.moving], [0.5, true], 'an advance steps it all the same')
  pool.advance(0.04)
  assert.equal(pool.pending, 0.02, 'and the world’s time still stands')
  assert.throws(() => emitter.advance(-1), /^Error: PARTICLE_TIME/)
  assert.throws(() => emitter.advance(Infinity), /^Error: PARTICLE_TIME/)
  assert.throws(() => emitter.update({ timeScale: -1 }), /^Error: PARTICLE_TIME/)
  assert.throws(() => emitter.update({ warmup: Number.NaN }), /^Error: PARTICLE_TIME/)
})

test('a time scale of 0 stands its clock as a pause does: no frame asked, a burst waits, an advance steps it', () => {
  const emitter = new ParticleEmitter({ capacity: 8, rate: 10, timeScale: 0 })
  const { pool } = emitter
  assert.deepEqual(
    [pool.stands, pool.moving],
    [true, false],
    'its rate spawns nothing at a standstill',
  )
  emitter.burst(2)
  pool.advance(0.1)
  assert.deepEqual([pool.moving, pool.pending], [false, 0], 'a burst waits for its clock')
  emitter.advance(0.5)
  assert.equal(pool.moving, true, 'time asked ahead steps it all the same')
})

test('a burst is a whole number of particles, 0 or more; any other count is refused by name', () => {
  const emitter = new ParticleEmitter({ capacity: 8 })
  for (const count of [Number.NaN, 1.5, -1, Infinity, '2' as unknown as number])
    assert.throws(() => emitter.burst(count), /^EngineError: PARTICLE_BURST:/, String(count))
  assert.deepEqual([emitter.pool.staged, emitter.pool.dropped], [0, 0], 'nothing asked')
  emitter.burst(0)
  emitter.burst(3)
  assert.deepEqual([emitter.pool.staged, emitter.pool.dropped], [3, 0])
})

test('a culled pool’s rate spawns nothing; culled to clear, nothing; to pause, its clock stands; a culling out of bounds is refused', () => {
  const pool = poolOf({ capacity: 8, rate: 10, cull: { distance: 5, reaction: 'asleep' } })
  pool.culled = true
  assert.deepEqual([pool.moving, pool.stands], [false, false], 'its rate alone moved it')
  pool.birth(1)
  pool.advance(0.1)
  assert.deepEqual([pool.moving, pool.pending], [true, 0.1], 'asleep: its particles live on')
  const cleared = poolOf({ capacity: 8, rate: 10, cull: { distance: 5 } })
  cleared.culled = true
  cleared.ahead = 1
  assert.deepEqual([cleared.cleared, cleared.birth(1), cleared.moving], [true, 0, false])
  const held = poolOf({ capacity: 8, cull: { distance: 5, reaction: 'pause' } })
  held.birth(1)
  held.culled = true
  held.advance(0.1)
  assert.deepEqual([held.stands, held.moving, held.pending], [true, false, 0])
  held.ahead = 1
  held.advance(0.1)
  assert.deepEqual([held.moving, held.pending], [true, 0], 'stepped ahead, its clock still stands')
  for (const cull of [
    { distance: 0 },
    { radius: -1 },
    { outsideView: Number.NaN },
    { reaction: 'kill' as 'pause' },
  ])
    assert.throws(() => poolOf({ capacity: 8, cull }), /^Error: PARTICLE_CULL/)
})

test('a collision is a response, a restitution, a friction, a radius and depth bounds; others are refused', () => {
  const collision = {
    response: 'stop',
    restitution: 0,
    friction: 1,
    radiusScale: 0,
    radiusBias: -0.1,
    depthBounds: 0.5,
  } as const
  assert.doesNotThrow(() => poolOf({ capacity: 8, collision }))
  for (const refused of [
    { response: 'slide' as 'stop' },
    { restitution: -0.1 },
    { friction: -0.1 },
    { friction: 1.1 },
    { radiusScale: -1 },
    { radiusBias: Number.NaN },
    { depthBounds: 0 },
  ])
    assert.throws(() => poolOf({ capacity: 8, collision: refused }), /^Error: PARTICLE_COLLISION/)
})

test('a pool asks its warm-up ahead when made and at each restart, which empties it', () => {
  const emitter = new ParticleEmitter({ capacity: 8, warmup: 3, lifetime: 1 })
  const { pool } = emitter
  assert.equal(pool.ahead, 3, 'its warm-up, asked at creation')
  pool.ahead = 0
  emitter.burst(2)
  pool.pending = 0.01
  pool.restart()
  assert.deepEqual(
    [pool.restarts, pool.staged, pool.pending, pool.liveFor, pool.ahead],
    [1, 0, 0, 0, 3],
    'nothing asked or alive kept, the warm-up asked again',
  )
  emitter.update({ warmup: 0 })
  emitter.advance(2)
  pool.restart()
  assert.equal(pool.ahead, 0, 'a restart drops the time asked before it')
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
  assert.deepEqual([pool.spawn.drag, [...pool.origin], pool.revision], [2, [5, 0, 0], 1])
  assert.throws(() => emitter.update({ origin: [Number.NaN, 0, 0] }), /^Error: PARTICLE_PLACE/)
  assert.throws(() => emitter.update({ orientation: [0, 0, 2, 0] }), /^Error: PARTICLE_PLACE/)
})

test('the blend, the size, the softness and the pass are resolved, and changed in place', () => {
  const emitter = new ParticleEmitter({ capacity: 8, size: [0.1, 0.4], seed: 7 })
  assert.equal(emitter.pool.seed, 7)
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
