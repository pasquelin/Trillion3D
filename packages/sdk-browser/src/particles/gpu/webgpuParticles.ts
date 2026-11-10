import { PARTICLE_FLOATS, type ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { createStepPipelines, stepLayouts } from './particleStep.ts'
import { createPoolStates } from './poolStates.ts'
import { createWebgpuParticleDraw } from './webgpuParticleDraw.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { DRAW_FLOATS } from '../drawWords.ts'
import {
  DISC_VERTICES,
  particleGroups,
  PARTICLE_ARGS_BYTES,
  PARTICLE_PARTIAL_BYTES,
  PARTICLE_STATE_HEAD,
} from './particlesWgsl.ts'
import { writeStepWords } from './stepWords.ts'
import { PARAMS } from './stepLayout.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { LazyComputePass } from '../../gpu/core/lazyComputePass.ts'
import { storageBufferCap } from '../../session/memory/pools.ts'
import { refreshModules, stepGroups, type PoolState, type PoolBuffers } from './poolModules.ts'
import { createStepSlots } from './stepSlots.ts'
import { clearStepped, encodeSteps, steppedPools } from './stepEncode.ts'
import { planSteps, restarted, ringOf, type ParticleStep, type PoolSteps } from './poolStep.ts'

/** Bytes of `pool`'s state: the window the draw reads its arguments from, then its slots. */
const stateBytes = (pool: ParticlePool) => PARTICLE_STATE_HEAD + pool.capacity * PARTICLE_FLOATS * 4

/** Whether the device binds `pool`'s state, `most` bytes at the most; a pool it does not is told
 *  once, by name. */
function bindsState(
  pool: ParticlePool,
  most: number,
  told: WeakSet<ParticlePool>,
  fail: (error: unknown) => void,
) {
  if (stateBytes(pool) <= most) return true
  if (!told.has(pool))
    fail(new Error(`PARTICLE_CAPACITY: ${pool.capacity} particles, past the device's binding`))
  told.add(pool)
  return false
}

/**
 * The WebGPU particle step: one compute pass, timed under `PARTICLES_PASS`, where each moving pool
 * takes its steps of the image (`poolStep.ts`) — one, or as many as the time asked ahead needs —,
 * each the step of its live window — its workgroups the dispatch its last `bound` wrote, read by
 * the GPU (`dispatchWorkgroupsIndirect`), never by the CPU —, the step of its births when it has
 * some, then its `bound`, which folds both into the window the draw reads its indirect arguments
 * from (`stepWgsl.ts`, folded by subgroup where the device has them): round after round, every
 * pool's window, then every pool's births, each under the pipeline of its set of modules
 * (`moduleSet.ts`), then every pool's bound under one (`stepEncode.ts`). Every step's words are a
 * slot of one uniform buffer, written once an image (`stepSlots.ts`). A pool's partial windows, one
 * a workgroup, sit in a buffer of their own; its window dispatch in another, bound writable by
 * `bound` alone, so no dispatch reads its arguments from a buffer it writes. A pool restarted, or
 * whose time ahead skipped what leaves nothing alive, has its window emptied by the queue first. A
 * pool's state is one storage buffer made the first time it moves, as large as the device binds:
 * a pool past it is refused by name (`PARTICLE_CAPACITY`), told once. The births are drawn on the
 * GPU from their numbers: the processor writes the steps' words alone, and the modules' words when
 * the page changed them (`poolModules.ts`). The pipelines compile in the background; until a
 * pool's arrive it is not taken, so its births and its time ahead wait. `fail` hears a pipeline
 * that could not be made, and the pools that need it are then `refused`. `clipping`, the way the
 * draw cuts at a view's plane (`../../gpu/core/clipDistances.ts`).
 */
export function createWebgpuParticles(
  device: GPUDevice,
  fail: (error: unknown) => void,
  clipping?: Clipping,
) {
  const layouts = stepLayouts(device)
  const pipelines = createStepPipelines(device, layouts, fail)
  const most = storageBufferCap(device.limits),
    told = new WeakSet<ParticlePool>()
  const holds = (pool: ParticlePool) => bindsState(pool, most, told, fail)
  const slots = createStepSlots(device)
  const pass = new LazyComputePass(PARTICLES_PASS)
  const buffers: PoolBuffers = { device, ...layouts, empty: emptyBuffer(device), slots }
  const made = createPoolStates<PoolState>((pool) => makeState(device, pool), freeState)
  // The pools stepped this image, their steps' slots and birth workgroups, kept from image to image.
  const stepped = steppedPools(),
    step: ParticleStep = {
      first: 0,
      count: 0,
      dt: 0,
      born: 0,
      clock: 0,
      from: new Float64Array(3),
    },
    steps: PoolSteps = { taken: 0, emptied: false }
  let current: ParticlePool
  /** Writes the step just taken of `current` into the next slot. */
  const took = (taken: Readonly<ParticleStep>) => {
    const slot = stepped.slots++,
      groups = particleGroups(taken.count)
    writeStepWords(slots.reserve(slot), slots.base(slot), current, taken, groups)
    stepped.births[slot] = groups
    stepped.offsets[slot] = slots.offset(slot)
  }
  const drawn = createWebgpuParticleDraw(device, made.peek, fail, clipping)
  /** `pool`'s state — `held`, or made —, its modules brought up to date, where this image steps it:
   *  it moves; one `bound` could not compile for, or the device cannot bind, is `refused`. */
  const takes = (
    pool: ParticlePool,
    held: PoolState | undefined,
    bound: GPUComputePipeline | null,
  ) => {
    if (!pool.moving) return undefined
    pool.refused = !bound || !holds(pool)
    return pool.refused ? undefined : refreshModules(buffers, held ?? made.of(pool), pool)
  }
  /** Plans `pool`'s steps of the image, its state `held`, where its pipelines have landed. */
  const plan = (
    pool: ParticlePool,
    held: PoolState | undefined,
    bound: GPUComputePipeline | null,
  ) => {
    const kept = takes(pool, held, bound),
      set = kept && pipelines.of(kept.stepKey, kept.stepModules)
    pool.refused ||= set === null
    if (!kept || !set) return
    const first = stepped.slots
    current = pool
    if (planSteps(pool, kept.ring, step, took, steps).emptied) emptyWindow(device, kept)
    if (!steps.taken) return
    stepped.states.push(kept)
    stepped.sets.push(set)
    stepped.firsts.push(first)
    stepped.counts.push(steps.taken)
  }
  return {
    /** Steps `pools` in `encoder`; returns the dispatches encoded. */
    run(pools: readonly ParticlePool[], encoder: GPUCommandEncoder) {
      clearStepped(stepped)
      const bound = pipelines.bound()
      for (const pool of pools) {
        const kept = made.peek(pool)
        // A restarted pool's window is emptied whether or not it steps: none of it is drawn again.
        if (kept && restarted(pool, kept.ring)) emptyWindow(device, kept)
        // Until `bound` lands, every pool's births and time wait.
        if (bound !== undefined) plan(pool, kept, bound)
      }
      made.keep(pools)
      if (!bound || !stepped.states.length) return 0
      slots.send(stepped.slots)
      for (const kept of stepped.states) stepGroups(buffers, kept)
      return encodeSteps(pass.begin(encoder).pass, bound, stepped, () => pass.end())
    },
    draw: drawn.draw,
    askRouted: drawn.askRouted,
    askHoldout: drawn.askHoldout,
    dispose() {
      made.dispose()
      slots.dispose()
    },
  }
}

/** A window of no slot, and the dispatch of no workgroup that steps it. */
const NO_WINDOW = Uint32Array.of(DISC_VERTICES, 0, 0, 0, 0, 0, 0, 0),
  NO_GROUPS = Uint32Array.of(0, 1, 1)

/** Empties `kept`'s window by the queue, ahead of the image's steps and draw: no particle of it is
 *  stepped or drawn again, its slots overwritten by the births to come. */
function emptyWindow(device: GPUDevice, kept: PoolState) {
  device.queue.writeBuffer(kept.state, 0, NO_WINDOW)
  device.queue.writeBuffer(kept.args, 0, NO_GROUPS)
}

/** Gives `kept`'s buffers back. */
const freeState = (kept: PoolState) =>
  [kept.params, kept.state, kept.draw, kept.partials, kept.args, kept.curves, kept.mesh].forEach(
    (gone) => gone?.destroy(),
  )

/** The one word every pool binds where it has no curves' table or no mesh: a storage binding is
 *  never empty. */
const emptyBuffer = (device: GPUDevice) =>
  device.createBuffer({
    label: `${PARTICLES_PASS} empty`,
    size: 16,
    usage: GPUBufferUsage.STORAGE,
  })

/** `pool`'s buffers: its modules' words, state — a disc's vertices and no instance until the first
 *  window is written —, draw words, partial windows (the window's workgroups, then the births') and
 *  window dispatch — no workgroup until then —, and its ring at its start. Its modules' tables and
 *  groups are made by `refreshModules` and `stepGroups`. */
function makeState(device: GPUDevice, pool: ParticlePool): PoolState {
  const { STORAGE, UNIFORM, COPY_DST, INDIRECT } = GPUBufferUsage
  const buffer = (name: string, size: number, usage: number, words?: number[]) => {
    const made = device.createBuffer({
      label: `${PARTICLES_PASS} ${name}`,
      size,
      usage,
      mappedAtCreation: !!words,
    })
    if (words) {
      new Uint32Array(made.getMappedRange(0, words.length * 4)).set(words)
      made.unmap()
    }
    return made
  }
  const params = buffer('params', PARAMS.words * 4, UNIFORM | COPY_DST),
    state = buffer('state', stateBytes(pool), STORAGE | INDIRECT | COPY_DST, [DISC_VERTICES]),
    draw = buffer('draw', DRAW_FLOATS * 4, UNIFORM | COPY_DST),
    partials = buffer(
      'partials',
      (particleGroups(pool.capacity) + particleGroups(pool.emitPerFrame)) * PARTICLE_PARTIAL_BYTES,
      STORAGE,
    ),
    args = buffer('window dispatch', PARTICLE_ARGS_BYTES, STORAGE | INDIRECT | COPY_DST, [0, 1, 1])
  const ring = ringOf(pool)
  return { params, state, draw, partials, args, ring, revision: -1, generation: -1 } as PoolState
}

export type WebgpuParticles = ReturnType<typeof createWebgpuParticles>
