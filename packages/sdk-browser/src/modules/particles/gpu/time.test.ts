// An effect's clock run through the shipped step program on the processor (`stepRun.fixture.ts`):
// a warm-up is the images it stands for, a restart replays the same effect, a time scale is a
// slower world, a pause holds every particle where it stands.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { MAX_STEP } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { stepRun } from './stepRun.fixture.ts'

/** Smoke rising in eddies from a disc, thirty a second. */
const SMOKE: ParticleEmitterSpec = {
  capacity: 128,
  rate: 30,
  lifetime: [1, 2],
  speed: [0.5, 1],
  shape: { kind: 'disc', radius: 0.5 },
  curlNoise: { strength: 2, frequency: 0.5 },
  seed: 5,
}

const run = (spec: Partial<ParticleEmitterSpec> = {}) => {
  const emitter = new ParticleEmitter({ ...SMOKE, ...spec })
  return { emitter, pool: emitter.pool, model: stepRun(emitter.pool) }
}
/** The slots as numbers, rounded off the last float bits. */
const slotsOf = ({ model }: ReturnType<typeof run>) =>
  model.particles.flatMap((p) => [...p.position, ...p.velocity].map((x) => Math.fround(x)))

test('a warm-up of a second is the fifteen images of a fifteenth it stands for, taken in one', () => {
  const warm = run({ warmup: 1 })
  assert.equal(warm.model.step().length, 15, 'fifteen steps in the first image')
  const played = run()
  for (let i = 0; i < 15; i++) {
    played.pool.advance(MAX_STEP)
    played.model.step()
  }
  assert.ok(warm.model.alive().length > 20, `${warm.model.alive().length} alive`)
  assert.deepEqual(slotsOf(warm), slotsOf(played))
})

test('a restart then an advance replays the effect an advance from its start draws', () => {
  const sought = run()
  for (let i = 0; i < 12; i++) {
    sought.pool.advance(1 / 60)
    sought.model.step()
  }
  sought.pool.restart()
  sought.emitter.advance(0.6)
  sought.model.step()
  const fresh = run()
  fresh.emitter.advance(0.6)
  fresh.model.step()
  assert.deepEqual(slotsOf(sought).slice(0, 18 * 8), slotsOf(fresh).slice(0, 18 * 8))
  assert.equal(sought.model.alive().length, fresh.model.alive().length)
})

test('a time scale of a half is a world at half speed; a paused effect holds every particle', () => {
  const slow = run({ timeScale: 0.5 }),
    half = run()
  for (let i = 0; i < 6; i++) {
    slow.pool.advance(1 / 30)
    slow.model.step()
    half.pool.advance(1 / 60)
    half.model.step()
  }
  assert.deepEqual(slotsOf(slow), slotsOf(half))
  slow.emitter.update({ paused: true })
  const held = slotsOf(slow)
  slow.pool.advance(1 / 30)
  assert.deepEqual(slow.model.step(), [], 'no step')
  assert.deepEqual(slotsOf(slow), held)
})
