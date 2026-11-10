import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { createStepPipelines, stepLayouts } from './particleStep.ts'
import { createPoolStates } from './poolStates.ts'
import { createWebgpuParticleDraw } from './webgpuParticleDraw.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import {
  bindsState,
  emptyBuffer,
  emptyWindow,
  freeState,
  makeState,
  uncounted,
} from './poolBuffers.ts'
import { createPoolCounts } from './poolCount.ts'
import { cullPool, cullUnheld, cullView, seeView } from './poolCull.ts'
import { rateShare, sharesHold } from './qualityShare.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { LazyComputePass } from '../../gpu/core/lazyComputePass.ts'
import { storageBufferCap } from '../../session/memory/pools.ts'
import { refreshModules, stepGroups, type PoolState, type PoolBuffers } from './poolModules.ts'
import { createStepSlots } from './stepSlots.ts'
import { clearStepped, encodeSteps, steppedPools } from './stepEncode.ts'
import { restarted } from './poolStep.ts'
import { createPoolSorts } from './poolSort.ts'
import { createStepPlanner, sceneDepth, type SeenView } from './stepPlan.ts'
import { encodeReframes, reframeState, reshapeState } from './poolReshape.ts'

export type { SeenView } from './stepPlan.ts'

/** What an image's step reads and keeps: the step's buffers, each pool's state and draw, the
 *  pipelines, the pools stepped this image, their counts and sorts, the pass, the view the pools are
 *  culled against and whether the image has one, the scene depth, the planner of a pool's steps
 *  (`stepPlan.ts`), whether the device binds a pool's state, the image's encoder and the states
 *  whose particles it re-expresses (`poolReshape.ts`). */
type ImageScope = {
  buffers: PoolBuffers
  made: ReturnType<typeof createPoolStates<PoolState>>
  drawn: ReturnType<typeof createWebgpuParticleDraw>
  pipelines: ReturnType<typeof createStepPipelines>
  stepped: ReturnType<typeof steppedPools>
  counts: ReturnType<typeof createPoolCounts>
  sorts: ReturnType<typeof createPoolSorts>
  pass: LazyComputePass
  view: ReturnType<typeof cullView>
  seeing: boolean
  depth: ReturnType<typeof sceneDepth>
  plan: ReturnType<typeof createStepPlanner>
  binds: (pool: ParticlePool) => boolean
  encoder?: GPUCommandEncoder
  reframed: PoolState[]
}

/**
 * The WebGPU particle step: one compute pass, timed under `PARTICLES_PASS`, where each moving pool
 * takes its steps of the image (`poolStep.ts`) — one, or as many as the time asked ahead needs —,
 * each the step of its live window — its workgroups the dispatch its last `bound` wrote, read by
 * the GPU (`dispatchWorkgroupsIndirect`), never by the CPU —, the step of its births when it has
 * some, then its `bound`, which folds both into the window the draw reads its indirect arguments
 * from (`stepWgsl.ts`, folded by subgroup where the device has them): round after round, every
 * pool's window, then every pool's births, each under the pipeline of its set of modules
 * (`moduleSet.ts`), then every pool's bound under one (`stepEncode.ts`); then the counts the page
 * reads (`poolCount.ts`) and the sorted pools' sorts (`poolSort.ts`). Every step's words are a
 * slot of one uniform buffer, written once an image (`stepSlots.ts`). A pool's partial windows, one
 * a workgroup, sit in a buffer of their own; its window dispatch in another, bound writable by
 * `bound` alone, so no dispatch reads its arguments from a buffer it writes. A pool restarted, or
 * whose time ahead skipped what leaves nothing alive, has its window emptied by the queue first. A
 * pool's state is one storage buffer made the first time it moves, as large as the device binds —
 * a pool past it is refused by name (`PARTICLE_CAPACITY`), told once —, none while the view culls
 * it to clear (`ParticlePool.cleared`), given back then. The births are drawn on the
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
  const most = storageBufferCap(device.limits),
    told = new WeakSet<ParticlePool>()
  const slots = createStepSlots(device),
    empty = emptyBuffer(device)
  const buffers: PoolBuffers = { device, ...layouts, empty, slots }
  const made = createPoolStates<PoolState>(
    (pool) => makeState(device, pool),
    (kept) => (freeState(kept), drawn.forget(kept)),
  )
  const drawn = createWebgpuParticleDraw(device, made.peek, fail, empty, clipping)
  const counts = createPoolCounts(device, slots, fail),
    pipelines = createStepPipelines(device, layouts, fail),
    stepped = steppedPools(),
    depth = sceneDepth(device, layouts.depthLayout)
  const binds = (pool: ParticlePool) => bindsState(pool, most, told, fail)
  const plan = createStepPlanner({
    ...{ buffers, pipelines, stepped, counts, depth, of: made.of },
    holds: (pool) => binds(pool) && sharesHold(pool, fail),
    ready: (pool, kept) => readyPool(scope, pool, kept),
  })
  const scope: ImageScope = {
    ...{ buffers, made, drawn, pipelines, stepped, counts, depth, plan, binds, seeing: false },
    reframed: [],
    sorts: createPoolSorts(device, slots),
    pass: new LazyComputePass(PARTICLES_PASS),
    view: cullView(),
  }
  return {
    /** Steps `pools` in `encoder`, culled against the image's view where it has one (`seen`): the
     *  world's `viewProj`, its `eye` and its clock `time`. Returns the dispatches encoded. */
    run: (pools: readonly ParticlePool[], encoder: GPUCommandEncoder, seen?: SeenView) =>
      stepImage(scope, pools, encoder, seen),
    /** The image that stepped the pools is submitted: their counts map. */
    submitted: counts.submitted,
    draw: drawn.draw,
    askRouted: drawn.askRouted,
    askHoldout: drawn.askHoldout,
    askPictures: drawn.askPictures,
    dispose() {
      made.dispose()
      drawn.dispose()
      slots.dispose()
      counts.dispose()
      empty.destroy()
    },
  }
}

/** `pool` readied for the image before its steps, stepped or not, `kept` its state where it has
 *  one: culled or woken from the image's view — one with none culled before one is made, so an
 *  effect culled from its birth holds no buffer —, its rate's share at the world's effects quality
 *  taken, its window emptied at a restart, its buffers brought to the shape the page last gave the
 *  pool — a capacity the device does not bind left to the plan, which refuses the pool — and its
 *  particles listed for re-expression where its space switched (`poolReshape.ts`), its modules
 *  brought to the page's last change; its state given back where the view culls it to clear
 *  (`ParticlePool.cleared`), as Niagara frees a culled instance's data. Returns the state it still
 *  holds. */
function readyPool(scope: ImageScope, pool: ParticlePool, kept: PoolState | undefined) {
  if (!kept) {
    if (scope.seeing) cullUnheld(pool, scope.view)
    return undefined
  }
  if (scope.seeing) cullPool(pool, kept.ring, scope.view)
  else kept.ring.share = rateShare(pool)
  if (pool.cleared) {
    uncounted(pool, kept)
    scope.made.drop(pool)
    return undefined
  }
  const { buffers } = scope
  if (restarted(pool, kept.ring)) emptyWindow(buffers.device, pool, kept)
  if (kept.capacity === pool.capacity || scope.binds(pool))
    reshapeState(buffers.device, scope.encoder!, pool, kept)
  if (reframeState(buffers, pool, kept)) scope.reframed.push(kept)
  return refreshModules(buffers, kept, pool)
}

/** The image's steps of `pools` in `encoder`, seen by `seen`: each pool readied, its picture brought
 *  up to date, its steps planned and its sort listed; then encoded. Returns the dispatches. */
function stepImage(
  scope: ImageScope,
  pools: readonly ParticlePool[],
  encoder: GPUCommandEncoder,
  seen?: SeenView,
) {
  const { stepped, counts, sorts, made, drawn } = scope
  clearStepped(stepped)
  scope.encoder = encoder
  scope.reframed.length = 0
  counts.begin()
  sorts.begin(seen)
  const counting = counts.ready()
  scope.seeing = !!seen
  if (seen) seeView(scope.view, seen.viewProj, seen.eye, seen.time)
  scope.depth.see(seen)
  const bound = scope.pipelines.bound()
  for (const pool of pools) {
    const kept = readyPool(scope, pool, made.peek(pool))
    // A picture's levels are drawn by passes of their own, ahead of the step's and the draw's.
    if (kept && (pool.spawn.flipbook || kept.pictureOf)) drawn.picture(pool, kept, encoder)
    // Until `bound` lands, every pool's births and time wait.
    if (bound !== undefined) scope.plan(pool, kept, bound, counting)
    // A sorted pool is sorted each image it draws, stepped or not; a state made this image is
    // sorted from its next.
    if (kept?.look.sorted) sorts.take(pool, kept, stepped)
  }
  made.keep(pools)
  if (!bound || (!stepped.states.length && !sorts.any && !scope.reframed.length)) return 0
  return encodeImage(scope, encoder, bound)
}

/** The image's pass in `encoder`: its slots sent, its pools' groups made, its re-expressions first
 *  (`poolReshape.ts`), its steps under `bound`, its counts — cleared ahead, copied after — and its
 *  sorts. Returns the dispatches. */
function encodeImage(scope: ImageScope, encoder: GPUCommandEncoder, bound: GPUComputePipeline) {
  const { stepped, counts, sorts, buffers, pass, pipelines } = scope
  buffers.slots.send(stepped.slots)
  for (const kept of stepped.states) stepGroups(buffers, kept)
  counts.clear(encoder)
  const computing = pass.begin(encoder).pass
  const dispatches =
    encodeReframes(computing, pipelines.reframe()!, scope.reframed) +
    encodeSteps(computing, bound, stepped) +
    counts.encode(computing, stepped.offsets) +
    sorts.encode(computing, stepped.offsets)
  pass.end()
  counts.copy(encoder)
  return dispatches
}

export type WebgpuParticles = ReturnType<typeof createWebgpuParticles>
