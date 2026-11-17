// What a pool holds on the device while it does not step (`webgpuParticles.ts`): its modules
// brought to the page's last change at every image, stepped or not; no state where the view culls
// it from its birth, and its state given back where the view culls it to clear; one empty word for
// every binding with nothing to bind, given back with the step; a mesh shape's triangles in rows
// of its arena's tables, given back once the shape is another.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { createWebgpuParticles, type SeenView } from './webgpuParticles.ts'
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { STEP } from './stepLayout.ts'
import { CURVE_ROWS } from './curveTable.ts'
import { lastEntries } from '../batched/batchedWorld.fixture.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const TRIANGLE = [0, 0, 0, 1, 0, 0, 0, 1, 0]

/** The fake device's step, and `frame(pools, seen)`: the world's frame of each pool, then its image
 *  seen from `seen` where given; returns the labels of the buffers the queue wrote. `states` are the
 *  draw words of each state made, one a state. */
function stepper() {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const frame = (pools: ParticlePool[], seen?: SeenView) => {
    for (const pool of pools) pool.advance(1 / 60)
    const from = gpu.writes.length
    particles.run(pools, gpu.device.createCommandEncoder(), seen)
    return gpu.writes
      .slice(from)
      .map(({ buffer }) => buffer.label.replace(`${PARTICLES_PASS} `, ''))
  }
  const states = () => gpu.buffers.filter(({ label }) => label?.endsWith(' draw'))
  return { gpu, particles, frame, states }
}

const emitterOf = (spec: Partial<ParticleEmitterSpec> = {}) =>
  new ParticleEmitter({ capacity: 8, rate: 60, lifetime: 2, ...spec })

test('a look changed while its pool does not step is written at the next image all the same', async () => {
  const { frame } = stepper()
  for (const still of [{ paused: true }, { cull: { distance: 1, reaction: 'pause' } }] as const) {
    const emitter = emitterOf()
    for (let i = 0; i < 3; i++, await tick()) frame([emitter.pool])
    emitter.update(still)
    emitter.pool.culled = 'cull' in still
    assert.equal(emitter.pool.moving, false, 'its clock stands')
    emitter.update({ sizeOverLife: [{ at: 0, value: 2 }] })
    assert.deepEqual(frame([emitter.pool]), ['arena tables', 'arena params'], JSON.stringify(still))
    assert.deepEqual(frame([emitter.pool]), [], 'once')
  }
})

test('a pool the view culls from its birth holds no state; culled to clear, it gives its state back', async () => {
  const { gpu, frame, states } = stepper()
  const near = emitterOf().pool,
    far = emitterOf({ origin: [0, 0, -50], cull: { distance: 10 } })
  const seen = { viewProj: IDENTITY, eye: [0, 0, 0], time: 0, gate: NO_GATE }
  for (let i = 0; i < 3; i++, await tick()) frame([near, far.pool], seen)
  far.burst(3)
  frame([near, far.pool], seen)
  assert.equal(states().length, 1, 'the near one’s alone')
  assert.deepEqual([far.pool.culled, far.pool.moving, far.pool.staged], [true, false, 0])
  // Seen within its distance: made, stepped; then culled to clear again: its state given back.
  for (let i = 0; i < 3; i++, await tick()) frame([near, far.pool], { ...seen, eye: [0, 0, -45] })
  const made = states()[1]
  assert.ok(made && far.pool.liveFor > 0, 'woken, it steps')
  frame([near, far.pool], seen)
  destroyRetired(gpu.device)
  assert.ok(gpu.destroyed.includes(made), 'its state given back, retired with the image')
  assert.deepEqual([far.pool.alive, far.pool.moving], [0, false])
  // Culled asleep, it keeps its state: its particles live out.
  const asleep = emitterOf({ origin: [0, 0, -50], cull: { distance: 60, reaction: 'asleep' } })
  for (let i = 0; i < 3; i++, await tick()) frame([asleep.pool], seen)
  const kept = states().at(-1)!
  frame([asleep.pool], { ...seen, eye: [0, 0, 50] })
  assert.ok(asleep.pool.culled && !gpu.destroyed.includes(kept), 'asleep: held')
})

test('one empty word for the draw, given back with it', async () => {
  const { gpu, particles, frame } = stepper()
  const pool = emitterOf().pool
  for (let i = 0; i < 3; i++, await tick()) frame([pool])
  const view = {} as GPUTextureView
  particles.draw([pool], {
    encoder: gpu.device.createCommandEncoder(),
    target: view,
    depth: view,
    size: [8, 8],
    viewProj: IDENTITY,
    world: IDENTITY,
    eye: [0, 0, 1],
    gate: NO_GATE,
  })
  const empty = gpu.buffers.filter(({ label }) => label?.endsWith(' empty'))
  assert.equal(empty.length, 1)
  particles.dispose()
  destroyRetired(gpu.device)
  assert.ok(gpu.destroyed.includes(empty[0]))
})

/** The first row of its mesh shape's triangles among its arena's tables, `entry`'s of the last
 *  image's steps, the entries after their round's sets' heads: 0 for none. */
const meshRow = (gpu: ReturnType<typeof fakeDevice>, entry: number) =>
  lastEntries(gpu)[entry * STEP.words + STEP.at.mesh]

test('a mesh shape’s triangles take rows of its arena’s tables, given back once the shape is another', async () => {
  const { gpu, frame } = stepper()
  const curved = { speedOverLife: [{ at: 1, value: 0 }] }
  const emitter = emitterOf({ ...curved, shape: { kind: 'mesh', positions: TRIANGLE } })
  for (let i = 0; i < 3; i++, await tick()) frame([emitter.pool])
  assert.equal(meshRow(gpu, 0), CURVE_ROWS, 'its triangles after its curves')
  emitter.update({ shape: { kind: 'sphere' } })
  for (let i = 0; i < 3; i++, await tick()) frame([emitter.pool])
  assert.equal(meshRow(gpu, 0), 0, 'none read')
  const next = emitterOf({ seed: 5, shape: { kind: 'mesh', positions: TRIANGLE } })
  for (let i = 0; i < 3; i++, await tick()) frame([emitter.pool, next.pool])
  assert.equal(meshRow(gpu, 1), CURVE_ROWS, 'the rows given back, the next mesh’s')
})
