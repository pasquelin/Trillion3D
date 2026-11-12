import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter, type ParticleEmitterSpec } from './emitter.ts'
import type { ParticleFlipbook, ParticleWind } from './particleModules.ts'
import { MAX_STEP } from './particles.ts'
import { leastHeapGrowth } from '../runtime/collect.fixture.ts'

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

/** Pools whose pages wrote six sets of options, each in its own order, their numbers fractions. */
const MIXED: ParticleEmitterSpec[] = [
  { capacity: 64, rate: 600, lifetime: 0.5 },
  { lifetime: [0.25, 0.75], capacity: 8, drag: 2, timeScale: 0.75 },
  { capacity: 16, rate: 30.5, wind: { velocity: [1, 0, 0.5] }, size: 0.2 },
  { curlNoise: { strength: 3, frequency: 0.5 }, capacity: 32, sort: 'viewDepth', lifetime: 1.5 },
  { capacity: 12, warmup: 0.25, cull: { distance: 40.5 }, fade: [1, 1, 1, 0] },
  { capacity: 24, inheritVelocity: 0.5, rate: 12.5, stretch: 0.25, lifetime: 2.5 },
]

test('a pool’s spawn is one shape whatever the page wrote: an image of pools of other options allocates nothing', () => {
  const pools = MIXED.map((spec) => new ParticleEmitter(spec).pool)
  const keys = new Set(pools.map(({ spawn }) => Object.keys(spawn).join()))
  assert.equal(keys.size, 1, 'one set of keys, in one order')
  const [, , windy, curled, culled] = pools
  assert.deepEqual(
    [windy.spawn.wind, curled.spawn.curlNoise, culled.spawn.cull].map((r) => Object.keys(r!)),
    [
      ['velocity', 'resistance'],
      ['strength', 'frequency', 'pan', 'seed'],
      ['distance', 'radius', 'outsideView', 'reaction'],
    ],
    'the records an image reads, one shape each',
  )
  // What a world's frame and the renderer read of each pool at every image: its time, whether it
  // moves, its births.
  const image = () => {
    for (let at = 0; at < pools.length; at++) {
      const pool = pools[at]
      pool.advance(1 / 60)
      pool.staged = pool.pending = 0
      pool.birth(1)
    }
  }
  const least = leastHeapGrowth(image)
  assert.ok(least < 50_000, `${least} bytes over ten thousand images`)
})

test('a quality share is read when the emitter is made and at each update: written into after, it changes nothing', () => {
  const shares = { max: 0.5 }
  const emitter = new ParticleEmitter({ capacity: 100, qualityShare: shares }),
    { pool } = emitter
  const burst = () => ((pool.staged = 0), emitter.burst(10), pool.staged)
  assert.equal(burst(), 5)
  shares.max = 0.25
  assert.equal(burst(), 5, 'written into, no update: the share it was made with')
  emitter.update({ qualityShare: shares })
  assert.equal(burst(), 2, 'given again by an update: the share follows')
})

test('a culling, a wind, a curl noise and a flipbook are read when made and at each update: written into after, they change nothing', () => {
  const cull = { distance: 10 },
    wind: ParticleWind = { velocity: [1, 0, 0] },
    curlNoise = { strength: 2 },
    flipbook: ParticleFlipbook = { image: { width: 4, height: 4 }, rate: 10 }
  const emitter = new ParticleEmitter({ capacity: 4, cull, wind, curlNoise, flipbook }),
    { spawn } = emitter.pool
  const seen = () => [
    spawn.cull?.distance,
    spawn.wind?.velocity?.[0],
    spawn.curlNoise?.strength,
    spawn.flipbook?.rate,
  ]
  assert.deepEqual(seen(), [10, 1, 2, 10])
  cull.distance = 20
  wind.velocity = [3, 0, 0]
  curlNoise.strength = 4
  flipbook.rate = 30
  assert.deepEqual(seen(), [10, 1, 2, 10], 'written into, no update: as made')
  emitter.update({ cull, wind, curlNoise, flipbook })
  const { spawn: now } = emitter.pool
  assert.deepEqual(
    [now.cull?.distance, now.wind?.velocity?.[0], now.curlNoise?.strength, now.flipbook?.rate],
    [20, 3, 4, 30],
    'given again by an update: followed',
  )
})

test('an array the page writes into after the pool read it changes nothing until an update', () => {
  const velocity: [number, number, number] = [1, 0, 0],
    pan: [number, number, number] = [0.5, 0, 0],
    grid: [number, number] = [2, 2],
    startFrame: [number, number] = [0, 1],
    acceleration: [number, number, number] = [0, -2, 0],
    fade: [number, number, number, number] = [1, 1, 1, 0]
  const image = { width: 4, height: 4 }
  const spec = {
    ...{ capacity: 4, acceleration, fade, wind: { velocity } },
    ...{ curlNoise: { strength: 1, pan }, flipbook: { image, grid, startFrame } },
  }
  const emitter = new ParticleEmitter(spec)
  const seen = () => {
    const { spawn } = emitter.pool,
      start = spawn.flipbook?.startFrame as readonly number[]
    return [
      ...[spawn.wind?.velocity?.[0], spawn.curlNoise?.pan?.[0], spawn.flipbook?.grid?.[0]],
      ...[start[1], spawn.acceleration[1], spawn.fade?.[3]],
    ]
  }
  assert.deepEqual(seen(), [1, 0.5, 2, 1, -2, 0])
  ;[velocity[0], pan[0], grid[0], startFrame[1], acceleration[1], fade[3]] = [3, 0.25, 4, 2, -5, 1]
  assert.deepEqual(seen(), [1, 0.5, 2, 1, -2, 0], 'written into, no update: as read')
  emitter.update(spec)
  assert.deepEqual(seen(), [3, 0.25, 4, 2, -5, 1], 'given again by an update: followed')
})
