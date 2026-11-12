// The live particles a page counts (`ParticleHandle.alive`, `gpu/poolCount.ts`): a counted pool is
// counted by its last step of the image as it steps, into its word, no dispatch of its own, the
// words cleared ahead of the pass and copied for the processor after it, read once the image is
// submitted; a pool nobody counts costs nothing; a count taken before a restart is dropped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { ParticleEmitter } from '../../../sdk-core/src/fluids/emitter.ts'
import type { ParticlePool } from '../../../sdk-core/src/fluids/particles.ts'
import { createWebgpuParticles } from './gpu/webgpuParticles.ts'
import { STEP } from './gpu/stepLayout.ts'
import { NO_TALLY } from './gpu/stateWgsl.ts'
import { createParticleSet } from './emitterSet.ts'
import { PARTICLES_PASS } from '../diagnostic/time/stage/passLabels.ts'
import { WorldClock } from '../session/world/frames/worldClock.ts'

/** Two pools stepping on the fake device, the first counted, their pipelines landed. */
async function counting() {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const pools = [0, 1].map((seed) => new ParticleEmitter({ capacity: 64, rate: 60, seed }).pool)
  pools[0].counted = true
  const frame = () => {
    for (const pool of pools) pool.advance(1 / 60)
    const [commands, passes] = [gpu.commands.length, gpu.computePasses.length]
    const dispatches = particles.run(pools, gpu.device.createCommandEncoder())
    const entries = gpu.computePasses
      .slice(passes)
      .flatMap(({ commands: taken }) =>
        taken.flatMap(([name, [x]]) =>
          name === 'setPipeline' ? [(x as { entryPoint: string }).entryPoint] : [],
        ),
      )
    const windows = gpu.computePasses
      .slice(passes)
      .flatMap(({ commands: taken }) => taken)
      .filter(([name]) => name === 'dispatchWorkgroupsIndirect').length
    return { commands: gpu.commands.slice(commands), entries, dispatches, windows }
  }
  for (let i = 0; i < 4; i++, await tick()) frame()
  return { gpu, particles, pools, frame }
}

/** The staging buffer the counts are copied into, its words as the GPU would leave them. */
const stagingOf = (gpu: ReturnType<typeof fakeDevice>) =>
  gpu.buffers.find(({ usage, label }) => usage & 1 && label?.endsWith('counts'))!

/** The words of the last image's steps: its round's sets' heads, then each pool's entry. */
const entriesOf = (gpu: ReturnType<typeof fakeDevice>) => {
  const steps = gpu.writes.filter(({ buffer }) => buffer.label.endsWith(' steps')).at(-1)!
  return new Uint32Array(writtenBytes(steps).slice().buffer).subarray(STEP.words)
}

test('WebGPU: a counted pool is counted by its step, its words cleared ahead and copied after the pass', async () => {
  const { gpu, frame } = await counting()
  const { commands, entries, dispatches, windows } = frame()
  assert.deepEqual(
    commands.filter((name) => name !== 'finish'),
    ['clear', `compute ${PARTICLES_PASS}`, 'copy'],
  )
  assert.deepEqual(
    [dispatches, windows],
    [4, 1],
    'the two pools’ plan, windows, births and bound, no count of its own',
  )
  assert.deepEqual(entries, ['plan', 'main', 'emit', 'bound'], 'no count after the steps')
  const words = entriesOf(gpu)
  assert.deepEqual(
    [words[STEP.at.tally], words[STEP.words + STEP.at.tally]],
    [0, NO_TALLY],
    'the counted pool’s word, its first; the other tallies nothing',
  )
})

test('WebGPU: two counted pools have a word each, in their own steps’ words', async () => {
  const { gpu, pools, frame } = await counting()
  pools[1].counted = true
  assert.deepEqual(frame().entries, ['plan', 'main', 'emit', 'bound'])
  const words = entriesOf(gpu)
  assert.deepEqual([words[STEP.at.tally], words[STEP.words + STEP.at.tally]], [0, 1])
})

test('WebGPU: the count comes back once the image is submitted; one taken before a restart is dropped', async () => {
  const { gpu, particles, pools, frame } = await counting()
  frame()
  new Uint32Array(stagingOf(gpu).data.buffer)[0] = 42
  particles.submitted()
  for (let i = 0; i < 3; i++) await tick()
  assert.deepEqual(
    pools.map(({ alive }) => alive),
    [42, 0],
    'read back; the other counts nothing',
  )
  frame()
  new Uint32Array(stagingOf(gpu).data.buffer)[0] = 7
  pools[0].restart()
  particles.submitted()
  for (let i = 0; i < 3; i++) await tick()
  assert.equal(pools[0].alive, 42, 'a count of before the restart is no one’s')
  frame()
  assert.equal(pools[0].alive, 0, 'its window emptied: none alive')
})

/** A counted burst of ten particles living a tenth of a second on the fake device, its programs
 *  landed and its first count asked; `frame()` steps an image, `staged(n)` writes `n` as every
 *  staging buffer's first count, what the GPU would leave there. */
async function burst() {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const emitter = new ParticleEmitter({ capacity: 64, lifetime: 0.1 }),
    { pool } = emitter
  pool.counted = true
  emitter.burst(10)
  const frame = () => {
    pool.advance(1 / 60)
    particles.run([pool], gpu.device.createCommandEncoder())
  }
  for (let i = 0; i < 4; i++, await tick()) frame()
  const staged = (n: number) => {
    for (const staging of gpu.buffers.filter(
      ({ usage, label }) => usage & 1 && label?.endsWith('counts'),
    ))
      new Uint32Array(staging.data.buffer)[0] = n
  }
  return { gpu, particles, emitter, pool, frame, staged }
}

test('WebGPU: a count taken before time skipped ahead emptied the window is no one’s', async () => {
  const { particles, emitter, pool, frame, staged } = await burst()
  staged(42)
  pool.counted = false
  emitter.advance(30)
  frame()
  particles.submitted()
  for (let i = 0; i < 3; i++) await tick()
  assert.equal(pool.alive, 0, 'emptied: none alive')
})

test('WebGPU: a pool whose particles all died in images it could not count counts none', async () => {
  const { gpu, particles, pool, frame, staged } = await burst()
  const copies = () => gpu.commands.filter((name) => name === 'copy').length
  // Every readback in flight, counting the particles alive, none landing yet: the images after
  // them count nothing, their particles dying.
  for (let i = 0; i < 3; i++) {
    frame()
    particles.submitted()
  }
  const counted = copies()
  staged(42)
  for (let i = 0; i < 12; i++) frame()
  assert.deepEqual([pool.moving, copies()], [false, counted], 'every particle dead, uncounted')
  for (let i = 0; i < 3; i++) await tick()
  assert.equal(pool.alive, 0, 'none alive, whatever the counts of before')
})

test('WebGPU: an effect made past its culling distance is culled before its first step', async () => {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const near = new ParticleEmitter({ capacity: 8, rate: 60 }).pool,
    far = new ParticleEmitter({ capacity: 8, rate: 60, cull: { distance: 10 } }).pool
  const seen = {
    viewProj: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    eye: [0, 0, 50],
    time: 0,
  }
  for (let i = 0; i < 3; i++, await tick())
    particles.run([near], gpu.device.createCommandEncoder(), seen)
  near.advance(1 / 60)
  far.advance(1 / 60)
  assert.equal(
    particles.run([near, far], gpu.device.createCommandEncoder(), seen),
    4,
    'the near one alone: its plan, window, births and bound',
  )
  assert.deepEqual([far.culled, far.moving], [true, false])
})

test('WebGPU: a count in flight is read back whatever the images without a count did meanwhile', async () => {
  const { gpu, particles, pools, frame } = await counting()
  frame()
  new Uint32Array(stagingOf(gpu).data.buffer)[0] = 42
  pools[0].counted = false
  for (let i = 0; i < 5; i++) frame()
  particles.submitted()
  for (let i = 0; i < 3; i++) await tick()
  assert.equal(pools[0].alive, 42)
})

test('a pool nobody counts costs no clear and no copy', async () => {
  const { pools, frame } = await counting()
  pools[0].counted = false
  const { commands, entries } = frame()
  assert.deepEqual(entries, ['plan', 'main', 'emit', 'bound'])
  assert.deepEqual(
    commands.filter((name) => name !== 'finish'),
    [`compute ${PARTICLES_PASS}`],
  )
})

test('reading a handle’s live particles counts its pool from then on', () => {
  const pools: ParticlePool[] = []
  const set = createParticleSet(pools, {
    quality: { get: () => 'max' },
    clock: new WorldClock(() => 0),
    beforeFrame: () => () => {},
    onFrame: () => () => {},
    invalidate: () => {},
  })
  const handle = set.add({ capacity: 8 })
  assert.equal(pools[0].counted, false)
  pools[0].alive = 5
  assert.deepEqual([handle.alive, pools[0].counted], [5, true])
})
