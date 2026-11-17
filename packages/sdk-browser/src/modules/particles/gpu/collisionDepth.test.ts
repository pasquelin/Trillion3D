// The scene's depth a colliding pool steps against (`webgpuParticles.ts`, `depthGroup`): its
// pipelines read it from a second group; it waits — its time kept — for an image with a
// depth; its steps bind the image's depth, made once a view, beside its set's sights — its clip
// matrix and inverse from the pool's frame (`SIGHT`); a pool that does not collide binds nothing
// more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { ParticleEmitter } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { createWebgpuParticles, type SeenView } from './webgpuParticles.ts'
import { SIGHT, STEP } from './stepLayout.ts'
import { poolClip } from '../drawWords.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'

const viewProj = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0]
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9

/** A colliding pool and a free one stepping on the fake device, their pipelines landed. */
async function colliding() {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const emitters = [{}, undefined].map(
    (collision) => new ParticleEmitter({ capacity: 64, rate: 60, collision, origin: [1, 2, 3] }),
  )
  const pools = emitters.map(({ pool }) => pool)
  const frame = (seen?: SeenView) => {
    for (const pool of pools) pool.advance(1 / 60)
    const passes = gpu.computePasses.length
    const dispatches = particles.run(pools, gpu.device.createCommandEncoder(), seen)
    const groups = gpu.computePasses
      .slice(passes)
      .flatMap(({ commands }) => commands)
      .filter(([name, [at]]) => name === 'setBindGroup' && at === 1)
      .map(([, [, group]]) => group)
    return { dispatches, groups }
  }
  for (let i = 0; i < 4; i++, await tick()) frame()
  return { gpu, pools, frame }
}

test('WebGPU: a colliding pool’s pipelines read the scene’s depth from a second group', async () => {
  const { gpu } = await colliding()
  const depth = gpu.bindGroupLayouts.find(({ entries }) =>
    [...entries].some((entry) => entry.texture?.sampleType === 'depth'),
  )
  assert.ok(depth, 'a layout of one depth texture')
  const second = gpu.pipelineLayouts.flatMap(({ bindGroupLayouts }) =>
    [...bindGroupLayouts].slice(1),
  )
  assert.deepEqual(second, [depth, depth], 'the colliding main and emit, no other')
})

test('WebGPU: a colliding pool waits for an image with a depth, its time kept', async () => {
  const { pools, frame } = await colliding()
  assert.equal(frame().dispatches, 4, 'the free pool alone: no image, no depth')
  assert.equal(
    frame({ viewProj, eye: [0, 0, 0], time: 0, gate: NO_GATE }).dispatches,
    4,
    'an image without depth',
  )
  assert.ok(near(pools[0].pending, 6 / 60), 'its time waits')
  const depth = {} as GPUTextureView
  assert.equal(
    frame({ viewProj, eye: [0, 0, 0], time: 0, depth, gate: NO_GATE }).dispatches,
    4,
    'a depth without the size the image is drawn in',
  )
  const { dispatches, groups } = frame({
    viewProj,
    eye: [0, 0, 0],
    time: 0,
    depth,
    drawn: [8, 4],
    gate: NO_GATE,
  })
  assert.equal(pools[0].pending, 0, 'taken at the first image with a depth, as a stalled frame’s')
  assert.equal(dispatches, 6, 'both pools step: one plan, a window and births each set, one bound')
  assert.equal(groups.length, 2, 'the colliding set alone binds a second group: window and births')
  assert.equal(frame().dispatches, 4, 'an image without one after it: the last depth is not kept')
})

test('WebGPU: the depth’s group is made once a view; its steps carry the clip from the pool’s frame', async () => {
  const { gpu, pools, frame } = await colliding()
  const depth = {} as GPUTextureView,
    seen = { viewProj, eye: [0, 0, 0], time: 0, depth, drawn: [8, 4], gate: NO_GATE }
  const made = () => gpu.bindGroups.filter(({ entries }) => [...entries][0]?.resource === depth)
  const [first] = frame(seen).groups
  const [again] = frame(seen).groups
  assert.equal(made().length, 1)
  assert.equal(first, again)
  assert.equal(made()[0], first)
  const other = {} as GPUTextureView
  const [next] = frame({ ...seen, depth: other }).groups
  assert.notEqual(next, first, 'another view, another group')
  // The round's sets' heads, the free pool's entry — its set seen first —, the colliding one's, then
  // the colliding set's sights.
  const steps = gpu.writes.filter(({ buffer }) => buffer.label.endsWith(' steps')).at(-1)!
  const words = new Float32Array(writtenBytes(steps).slice().buffer)
  const sight = words.subarray(3 * STEP.words),
    entry = words.subarray(2 * STEP.words)
  const { clip, unclip } = poolClip(pools[0], viewProj)
  assert.equal(words.length, 4 * STEP.words, 'four slots: heads, two entries, a sight')
  assert.deepEqual(sight.subarray(SIGHT.at.clip, SIGHT.at.clip + 16), Float32Array.from(clip))
  assert.deepEqual(sight.subarray(SIGHT.at.unclip, SIGHT.at.unclip + 16), Float32Array.from(unclip))
  assert.deepEqual(
    [entry[STEP.at.drawnWidth], entry[STEP.at.drawnHeight]],
    [8, 4],
    'its drawn size',
  )
})
