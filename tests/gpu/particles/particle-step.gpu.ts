// The engine's particle step (#420) on a real GPU: the committed programs compile — the step of a
// set of modules and `bound` —, a pool's newborns are drawn on the GPU from their birth numbers and
// move as the shipped program says when the processor runs it (`stepRun.fixture.ts`), slot for
// slot to float precision, ten kilometres from the world origin too; a slot nobody gave birth into
// stays untouched; a 60 s life dies after 60 s of 144 Hz steps and ages no more (#759). After each
// image the window the draw reads its indirect arguments from holds the live slots' span: four
// vertices, as many instances as from the first live slot to the last, none once all are dead
// (#755) — across workgroups too, their partial windows folded by `bound`. Both folds of a
// workgroup's lanes, by subgroup where the device has them and through workgroup memory, give the
// same state. The words are the engine's (`writeParams`, `writeStepWords`); only this proof reads
// the state back.
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { PARTICLE_FLOATS } from '../../../packages/sdk-core/src/fluids/particles.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
  type ParticleSpawn,
} from '../../../packages/sdk-core/src/fluids/emitter.ts'
import {
  DISC_VERTICES,
  particleGroups,
  PARTICLE_ARGS_BYTES,
  PARTICLE_PARTIAL_BYTES,
  PARTICLE_STATE_HEAD,
} from '../../../packages/sdk-browser/src/particles/gpu/particlesWgsl.ts'
import { boundWgsl, stepWgsl } from '../../../packages/sdk-browser/src/particles/gpu/stepWgsl.ts'
import { stepModules } from '../../../packages/sdk-browser/src/particles/gpu/moduleSet.ts'
import { writeParams } from '../../../packages/sdk-browser/src/particles/gpu/paramWords.ts'
import { PARAMS } from '../../../packages/sdk-browser/src/particles/gpu/stepLayout.ts'
import { stepLayouts } from '../../../packages/sdk-browser/src/particles/gpu/particleStep.ts'
import { stepRun } from '../../../packages/sdk-browser/src/particles/gpu/stepRun.fixture.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'

/** One image: the modules' words, the step's, its births' workgroups, the times it is taken. */
type Image = { params: number[]; step: number[]; births: number; times: number }
/** The step's program of each fold, by array then by subgroup, and the images. */
type Steps = { programs: string[]; capacity: number; images: Image[] }
/** An image of a script: the emitter changed, its births asked, its step of `dt` taken `times`
 *  times — once where it has births. */
type Planned = [patch: ParticleSpawn, births: number, dt: number, times: number]

const SLOT_BYTES = PARTICLE_FLOATS * 4

/** The images of `steps` under each fold the device has: after each, the window's eight words and
 *  every slot read back. */
async function step({ programs, capacity, images }: Steps) {
  const gpu = await openGpuDevice()
  if (!gpu) throw new Error('no WebGPU adapter')
  const { device } = gpu
  const folds = [false, ...(device.features.has('subgroups') ? [true] : [])]
  const { layout, boundLayout } = stepLayouts(device)
  const { UNIFORM, STORAGE, INDIRECT, COPY_DST, COPY_SRC } = GPUBufferUsage
  const buffer = (size: number, usage: number) => device.createBuffer({ size, usage })
  const stateBytes = PARTICLE_STATE_HEAD + capacity * SLOT_BYTES
  const byFold: { window: number[]; particles: number[] }[][] = []
  for (const subgroups of folds) {
    const pipeline = async (code: string, entryPoint: string, on: GPUBindGroupLayout) => {
      const { module, compilation } = await gpu.compile(code)
      if (compilation.length) throw new Error(compilation.join('\n'))
      const bindGroupLayouts = [on]
      const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts })
      return device.createComputePipeline({
        layout: pipelineLayout,
        compute: { module, entryPoint },
      })
    }
    const code = programs[subgroups ? 1 : 0]
    const [main, emit, bound] = await Promise.all([
      pipeline(code, 'main', layout),
      pipeline(code, 'emit', layout),
      pipeline(boundWgsl(subgroups), 'bound', boundLayout),
    ])
    const uniform = buffer(256, UNIFORM | COPY_DST),
      params = buffer(PARAMS.words * 4, UNIFORM | COPY_DST),
      state = buffer(stateBytes, STORAGE | INDIRECT | COPY_DST | COPY_SRC),
      partials = buffer(2 * particleGroups(capacity) * PARTICLE_PARTIAL_BYTES, STORAGE),
      args = buffer(PARTICLE_ARGS_BYTES, STORAGE | INDIRECT | COPY_DST),
      empty = buffer(16, STORAGE)
    device.queue.writeBuffer(state, 0, new Uint32Array([DISC_VERTICES]))
    device.queue.writeBuffer(args, 0, new Uint32Array([0, 1, 1]))
    const groupOf = (on: GPUBindGroupLayout, buffers: GPUBuffer[]) =>
      device.createBindGroup({
        layout: on,
        entries: buffers.map((made, binding) => ({ binding, resource: { buffer: made } })),
      })
    const group = groupOf(layout, [uniform, params, state, partials, empty, empty]),
      bounds = groupOf(boundLayout, [uniform, state, partials, args])
    const read: (typeof byFold)[number] = []
    for (const image of images) {
      device.queue.writeBuffer(params, 0, new Float32Array(image.params))
      device.queue.writeBuffer(uniform, 0, new Uint32Array(image.step))
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      for (let n = 0; n < image.times; n++) {
        pass.setBindGroup(0, group, [0])
        pass.setPipeline(main)
        pass.dispatchWorkgroupsIndirect(args, 0)
        if (image.births) {
          pass.setPipeline(emit)
          pass.dispatchWorkgroups(image.births)
        }
        pass.setBindGroup(0, bounds, [0])
        pass.setPipeline(bound)
        pass.dispatchWorkgroups(1)
      }
      pass.end()
      device.queue.submit([encoder.finish()])
      const range = (await readGpuBuffer(device, state, stateBytes))!.buffer
      read.push({
        window: Array.from(new Uint32Array(range, 0, 8)),
        particles: Array.from(new Float32Array(range, PARTICLE_STATE_HEAD)),
      })
    }
    byFold.push(read)
  }
  const adapter = (await gpu.fermer()).court
  return { adapter, byFold, errors: gpu.errors }
}

/** `plan`'s images of a pool of `spec` as the engine words them, and its slots after each as the
 *  shipped program runs on the processor (`stepRun`). */
function script(spec: ParticleEmitterSpec, plan: Planned[]) {
  const emitter = new ParticleEmitter(spec),
    model = stepRun(emitter.pool)
  const images: Image[] = [],
    slots: number[][] = []
  for (const [patch, births, dt, times] of plan) {
    emitter.update(patch)
    emitter.burst(births)
    const params = writeParams(
      new Float32Array(new ArrayBuffer(PARAMS.words * 4)),
      emitter.pool.spawn,
    )
    let words: number[] = []
    for (let n = 0; n < times; n++) {
      emitter.pool.advance(dt)
      words = model.step()[0] ?? []
    }
    images.push({ params: [...params], step: words, births: particleGroups(births), times })
    slots.push(
      model.particles.flatMap((p) => [...p.position, ...p.velocity, ...p.shape, ...p.color]),
    )
  }
  const modules = stepModules(emitter.pool.spawn),
    programs = [false, true].map((subgroups) => stepWgsl(subgroups, modules))
  return { steps: { programs, capacity: spec.capacity, images }, slots }
}

/** Runs `plan` on Dawn, every fold the same; each image's GPU slots against the processor's. */
async function onDawn(spec: ParticleEmitterSpec, plan: Planned[]) {
  const { steps, slots } = script(spec, plan)
  const pageErrors: string[] = []
  const { adapter, byFold, errors } = await runOnDawn(step, steps, pageErrors)
  assert.deepEqual([...errors, ...pageErrors], [], `WebGPU errors on ${adapter}`)
  for (const images of byFold.slice(1))
    assert.deepEqual(images, byFold[0], 'the subgroup fold steps and bounds as the array fold')
  byFold[0].forEach(({ particles }, at) =>
    particles.forEach((value, word) => {
      const want = slots[at][word]
      assert.ok(
        Math.abs(value - want) <= 1e-4 * Math.max(1, Math.abs(want)),
        `image ${at}, word ${word}: ${value} vs ${want}`,
      )
    }),
  )
  return byFold[0]
}

test('the GPU steps a pool as the shipped program on the processor, ten kilometres out, and bounds its draw', async () => {
  const far = 10_000,
    dt = 1 / 144
  const spec: ParticleEmitterSpec = {
    ...{ capacity: 100, origin: [far, 0, far], shape: { kind: 'sphere', radius: 0.5 } },
    ...{ speed: [0.5, 1], spread: 1, lifetime: 60, drag: 0.2, seed: 5 },
  }
  const [first, middle, last] = await onDawn(spec, [
    [{}, 3, dt, 1],
    [{}, 0, dt, 10 * 144 - 1],
    [{}, 0, dt, 52 * 144],
  ])
  const slot = (of: number[], n: number) => of.slice(n * PARTICLE_FLOATS, (n + 1) * PARTICLE_FLOATS)
  assert.deepEqual(
    slot(first.particles, 3),
    new Array(PARTICLE_FLOATS).fill(0),
    'no birth: untouched',
  )
  const [, , , died, , , , lifetime] = slot(last.particles, 2)
  assert.ok(died >= lifetime && died < lifetime + 0.02, `died at 60 s, aged no more: ${died}`)
  // Four vertices, instances, first vertex and instance, the first slot, three pad words.
  assert.deepEqual(first.window, [4, 3, 0, 0, 0, 0, 0, 0], 'slots 0 to 2')
  assert.deepEqual(middle.window, [4, 3, 0, 0, 0, 0, 0, 0], 'at 10 s, all three')
  assert.deepEqual(last.window, [4, 0, 0, 0, 0, 0, 0, 0], 'all dead: no instance')
})

test('the window spans the live slots of several workgroups, the dead between kept', async () => {
  // Births of a millisecond's life die at the next image; one of nine seconds each at slots 70 and 250.
  const brief = { lifetime: 0.001 },
    long = { lifetime: 9 },
    dt = 1 / 60
  const images = await onDawn({ capacity: 300, speed: 0 }, [
    [brief, 70, dt, 1],
    [long, 1, dt, 1],
    [brief, 179, dt, 1],
    [long, 1, dt, 1],
    [brief, 10, dt, 1],
    [{}, 0, dt, 1],
  ])
  assert.deepEqual(images[5].window, [4, 250 + 1 - 70, 0, 0, 70, 0, 0, 0], 'slots 70 to 250')
})
