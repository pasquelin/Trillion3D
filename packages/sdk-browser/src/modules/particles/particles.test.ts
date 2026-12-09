// The CPU half of the WebGPU particle step: the words it hands the GPU for a pool, what it makes
// once and never again, the programs it compiles once a set of modules, and a frame with a pool
// never held. What the GPU does with the words is run from the shipped program elsewhere
// (`gpu/stepRun.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { passCommands, written } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { holdWebgpuFrame, keepWebgpuFrame } from '../../frame/loop/hold.ts'
import { drawFinalImage, settledRt } from '../../frame/loop/hold.fixture.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../sdk-core/src/modules/particles/emitter.ts'
import { createWebgpuParticles } from './gpu/webgpuParticles.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/index.ts'
import { STEP } from './gpu/stepLayout.ts'
import { ARENA_HEAD_BYTES } from './gpu/stateWgsl.ts'
import { PARTICLE_BYTES } from './gpu/arena.ts'

/** Each compute pass `gpu` began: its label and its dispatches, `window` for one the GPU sizes. */
const computePassesOf = (gpu: ReturnType<typeof fakeDevice>) =>
  gpu.computePasses.map((pass) => ({
    label: pass.label,
    dispatches: passCommands([pass], (name, [x]) =>
      name === 'dispatchWorkgroups' ? [x] : name === 'dispatchWorkgroupsIndirect' ? ['window'] : [],
    ),
  }))

const emitterOf = (spec: Partial<ParticleEmitterSpec> = {}) =>
  new ParticleEmitter({ capacity: 1000, seed: 9, ...spec })

/** The labels of the buffers `gpu`'s queue wrote, in order, from write `from`. */
const writtenTo = (gpu: ReturnType<typeof fakeDevice>, from = 0) =>
  gpu.writes.slice(from).map(({ buffer }) => buffer.label.replace(`${PARTICLES_PASS} `, ''))

test('WebGPU: one timed pass; the processor writes the step’s words, never a particle', async () => {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const { pool } = emitterOf()
  pool.birth(3)
  pool.advance(0.01)
  const encoder = gpu.device.createCommandEncoder()
  assert.equal(particles.run([pool], encoder), 0, 'compiling: the pool waits, its births kept')
  await tick()
  assert.equal(particles.run([pool], encoder), 0, 'its set of modules compiles at its first step')
  await tick()
  assert.equal(particles.run([pool], encoder), 4)
  // Its arena's plan of the windows; the live window, sized by the GPU; the births; then the one
  // workgroup that writes the draw's window.
  assert.deepEqual(computePassesOf(gpu), [
    { label: PARTICLES_PASS, dispatches: [1, 'window', 1, 1] },
  ])
  assert.deepEqual(
    writtenTo(gpu),
    ['arena state', 'arena dispatches', 'arena params', 'steps'],
    'its window and its dispatch emptied, its modules once, the image’s steps: no birth record',
  )
  // Its entry, after its round's sets' heads.
  const steps = gpu.writes.find(({ buffer }) => buffer.label.endsWith(' steps'))!
  const words = new Uint8Array(written(steps)).buffer.slice(STEP.words * 4)
  assert.deepEqual(
    [...new Float32Array(words, 0, 4)],
    [0, -GRAVITY_PRESETS.earth, 0, 0.01].map(Math.fround),
  )
  const at = (field: keyof typeof STEP.at) => new Uint32Array(words)[STEP.at[field]]
  assert.deepEqual(
    [at('first'), at('count'), at('capacity'), at('groups'), at('born'), at('seed')],
    [0, 3, 1000, 1, 0, 9],
    'first slot, births, capacity, their workgroups, first birth number, seed',
  )
  assert.equal(particles.run([pool], encoder), 0, 'no birth, no time: no pass')
  const made =
    'its arena’s state, modules, tables, partials and dispatches, its draw words, the steps and the counts, made once'
  const own = gpu.buffers.filter(({ label }) => !label?.endsWith('empty'))
  assert.equal(own.length, 8, made)
  particles.run([], encoder)
  assert.equal(gpu.destroyed.length, 0, 'a pool let go destroys nothing an open image may name')
  destroyRetired(gpu.device)
  assert.equal(
    gpu.destroyed.length,
    6,
    'its draw words and its arena, left by its last pool, given back once the image is submitted',
  )
})

test('WebGPU: an image writes a moving pool’s step alone; its modules again once the page changes them', async () => {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const emitter = emitterOf({ rate: 600, lifetime: 10 })
  const frame = () => {
    emitter.pool.advance(1 / 60)
    const from = gpu.writes.length,
      groups = gpu.bindGroups.length,
      buffers = gpu.buffers.length
    particles.run([emitter.pool], gpu.device.createCommandEncoder())
    return [writtenTo(gpu, from), gpu.bindGroups.length - groups, gpu.buffers.length - buffers]
  }
  for (let i = 0; i < 3; i++, await tick()) frame()
  assert.deepEqual(frame(), [['steps'], 0, 0], 'a step’s words, nothing made')
  emitter.update({ origin: [3, 0, 0] })
  assert.deepEqual(frame(), [['steps'], 0, 0], 'a move is the step’s words')
  emitter.update({ drag: 1 })
  assert.deepEqual(
    frame(),
    [['arena params'], 0, 0],
    'a step module changed: its words, its program compiling',
  )
  await tick()
  assert.deepEqual(frame(), [['steps'], 0, 0], 'its program landed')
  emitter.update({ sizeOverLife: [{ at: 0, value: 1 }] })
  assert.deepEqual(
    frame(),
    [['arena tables', 'arena params', 'steps'], 0, 0],
    'a curve: its rows of its arena’s tables, nothing made',
  )
  emitter.update({ sizeOverLife: [{ at: 0, value: 2 }] })
  assert.deepEqual(frame(), [['arena tables', 'arena params', 'steps'], 0, 0])
})

test('WebGPU: a page changing what the image reads every frame writes the step’s words alone, no module’s', async () => {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const emitter = emitterOf({ rate: 600, lifetime: 10, wind: {}, curlNoise: {} })
  const frame = (patch: Parameters<typeof emitter.update>[0]) => {
    emitter.update(patch)
    emitter.pool.advance(1 / 60)
    const from = gpu.writes.length
    particles.run([emitter.pool], gpu.device.createCommandEncoder())
    return writtenTo(gpu, from)
  }
  for (let i = 0; i < 3; i++, await tick()) frame({})
  const patches = [
    { rate: 300 },
    { active: false },
    { active: true, timeScale: 0.5 },
    { warmup: 1, cull: { distance: 1000 }, qualityShare: { smooth: 0.5 } },
    { acceleration: [0, 1, 0], inheritVelocity: 0.5 },
    { wind: { velocity: [3, 0, 0] }, curlNoise: { pan: [1, 0, 0] } },
    { fade: [1, 1, 1, 0], softness: 0.3, stretch: 0.1 },
    { blend: 'premultiplied', translucencyPass: 'afterMotionBlur', sortPriority: 2 },
    { sortOrderHint: 1, emitterOrder: 3 },
    { origin: [1, 0, 0], orientation: [0, 0, 0, 1] },
  ] as const
  for (const patch of patches) assert.deepEqual(frame(patch), ['steps'], JSON.stringify(patch))
  assert.equal(emitter.pool.revision, 0, 'no module of the GPU changed')
  // What the GPU's words hold does: the wind's resistance, the noise's strength, a lifetime.
  for (const patch of [
    { wind: { resistance: 2 } },
    { curlNoise: { strength: 2 } },
    { lifetime: 5 },
  ] as const)
    assert.deepEqual(frame(patch), ['arena params', 'steps'], JSON.stringify(patch))
})

test('WebGPU: emitters of one set of modules share one program; a module none uses is in no text', async () => {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const pools = [{}, { rate: 5 }, { curlNoise: {} }].map((spec) => emitterOf(spec).pool)
  for (const pool of pools) pool.birth(1)
  for (let i = 0; i < 3; i++, await tick()) particles.run(pools, gpu.device.createCommandEncoder())
  const steps = gpu.computePipelines.filter(({ compute }) => compute.entryPoint === 'main')
  const texts = steps.map(({ compute }) => (compute.module as unknown as { code: string }).code)
  assert.equal(texts.length, 2, 'two sets, two programs, whatever the rate')
  assert.deepEqual(
    texts.map((code) => code.includes('fn curlNoise')),
    [false, true],
  )
})

test('WebGPU: a pool whose time runs before its first birth dispatches no empty workgroup grid', async () => {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const { pool } = emitterOf()
  const encoder = gpu.device.createCommandEncoder()
  particles.run([pool], encoder)
  await tick()
  pool.advance(0.01)
  // Time, and no slot: a dispatch would ask zero workgroups, which the device warns about.
  assert.equal(particles.run([pool], encoder), 0)
  assert.equal(gpu.computePasses.length, 0, 'no pass, no dispatch')
  pool.birth(1)
  pool.advance(0.01)
  particles.run([pool], encoder)
  await tick()
  assert.equal(particles.run([pool], encoder), 4)
  assert.deepEqual(computePassesOf(gpu)[0].dispatches, [1, 'window', 1, 1])
})

test('WebGPU: a step that cannot compile is heard, and its pools stop asking frames', async () => {
  const heard: unknown[] = [],
    { device } = fakeDevice({ failCompute: true })
  const particles = createWebgpuParticles(device, (error) => heard.push(error))
  const { pool } = emitterOf({ capacity: 8 })
  pool.birth(1)
  await tick()
  assert.equal(particles.run([pool], device.createCommandEncoder()), 0)
  assert.deepEqual([heard.length > 0, pool.moving, pool.birth(1)], [true, false, 0])
})

test("WebGPU: a still frame is held until one of the world's pools moves", () => {
  const rt = settledRt(),
    { device } = fakeDevice()
  for (let i = 0; i < 2; i++) {
    rt.run.frame++
    keepWebgpuFrame(rt)
  }
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true, 'still, and no pool: held')
  const idle = emitterOf({ capacity: 8 }).pool
  Object.assign(rt.context, { particles: [idle] })
  assert.equal(holdWebgpuFrame(rt, device), true, 'an idle pool changes nothing')
  idle.birth(1)
  assert.equal(holdWebgpuFrame(rt, device), false, 'a moving one does')
  assert.equal(rt.run.frameHeld, false)
})

// The device bounds a pool, no texture size: past what one arena binds — its storage binding past
// its members' windows — a pool is refused by name, once, and stops asking frames; one it binds is
// stepped.
test('WebGPU: a pool past the device storage binding is refused by name, told once', async () => {
  const heard: unknown[] = [],
    limits = {
      maxStorageBufferBindingSize: ARENA_HEAD_BYTES + 64 * PARTICLE_BYTES,
      maxBufferSize: 1 << 20,
    }
  const { device } = fakeDevice({ limits })
  const particles = createWebgpuParticles(device, (e) => heard.push(e))
  const [wide, held] = [100, 8].map((capacity) => emitterOf({ capacity }).pool)
  await tick()
  for (let frame = 0; frame < 2; frame++) {
    for (const pool of [wide, held]) {
      pool.birth(1)
      pool.advance(0.01)
    }
    particles.run([wide, held], device.createCommandEncoder())
  }
  const told = "Error: PARTICLE_CAPACITY: 100 particles, past the device's binding"
  assert.deepEqual(heard.map(String), [told])
  assert.deepEqual(
    [wide.refused, wide.moving, held.refused, held.moving],
    [true, false, false, true],
  )
})
