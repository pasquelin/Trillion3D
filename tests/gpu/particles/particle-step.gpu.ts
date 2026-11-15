// The engine's particle step (#420) on a real GPU: the committed programs compile — an arena's
// `plan`, the step of a set of modules and `bound` —, a pool's newborns are drawn on the GPU from
// their birth numbers and move as the shipped program says when the processor runs it, in 32 bits
// as the GPU's arithmetic (`stepRun.fixture.ts`, `F32`), slot for slot to float precision, ten
// kilometres from the world origin too — a minute's fall under a drag settling at the speed the
// drag allows, whatever the GPU's exponential rounds (`moveText`);
// a slot nobody gave birth into stays untouched; a 60 s life dies after 60 s of 144 Hz steps and
// ages no more (#759). After each image the window the draw reads its indirect arguments from holds
// the live slots' span: four vertices, as many instances as from the first live slot to the last,
// none once all are dead (#755) — across workgroups too, their partial windows folded by `bound`.
// Both folds of a workgroup's lanes, by subgroup where the device has them and through workgroup
// memory, give the same state. The pool is the one member of its arena, its slots the arena's first
// (`arena.ts`); the words are the engine's (`writeParams`, `writeStepWords`, `writePlaceWords`'s
// place); only this proof reads the state back. Each image takes the steps the processor took, with
// the words of its last: a frame once every particle died and none is born takes none.
//
// Its mutant, seen red on a GPU: `planWgsl.ts`'s start of a pool among its set's workgroups written
// `carry + inclusive` for `carry + inclusive - groups` — the pool's start then its own window's
// workgroups, past every workgroup `main` runs, so its live particles neither age nor move from
// the second image on.
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { PARTICLE_FLOATS } from '../../../packages/sdk-core/src/modules/particles/particles.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
  type ParticleSpawn,
} from '../../../packages/sdk-core/src/modules/particles/emitter.ts'
import {
  DISC_VERTICES,
  particleGroups,
} from '../../../packages/sdk-browser/src/modules/particles/gpu/particlesWgsl.ts'
import { stepWgsl } from '../../../packages/sdk-browser/src/modules/particles/gpu/stepWgsl.ts'
import { boundWgsl } from '../../../packages/sdk-browser/src/modules/particles/gpu/boundWgsl.ts'
import { planWgsl } from '../../../packages/sdk-browser/src/modules/particles/gpu/planWgsl.ts'
import { stepModules } from '../../../packages/sdk-browser/src/modules/particles/gpu/moduleSet.ts'
import { writeParams } from '../../../packages/sdk-browser/src/modules/particles/gpu/paramWords.ts'
import {
  PARAMS,
  SET_HEAD,
  STEP,
} from '../../../packages/sdk-browser/src/modules/particles/gpu/stepLayout.ts'
import { stepLayouts } from '../../../packages/sdk-browser/src/modules/particles/gpu/particleStep.ts'
import { stepRun } from '../../../packages/sdk-browser/src/modules/particles/gpu/stepRun.fixture.ts'
import {
  ARENA_HEAD_BYTES,
  ARENA_MEMBERS,
  NO_TALLY,
} from '../../../packages/sdk-browser/src/modules/particles/gpu/stateWgsl.ts'
import {
  PARTICLE_BYTES,
  partialsAt,
  SET_ARGS_FIRST,
  setArgsAt,
} from '../../../packages/sdk-browser/src/modules/particles/gpu/arena.ts'
import { slotsOf } from '../../../packages/sdk-browser/src/modules/particles/gpu/arenas.ts'
import { WORDS_PAST } from '../../../packages/sdk-browser/src/modules/particles/gpu/stepGroups.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'

/** One image: the modules' words, its last step's, its births' workgroups, the steps it takes. */
type Image = { params: number[]; step: number[]; births: number; times: number }
/** The step's program of each fold, by array then by subgroup, and the images. */
type Steps = { programs: string[]; capacity: number; images: Image[] }
/** An image of a script: the emitter changed, its births asked, `times` frames of `dt` — one where
 *  it has births —, each a step of `dt` while the pool moves. */
type Planned = [patch: ParticleSpawn, births: number, dt: number, times: number]

/** Bytes of a slot of the image's words: the round's set's head, then the pool's entry. */
const SLOT = STEP.words * 4

/** The image's words: its round's one set's head — its entry the first, one of it, its starts the
 *  first, its dispatch the first set's —, then the pool's entry, `step` with its place: member 0,
 *  slots from the arena's first, its partial windows the first member's, no tally, its births from
 *  its set's first workgroup. */
function roundWords(step: readonly number[]) {
  const words = new Uint32Array((2 * SLOT) / 4)
  words.set([0, 1, 0, SET_ARGS_FIRST], SET_HEAD.at.first)
  const entry = words.subarray(SLOT / 4)
  entry.set(step)
  const at = STEP.at
  for (const [field, value] of [
    [at.member, 0],
    [at.base, 0],
    [at.partials, partialsAt(0)],
    [at.emitStart, 0],
    [at.setStart, 0],
    [at.setCount, 1],
    [at.tally, NO_TALLY],
  ])
    entry[field] = value
  return words
}

/** The images of `steps` under each fold the device has: after each, the window's eight words and
 *  every slot read back. */
async function step({ programs, capacity, images }: Steps) {
  const gpu = await openGpuDevice()
  if (!gpu) throw new Error('no WebGPU adapter')
  const { device } = gpu
  const folds = [false, ...(device.features.has('subgroups') ? [true] : [])]
  const { layout, boundLayout, planLayout } = stepLayouts(device)
  const { STORAGE, INDIRECT, COPY_DST, COPY_SRC } = GPUBufferUsage
  const buffer = (size: number, usage: number) => device.createBuffer({ size, usage })
  const stateBytes = ARENA_HEAD_BYTES + capacity * PARTICLE_BYTES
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
    const [plan, main, emit, bound] = await Promise.all([
      pipeline(planWgsl(), 'plan', planLayout),
      pipeline(code, 'main', layout),
      pipeline(code, 'emit', layout),
      pipeline(boundWgsl(subgroups), 'bound', boundLayout),
    ])
    const words = buffer(SLOT + WORDS_PAST, STORAGE | COPY_DST),
      params = buffer(PARAMS.words * 4, STORAGE | COPY_DST),
      state = buffer(
        ARENA_HEAD_BYTES + slotsOf(capacity) * PARTICLE_BYTES,
        STORAGE | INDIRECT | COPY_DST | COPY_SRC,
      ),
      partials = buffer(partialsAt(slotsOf(capacity)) * 8, STORAGE),
      args = buffer(setArgsAt(ARENA_MEMBERS), STORAGE | INDIRECT | COPY_DST),
      tables = buffer(16, STORAGE),
      counts = buffer(16, STORAGE)
    device.queue.writeBuffer(state, 0, new Uint32Array([DISC_VERTICES]))
    device.queue.writeBuffer(args, 0, new Uint32Array([0, 1, 1]))
    const run = (size: number) => ({ buffer: words, size })
    const groupOf = (on: GPUBindGroupLayout, resources: GPUBufferBinding[]) =>
      device.createBindGroup({
        layout: on,
        entries: resources.map((resource, binding) => ({ binding, resource })),
      })
    const own = (...made: GPUBuffer[]) => made.map((held) => ({ buffer: held }))
    const group = groupOf(layout, [
        run(WORDS_PAST),
        ...own(params, state, partials, tables, counts),
      ]),
      planned = groupOf(planLayout, [
        run(SET_HEAD.words * 4),
        run(WORDS_PAST),
        ...own(state, partials, args),
      ]),
      bounds = groupOf(boundLayout, [run(WORDS_PAST), ...own(state, partials, args)])
    const read: (typeof byFold)[number] = []
    for (const image of images) {
      device.queue.writeBuffer(params, 0, new Float32Array(image.params))
      device.queue.writeBuffer(words, 0, roundWords(image.step))
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      for (let n = 0; n < image.times; n++) {
        pass.setBindGroup(0, planned, [0, SLOT])
        pass.setPipeline(plan)
        pass.dispatchWorkgroups(1)
        pass.setBindGroup(0, group, [SLOT])
        pass.setPipeline(main)
        pass.dispatchWorkgroupsIndirect(args, setArgsAt(0))
        if (image.births) {
          pass.setPipeline(emit)
          pass.dispatchWorkgroups(image.births)
        }
        pass.setBindGroup(0, bounds, [SLOT])
        pass.setPipeline(bound)
        pass.dispatchWorkgroups(1)
      }
      pass.end()
      device.queue.submit([encoder.finish()])
      const range = (await readGpuBuffer(device, state, stateBytes))!.buffer
      read.push({
        window: Array.from(new Uint32Array(range, 0, 8)),
        particles: Array.from(new Float32Array(range, ARENA_HEAD_BYTES)),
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
    model = stepRun(emitter.pool, undefined, undefined, true)
  const images: Image[] = [],
    slots: number[][] = []
  for (const [patch, births, dt, times] of plan) {
    emitter.update(patch)
    emitter.burst(births)
    const params = writeParams(
      new Float32Array(new ArrayBuffer(PARAMS.words * 4)),
      emitter.pool.spawn,
    )
    let words: number[] = [],
      steps = 0
    for (let n = 0; n < times; n++) {
      emitter.pool.advance(dt)
      const taken = model.step()
      // A frame once every particle died and none is born takes no step (`ParticlePool.moving`):
      // the GPU takes the steps taken, with the words of the last.
      if (!taken.length) continue
      words = taken[taken.length - 1]
      steps += taken.length
    }
    images.push({ params: [...params], step: words, births: particleGroups(births), times: steps })
    slots.push(
      model.particles.flatMap((p) => [...p.position, ...p.velocity, ...p.shape, ...p.color]),
    )
  }
  const modules = stepModules(emitter.pool.spawn),
    programs = [false, true].map((subgroups) => stepWgsl(subgroups, modules))
  return { steps: { programs, capacity: spec.capacity, images }, slots }
}

/**
 * What each word of a particle may differ by between the GPU and the processor running the same
 * program in 32 bits, as the words hold them — a position from the pool's anchor, ten kilometres
 * out, not from the world's origin —, where WGSL lets the GPU differ: `sin` and `cos` within 2^-11,
 * a division within 2.5 units of the last place, `a·b + c` fused or not. A birth's direction is off
 * by 4.9e-4 m/s at 1 m/s, which a drag of 0.2 sheds into 2.4e-3 m (x, z: 3e-3 m; 1e-3 m/s).
 * Falling, the two velocities settle where a step's change rounds to nothing, half a unit of the
 * last place of 49 m/s over k·dt apart, 1.9e-6 / 1.39e-3 = 1.4e-3 m/s (2e-3 m/s), 0.07 m over the
 * 50 s of the fall; sums of 7 400 steps two places apart walk by √7 400 halves of the last place of
 * 2 700 m, 0.01 m (y: 0.1 m). An age sums the same step from births a rounding apart (1e-4 s); a
 * life, a size, a turn and a colour are drawn once, a few roundings each (1e-5). Red under a move
 * of `pull * (dt * late)` short a step (`moveText`): 2.4e-4 m a step, 1.7 m over the fall.
 */
const BOUNDS = [3e-3, 0.1, 3e-3, 1e-4, 1e-3, 2e-3, 1e-3, 1e-5, ...new Array(8).fill(1e-5)]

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
        Math.abs(value - want) <= BOUNDS[word % PARTICLE_FLOATS],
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
