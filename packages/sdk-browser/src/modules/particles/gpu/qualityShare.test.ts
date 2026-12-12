// An effect's rate at the world's effects quality (`qualityShare.ts`): the world sets each pool's
// level at its frames, the step spawns its share of the rate — seen or not, culled none —, the
// one the emitter was made or updated with, and a wrong share refuses its pool by name, told
// once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import type { QualityLevel } from '../../../../../sdk-core/src/runtime/qualityLevels.ts'
import type { BeforeFrameInfo } from '../../../session/world/frames/frames.ts'
import { createParticleSet } from '../emitterSet.ts'
import { STEP } from './stepLayout.ts'
import { shareInto } from './qualityShare.ts'
import { ringOf } from './poolStep.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { WorldClock } from '../../../session/world/frames/worldClock.ts'
import { IDENTITY } from './drawScope.fixture.ts'

/** A share of each level but `max`'s. */
const SHARE = { smooth: 0.25, balanced: 0.5, fine: 0 }

/** The births a pool of `spec` at the effects level `effects` takes over a second of images, seen
 *  by a view where `seen`; and the errors told. */
async function birthsOver(spec: Partial<ParticleEmitterSpec>, effects: QualityLevel, seen = false) {
  const gpu = fakeDevice(),
    told: string[] = [],
    step = createWebgpuParticles(gpu.device, (error) => told.push(String(error)))
  const { pool } = new ParticleEmitter({ capacity: 1000, rate: 100, lifetime: 9, ...spec })
  pool.effects = effects
  const view = {
    viewProj: IDENTITY,
    eye: [0, 0, 0],
    gate: NO_GATE,
  }
  let total = 0
  // Twenty images of a twentieth of a second: an image steps a fifteenth at the most.
  for (let i = 0; i < 24; i++, await tick()) {
    if (i >= 4) pool.advance(0.05)
    const writes = gpu.writes.length
    step.run([pool], gpu.device.createCommandEncoder(), seen ? { ...view, time: i } : undefined)
    const steps = gpu.writes.slice(writes).filter(({ buffer }) => buffer.label.endsWith(' steps'))
    for (const write of steps) {
      const bytes = writtenBytes(write),
        words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
      const last = words.subarray(words.length - Math.ceil(STEP.words / 64) * 64)
      total = last[STEP.at.born] + last[STEP.at.count]
    }
  }
  return { total, told, pool }
}

test("a pool spawns its share of the rate at the world's effects level, seen or not, all of it by default", async () => {
  for (const seen of [false, true]) {
    const at = async (effects: QualityLevel, spec: Partial<ParticleEmitterSpec> = {}) =>
      (await birthsOver({ qualityShare: SHARE, ...spec }, effects, seen)).total
    assert.deepEqual(
      [await at('smooth'), await at('balanced'), await at('fine'), await at('max')],
      [25, 50, 0, 100],
      `seen: ${seen}`,
    )
    assert.equal(await at('smooth', { qualityShare: undefined }), 100, 'all of it by default')
  }
})

test("a burst spawns its share at the world's effects level, rounded down, one at least", () => {
  const emitter = new ParticleEmitter({ capacity: 100, qualityShare: SHARE }),
    { pool } = emitter
  const burst = (effects: QualityLevel, count: number) => {
    pool.effects = effects
    pool.staged = 0
    emitter.burst(count)
    return pool.staged
  }
  assert.deepEqual(
    [burst('smooth', 10), burst('balanced', 9), burst('smooth', 1), burst('fine', 5)],
    [2, 4, 1, 1],
  )
  assert.deepEqual([burst('max', 10), burst('smooth', 0)], [10, 0], 'all of it; none asked, none')
  assert.equal(pool.dropped, 0, 'what its share leaves out is not dropped')
  pool.respawn({ ...pool.spawn, qualityShare: { smooth: Number.NaN } }, false)
  assert.equal(burst('smooth', 10), 10, 'a wrong share, refused at the image, scales nothing')
})

test('culled it spawns nothing whatever its share; a wrong share spawns nothing', () => {
  const { pool } = new ParticleEmitter({ capacity: 8, qualityShare: SHARE }),
    ring = ringOf(pool)
  const share = () => (shareInto(ring, pool), ring.share)
  pool.effects = 'balanced'
  assert.equal(share(), 0.5)
  pool.culled = true
  assert.equal(share(), 0)
  pool.culled = false
  pool.respawn({ ...pool.spawn, qualityShare: { balanced: Number.NaN } }, false)
  assert.equal(share(), 0)
})

test('the rate’s share is the one the emitter was made or updated with, not one written into its record after', () => {
  const shares = { balanced: 0.5 }
  const emitter = new ParticleEmitter({ capacity: 8, qualityShare: shares }),
    { pool } = emitter,
    ring = ringOf(pool)
  const share = () => (shareInto(ring, pool), ring.share)
  pool.effects = 'balanced'
  assert.equal(share(), 0.5)
  shares.balanced = 0.25
  assert.equal(share(), 0.5, 'written into, no update')
  emitter.update({ qualityShare: shares })
  assert.equal(share(), 0.25, 'given again by an update')
})

test('a wrong share refuses its pool by name, told once, as the device refuses one past its binding', async () => {
  for (const qualityShare of [{ smooth: -1 }, { low: 1 }, { max: Infinity }, { fine: '1' }]) {
    const { told, pool, total } = await birthsOver({ qualityShare } as never, 'max')
    assert.deepEqual([told.length, pool.refused, total], [1, true, 0], JSON.stringify(qualityShare))
    assert.match(told[0], /^Error: PARTICLE_QUALITY/)
  }
  assert.equal((await birthsOver({ qualityShare: { max: 0 } }, 'max')).told.length, 0, 'none: 0')
})

test('the world sets the effects level at its frames on each pool that spawns a share by it', () => {
  const hooks: ((frame: BeforeFrameInfo) => void)[] = [],
    pools: ParticlePool[] = []
  let level: QualityLevel = 'fine',
    reads = 0
  const { handle: set, life } = createParticleSet(pools, {
    quality: { get: (group) => (reads++, group === 'effects' ? level : 'max') },
    clock: new WorldClock(() => 0),
    beforeFrame: (hook) => (hooks.push(hook), () => {}),
    onFrame: () => () => {},
    invalidate: () => {},
    release() {},
  })
  life.start()
  set.add({ capacity: 8, qualityShare: SHARE })
  set.add({ capacity: 8 })
  const frame = () => {
    for (const hook of hooks) hook({ delta: 0.01 } as BeforeFrameInfo)
    return pools.map((pool) => pool.effects)
  }
  assert.deepEqual(frame(), ['fine', 'max'])
  level = 'smooth'
  assert.deepEqual([frame(), reads], [['smooth', 'max'], 2], 'read for the pool with a share alone')
})
