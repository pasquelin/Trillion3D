import { PARTICLE_FLOATS, type ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { bufferEntries } from '../../gpu/core/computeBindings.ts'
import { createStepPipelines, stepLayouts, type StepPipelines } from './particleStep.ts'
import { createPoolStates, usedSlots } from './poolStates.ts'
import { createWebgpuParticleDraw } from './webgpuParticleDraw.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { DRAW_FLOATS } from '../drawWords.ts'
import { dispatchRows } from '../../gpu/dispatch/grid.ts'
import {
  DISC_VERTICES,
  particleGroups,
  PARTICLE_ARGS_BYTES,
  PARTICLE_PARTIAL_BYTES,
  PARTICLE_STATE_HEAD,
} from './particlesWgsl.ts'
import { createStepWords } from './stepWords.ts'
import { PARAMS } from './stepLayout.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { LazyComputePass } from '../../gpu/core/lazyComputePass.ts'
import { storageBufferCap } from '../../session/memory/pools.ts'
import { refreshModules, type PoolState, type PoolBuffers } from './poolModules.ts'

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
 * The WebGPU particle step: one compute pass, timed under `PARTICLES_PASS`, per pool that has
 * births or time to take the step of its live window — its workgroups the dispatch its last
 * `bound` wrote, read by the GPU (`dispatchWorkgroupsIndirect`), never by the CPU —, the step of
 * this image's births when it has some, then its `bound`, which folds both into the window the
 * draw reads its indirect arguments from (`stepWgsl.ts`, folded by subgroup where the device has
 * them): every pool's window, then every pool's births, each under the pipeline of its set of
 * modules (`moduleSet.ts`), then every pool's bound under one. A pool's partial windows, one a
 * workgroup, sit in a buffer of their own; its window dispatch in another, bound writable by
 * `bound` alone, so no dispatch reads its arguments from a buffer it writes. A pool's state is one
 * storage buffer made the first time it is stepped, as large as the device binds: a pool past it is
 * refused by name (`PARTICLE_CAPACITY`), told once. The births are drawn on the GPU from their
 * numbers: the processor writes the step's words alone, and the modules' words when the page
 * changed them (`poolModules.ts`). The pipelines compile in the background; until a pool's arrive
 * it is not taken, so its births wait. `fail` hears a pipeline that could not be made, and the
 * pools that need it are then `refused`. `clipping`, the way the draw cuts at a view's plane
 * (`../../gpu/core/clipDistances.ts`).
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
  const words = createStepWords()
  const pass = new LazyComputePass(PARTICLES_PASS)
  const buffers: PoolBuffers = { device, layout: layouts.layout, empty: emptyBuffer(device) }
  const made = createPoolStates<PoolState>(
    (pool) => makeState(device, pool, words.buffer.byteLength, layouts.boundLayout),
    freeState,
  )
  // The pools stepped this image: their states, pipelines and birth workgroups, kept from image to image.
  const stepped: PoolState[] = [],
    sets: StepPipelines[] = [],
    births: number[] = []
  const drawn = createWebgpuParticleDraw(device, made.peek, fail, clipping)
  /** `pool`'s state, its modules brought up to date, where this image steps it: it moves and holds
   *  a slot; one `bound` could not compile for, or the device cannot bind, is `refused`. */
  const takes = (pool: ParticlePool, bound: GPUComputePipeline | null | undefined) => {
    if (!pool.moving || !usedSlots(pool)) return undefined
    pool.refused = !bound || !holds(pool)
    return pool.refused ? undefined : refreshModules(buffers, made.of(pool), pool)
  }
  return {
    /** Steps `pools` in `encoder`; returns the dispatches encoded. */
    run(pools: readonly ParticlePool[], encoder: GPUCommandEncoder) {
      stepped.length = sets.length = births.length = 0
      const bound = pipelines.bound()
      // Until `bound` lands, every pool's births wait.
      for (const pool of bound === undefined ? NO_POOL : pools) {
        const kept = takes(pool, bound),
          set = kept && pipelines.of(kept.stepKey, kept.stepModules)
        pool.refused ||= set === null
        if (!kept || !set) continue
        const step = pool.flush()
        if (!step.count && !step.dt) continue
        const groups = particleGroups(step.count)
        words.write(pool, step, groups)
        device.queue.writeBuffer(kept.step, 0, words.buffer)
        stepped.push(kept)
        sets.push(set)
        births.push(groups)
      }
      made.keep(pools)
      if (!bound || !stepped.length) return 0
      return encodeSteps(pass.begin(encoder).pass, bound, stepped, sets, births, () => pass.end())
    },
    draw: drawn.draw,
    askRouted: drawn.askRouted,
    askHoldout: drawn.askHoldout,
    dispose: made.dispose,
  }
}

const NO_POOL: readonly ParticlePool[] = []

/** Gives `kept`'s buffers back. */
const freeState = (kept: PoolState) =>
  [
    kept.step,
    kept.params,
    kept.state,
    kept.draw,
    kept.partials,
    kept.args,
    kept.curves,
    kept.mesh,
  ].forEach((gone) => gone?.destroy())

/** The one word every pool binds where it has no curves' table or no mesh: a storage binding is
 *  never empty. */
const emptyBuffer = (device: GPUDevice) =>
  device.createBuffer({
    label: `${PARTICLES_PASS} empty`,
    size: 16,
    usage: GPUBufferUsage.STORAGE,
  })

/** `pool`'s buffers and its bound's group: its step words, modules' words, state — a disc's
 *  vertices and no instance until the first window is written —, draw words, partial windows (the
 *  window's workgroups, then the births') and window dispatch — no workgroup until then. Its
 *  modules' tables and step group are made by `refreshModules`. */
function makeState(
  device: GPUDevice,
  pool: ParticlePool,
  stepBytes: number,
  boundLayout: GPUBindGroupLayout,
): PoolState {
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
  const step = buffer('step', stepBytes, UNIFORM | COPY_DST),
    params = buffer('params', PARAMS.words * 4, UNIFORM | COPY_DST),
    state = buffer('state', stateBytes(pool), STORAGE | INDIRECT, [DISC_VERTICES]),
    draw = buffer('draw', DRAW_FLOATS * 4, UNIFORM | COPY_DST),
    partials = buffer(
      'partials',
      (particleGroups(pool.capacity) + particleGroups(pool.emitPerFrame)) * PARTICLE_PARTIAL_BYTES,
      STORAGE,
    ),
    args = buffer('window dispatch', PARTICLE_ARGS_BYTES, STORAGE | INDIRECT, [0, 1, 1])
  const bounds = device.createBindGroup({
    layout: boundLayout,
    entries: bufferEntries([step, state, partials, args]),
  })
  return { step, params, state, draw, partials, args, bounds, revision: -1 } as PoolState
}

/** Every pool's window under its set's `main`, every pool's births under its set's `emit`, every
 *  pool's bound under `bound`, in `computing`, closed by `end`; a pipeline set again only where the
 *  set changes. Returns the dispatches encoded. */
function encodeSteps(
  computing: GPUComputePassEncoder,
  bound: GPUComputePipeline,
  stepped: readonly PoolState[],
  sets: readonly StepPipelines[],
  births: readonly number[],
  end: () => void,
) {
  let dispatches = 0,
    set: GPUComputePipeline | undefined
  const use = (pipeline: GPUComputePipeline) => {
    if (pipeline !== set) computing.setPipeline((set = pipeline))
  }
  stepped.forEach(({ group, args }, at) => {
    use(sets[at].main)
    computing.setBindGroup(0, group!)
    computing.dispatchWorkgroupsIndirect(args, 0)
    dispatches++
  })
  stepped.forEach(({ group }, at) => {
    if (!births[at]) return
    use(sets[at].emit)
    computing.setBindGroup(0, group!)
    dispatchRows(computing, births[at])
    dispatches++
  })
  use(bound)
  for (const { bounds } of stepped) {
    computing.setBindGroup(0, bounds)
    computing.dispatchWorkgroups(1)
    dispatches++
  }
  end()
  return dispatches
}

export type WebgpuParticles = ReturnType<typeof createWebgpuParticles>
