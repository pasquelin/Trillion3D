// Where a world-space emitter's births of an image spread from, and the velocity they inherit
// (`ParticlePool.stood`, `stepWords.ts`), as the world steps its pools: the place it stood at the
// world's previous frame, kept at every frame whether the pool stepped or not, and the velocity
// over that frame's seconds — the pool stepped by the real step on the fake device, which plans
// a pool's steps only while it moves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { STEP } from './stepLayout.ts'
import { stepUntil } from '../../../../../../tests/kit/turns.ts'

const FRAME = 1 / 60

/** An emitter at the origin, still newborns that inherit its whole velocity, stepped by the fake
 *  device's step: `frame(seconds, move)` is a world's frame — the pool's hook advancing it, then
 *  the page's hook moving it by `move` — and its image; it returns the image's first step's words
 *  (`stood`, `stands`, `inherit`, `dt`), none where the pool did not step. */
async function world(spec: Partial<ParticleEmitterSpec> = {}) {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const emitter = new ParticleEmitter({
    capacity: 256,
    lifetime: 0.1,
    speed: 0,
    inheritVelocity: 1,
    ...spec,
  })
  const { pool } = emitter
  const frame = (seconds = FRAME, move = 0) => {
    pool.advance(seconds)
    if (move) emitter.update({ origin: [pool.origin[0] + move, 0, 0] })
    const from = gpu.writes.length
    particles.run([pool], gpu.device.createCommandEncoder())
    const write = gpu.writes.slice(from).find(({ buffer }) => buffer.label.endsWith(' steps'))
    if (!write) return undefined
    // Its first step's entry, after its round's sets' heads.
    const floats = new Float32Array(writtenBytes(write).slice().buffer).subarray(STEP.words)
    const x = (field: 'stood' | 'stands' | 'inherit') => floats[STEP.at[field]]
    return { stood: x('stood'), stands: x('stands'), inherit: x('inherit'), dt: floats[STEP.at.dt] }
  }
  // A first burst, stepped once the programs land, lived out (a second at most: a rate spawns on).
  emitter.burst(10)
  await stepUntil(frame, 8, tick)
  for (let i = 0; i < 60 && pool.moving; i++) frame()
  return { emitter, pool, frame }
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(b))

test('a burst after the world idled, its emitter moved meanwhile, is born where it stands, inheriting nothing', async () => {
  const { emitter, frame } = await world()
  // Two seconds the world draws nothing; the page moves the emitter, then bursts.
  emitter.update({ origin: [50, 0, 0] })
  emitter.burst(10)
  // The frame after the pause spans one interval, as the world's frames take it.
  const step = frame()!
  assert.deepEqual([step.stood, step.stands, step.inherit], [50, 50, 0])
})

test('an emitter moved while its pool stood idle, the world drawing, spreads one frame’s way', async () => {
  const { emitter, frame } = await world()
  for (let i = 0; i < 30; i++) assert.equal(frame(FRAME, 1), undefined, 'idle: no step')
  emitter.burst(10)
  const step = frame(FRAME, 1)!
  assert.deepEqual([step.stood, step.stands], [30, 31])
  assert.ok(near(step.inherit, 60), `a metre a sixtieth: ${step.inherit}`)
})

test('paused, inactive or asleep while it moves, an emitter spreads one frame’s way once it spawns again', async () => {
  const asleep = { rate: 60, cull: { distance: 10, reaction: 'asleep' } } as const
  for (const [still, wake] of [
    [{ rate: 60, paused: true }, (emitter) => emitter.update({ paused: false })],
    [{ rate: 60, active: false }, (emitter) => emitter.update({ active: true })],
    // The view culls it asleep, then sees it again (`poolCull.ts`).
    [asleep, (emitter) => (emitter.pool.culled = false)],
  ] as const satisfies readonly (readonly [object, (emitter: ParticleEmitter) => void])[]) {
    const { emitter, frame } = await world()
    emitter.update(still)
    emitter.pool.culled = still === asleep
    for (let i = 0; i < 30; i++) frame(FRAME, 1)
    wake(emitter)
    const step = frame(FRAME, 1)!
    assert.deepEqual([step.stood, step.stands], [30, 31], JSON.stringify(still))
  }
})

test('after a stalled frame the inherited velocity is the way over the frame’s seconds, not over its clamped step', async () => {
  const { emitter, frame } = await world({ rate: 60, lifetime: 1 })
  for (let i = 0; i < 5; i++) frame(FRAME, 10 * FRAME)
  emitter.burst(1)
  // Half a second stalled: 5 m at 10 m/s, its step clamped to a fifteenth.
  const step = frame(0.5, 5)!
  assert.ok(near(step.dt, 1 / 15), `${step.dt}`)
  assert.ok(near(step.inherit, 10), `10 m/s, not 75: ${step.inherit}`)
})
