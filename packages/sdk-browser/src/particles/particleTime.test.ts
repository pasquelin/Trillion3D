// An effect's clock on the WebGPU step and the handle (`emitterSet.ts`): a warm-up's steps encoded
// round after round in the image's one pass, each round its arena's plan, windows, births and
// bound, their words in one write; a restart, or time skipped ahead, empties the pool's window by
// the queue; a paused pool is drawn and holds the image; the handle's advance and restart ask the
// next image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { ParticleEmitter, type ParticleEmitterSpec } from '../../../sdk-core/src/fluids/emitter.ts'
import type { ParticlePool } from '../../../sdk-core/src/fluids/particles.ts'
import { createWebgpuParticles } from './gpu/webgpuParticles.ts'
import { PARTICLES_PASS } from '../diagnostic/time/stage/passLabels.ts'
import { anyDrawn } from './drawOrder.ts'
import { anyMoving } from './gpu/poolStates.ts'
import { createParticleSet } from './emitterSet.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { WorldClock } from '../session/world/frames/worldClock.ts'

/** A stepper on the fake device, its pipelines landed; `frame` steps `pools`, returning the
 *  dispatches, the buffers the queue wrote by label, and the pass's log. */
async function stepper() {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const frame = (pools: ParticlePool[]) => {
    const [writes, passes] = [gpu.writes.length, gpu.computePasses.length]
    const dispatches = particles.run(pools, gpu.device.createCommandEncoder())
    const log = gpu.computePasses
      .slice(passes)
      .flatMap(({ commands }) =>
        commands.flatMap(([name, [x]]) =>
          name === 'setPipeline'
            ? [(x as { entryPoint: string }).entryPoint]
            : name.startsWith('dispatch')
              ? ['•']
              : [],
        ),
      )
    const labels = gpu.writes
      .slice(writes)
      .map(({ buffer }) => buffer.label.replace(`${PARTICLES_PASS} `, ''))
    // The dynamic offset each group is set at: its step's slot.
    const offsets = gpu.computePasses
      .slice(passes)
      .flatMap(({ commands }) =>
        commands.flatMap(([name, args]) =>
          name === 'setBindGroup' ? [(args[2] as number[])[0]] : [],
        ),
      )
    return { dispatches, labels, log, offsets, writes: gpu.writes.slice(writes) }
  }
  const warm = async (pools: ParticlePool[]) => {
    for (let i = 0; i < 3; i++, await tick()) frame(pools)
  }
  return { gpu, frame, warm }
}

const emitterOf = (spec: Partial<ParticleEmitterSpec>) =>
  new ParticleEmitter({ capacity: 256, rate: 30, lifetime: 1, seed: 3, ...spec })

test('WebGPU: a warm-up’s steps go round after round in the image’s pass, their words one write', async () => {
  const { frame, warm } = await stepper()
  const late = emitterOf({}).pool,
    early = emitterOf({ warmup: 0.2 }).pool
  await warm([late])
  late.birth(1)
  late.advance(1 / 60)
  const { dispatches, labels, log, offsets } = frame([late, early])
  // The image's step of the one, three steps of a fifteenth for the other's warm-up: the first
  // round both, the next two the warm-up alone — each round one dispatch a kind, whatever its pools.
  const round = ['plan', '•', 'main', '•', 'emit', '•', 'bound', '•']
  assert.deepEqual(log, [...round, ...round, ...round])
  assert.equal(dispatches, 12)
  assert.deepEqual(
    offsets,
    [0, 256, 256, 256, 768, 1024, 1024, 1024, 1280, 1536, 1536, 1536],
    'each round its sets’ heads, then its entries from their first',
  )
  assert.deepEqual(
    labels,
    ['arena state', 'arena dispatches', 'arena params', 'steps'],
    'its window emptied and its modules written once, then every step’s words at once',
  )
  assert.equal(early.ahead, 0)
})

test('WebGPU: a restart, and time skipped ahead, empty the pool’s window by the queue', async () => {
  const { frame, warm } = await stepper()
  const { pool } = emitterOf({}),
    emitter = emitterOf({})
  pool.advance(0.1)
  await warm([pool, emitter.pool])
  pool.restart()
  pool.liveFor = 0
  const restarted = frame([pool, emitter.pool])
  assert.deepEqual(restarted.labels.slice(0, 2), ['arena state', 'arena dispatches'])
  assert.deepEqual(
    [...new Uint32Array(writtenBytes(restarted.writes[0]).slice().buffer)],
    [4, 0, 0, 0, 0, 0, 0, 0],
    'a disc’s vertices, no instance, from slot 0',
  )
  emitter.advance(30)
  assert.deepEqual(frame([pool, emitter.pool]).labels, ['arena state', 'arena dispatches', 'steps'])
})

test('a paused pool is drawn as it stands and lets the image be held', () => {
  const emitter = emitterOf({ rate: 0 })
  emitter.burst(1)
  emitter.update({ paused: true })
  assert.deepEqual([anyDrawn([emitter.pool]), anyMoving([emitter.pool])], [true, false])
  emitter.advance(0.5)
  assert.equal(anyMoving([emitter.pool]), true, 'an advance moves it')
})

test('the doc’s follow-an-actor line places the emitter at its actor: a vector, or any array of numbers', () => {
  const pools: ParticlePool[] = []
  const set = createParticleSet(pools, {
    quality: { get: () => 'max' },
    clock: new WorldClock(() => 0),
    beforeFrame: () => () => {},
    onFrame: () => () => {},
    invalidate: () => {},
  })
  const fire = set.add({ capacity: 8, rate: 120 })
  const [pool] = pools
  const actor = new Object3D()
  actor.position.set(3, 4, 5)
  actor.quaternion.set(0, 0, Math.SQRT1_2, Math.SQRT1_2)
  fire.update({ origin: actor.position }) // follows its actor, every image, no new pool
  assert.deepEqual([...pool.origin], [3, 4, 5])
  fire.update({ origin: Float32Array.of(1, 2, 3), orientation: actor.quaternion })
  assert.deepEqual(
    [[...pool.origin], [...pool.orientation]],
    [
      [1, 2, 3],
      [0, 0, Math.SQRT1_2, Math.SQRT1_2],
    ],
  )
  fire.update({ rate: 20 })
  assert.deepEqual([...pool.origin], [1, 2, 3], 'another field leaves the place as it is')
  for (const origin of [{ x: 1, y: Number.NaN, z: 0 }, Float64Array.of(1, 2), { x: 1, y: 2 }])
    assert.throws(() => fire.update({ origin: origin as never }), /^Error: PARTICLE_PLACE/)
  assert.deepEqual([...pool.origin], [1, 2, 3], 'a refused place changes nothing')
})

test('the handle’s advance and restart ask the next image; a second dispose does nothing more', () => {
  const pools: ParticlePool[] = []
  let asked = 0
  const set = createParticleSet(pools, {
    quality: { get: () => 'max' },
    clock: new WorldClock(() => 0),
    beforeFrame: () => () => {},
    onFrame: () => () => {},
    invalidate: () => asked++,
  })
  const handle = set.add({ capacity: 8, warmup: 1 })
  const [pool] = pools
  asked = 0
  handle.advance(0.5)
  handle.restart()
  assert.deepEqual([asked, pool.ahead, pool.restarts], [2, 1, 1], 'its warm-up asked again')
  assert.throws(() => handle.advance(-1), /^Error: PARTICLE_TIME/)
  handle.dispose()
  handle.dispose()
  assert.deepEqual(pools, [])
})
