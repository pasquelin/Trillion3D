import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { createStepPipelines, stepLayouts, type CommonPipelines } from './particleStep.ts'
import { createPoolStates } from './poolStates.ts'
import { createWebgpuParticleDraw } from './webgpuParticleDraw.ts'
import type { Clipping } from '../../../gpu/core/clipDistances.ts'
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
import { shareInto, sharesHold } from './qualityShare.ts'
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { LazyComputePass } from '../../../gpu/core/lazyComputePass.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { refreshModules, type PoolState } from './poolModules.ts'
import { createStepSlots } from './stepSlots.ts'
import { encodeSteps } from './stepEncode.ts'
import { restarted } from './poolStep.ts'
import { createPoolSorts } from './poolSort.ts'
import { createStepPlanner, type SeenView } from './stepPlan.ts'
import { arenaSlots, createArenas, type Arenas } from './arenas.ts'
import { createStepRecords } from './stepRecords.ts'
import { layRounds, type LayoutScope, type RoundRun } from './roundLayout.ts'
import { arenaGroups, depthGroup, WORDS_PAST } from './stepGroups.ts'
import { encodeReframes, reframeState, reshapeState } from './poolReshape.ts'

export type { SeenView } from './stepPlan.ts'

/** What an image's step reads and keeps: the device, its layouts, the arenas, each pool's state and
 *  draw, the pipelines, the image's records, words — their layout's scope (`lay`) — and rounds, its
 *  counts and sorts, the pass, the view the pools are culled against and the image's, the scene
 *  depth's group, the planner of a pool's steps (`stepPlan.ts`), whether one arena binds a pool, and
 *  the states whose particles the image re-expresses with their words' slots (`poolReshape.ts`) —
 *  the first `reframes` its own, written in place and let go at the next image, never emptied by
 *  their length. Its literal, and its layout's, name every field, `undefined` where none is yet:
 *  one shape (docs/engine/rules-across-files.md, "No garbage in a frame"). */
type ImageScope = {
  device: GPUDevice
  layouts: ReturnType<typeof stepLayouts>
  arenas: Arenas
  made: ReturnType<typeof createPoolStates<PoolState>>
  drawn: ReturnType<typeof createWebgpuParticleDraw>
  pipelines: ReturnType<typeof createStepPipelines>
  records: ReturnType<typeof createStepRecords>
  slots: ReturnType<typeof createStepSlots>
  lay: LayoutScope
  rounds: RoundRun[]
  counts: ReturnType<typeof createPoolCounts>
  sorts: ReturnType<typeof createPoolSorts>
  pass: LazyComputePass
  view: ReturnType<typeof cullView>
  seen?: SeenView
  depth: ReturnType<typeof depthGroup>
  plan: ReturnType<typeof createStepPlanner>
  binds: (pool: ParticlePool) => boolean
  reframed: PoolState[]
  reframeSlots: number[]
  reframes: number
}

/**
 * The WebGPU particle step: one compute pass, timed under `PARTICLES_PASS`, where the moving pools
 * take their steps of the image (`poolStep.ts`) — one, or as many as the time asked ahead needs —,
 * every pool of one arena (`arena.ts`) and one set of modules (`moduleSet.ts`) at once: round after
 * round, each arena's plan lays its sets' windows in workgroups, each set's live windows step in one
 * dispatch — its workgroups the plan's, read by the GPU (`dispatchWorkgroupsIndirect`), never by the
 * CPU —, each set's births in one, and one `bound` folds every pool's into the window the draw reads
 * its indirect arguments from (`stepWgsl.ts`, folded by subgroup where the device has them;
 * `stepEncode.ts`); a counted pool's live slots tallied by its last step (`poolCount.ts`); then the
 * sorted pools' sorts (`poolSort.ts`). The dispatches grow with the arenas and their sets of
 * modules, not with the pools. Every step's words are an entry of one buffer, written once an image
 * (`roundLayout.ts`). A pool restarted, or whose time ahead skipped what leaves nothing alive, has
 * its window emptied by the queue first — the latter its slots cleared too, ahead of the pass. A
 * pool's place is taken in an arena the first time it moves — one past what one arena binds is
 * refused by name (`PARTICLE_CAPACITY`), told once —, none while the view culls it to clear
 * (`ParticlePool.cleared`), given back then. The births are drawn on the GPU from their numbers: the
 * processor writes the steps' words alone, and the modules' words when the page changed them
 * (`poolModules.ts`). The pipelines compile in the background; until a pool's arrive it is not
 * taken, so its births and its time ahead wait. `fail` hears a pipeline that could not be made, and
 * the pools that need it are then `refused`. `clipping`, the way the draw cuts at a view's plane
 * (`../../../gpu/core/clipDistances.ts`).
 */
export function createWebgpuParticles(
  device: GPUDevice,
  fail: (error: unknown) => void,
  clipping?: Clipping,
) {
  const layouts = stepLayouts(device)
  const most = arenaSlots(storageBufferCap(device.limits)),
    told = new WeakSet<ParticlePool>()
  const arenas = createArenas(device, most),
    empty = emptyBuffer(device)
  const made = createPoolStates<PoolState>(
    (pool) => makeState(device, arenas, pool),
    (kept) => (freeState(device, arenas, kept), drawn.forget(kept)),
  )
  const drawn = createWebgpuParticleDraw(device, made.peek, fail, empty, clipping)
  const counts = createPoolCounts(device),
    pipelines = createStepPipelines(device, layouts, fail),
    records = createStepRecords(),
    slots = createStepSlots(device)
  const binds = (pool: ParticlePool) => bindsState(pool, most, told, fail)
  const scope: ImageScope = {
    ...{ device, layouts, arenas, made, drawn, pipelines, records, slots, counts, binds },
    lay: { slots, stepped: { slots: 0 }, viewProj: undefined, drawn: undefined },
    rounds: [],
    sorts: createPoolSorts(device, slots),
    pass: new LazyComputePass(PARTICLES_PASS),
    view: cullView(),
    seen: undefined,
    depth: depthGroup(device, layouts.depthLayout),
    ...{ reframed: [], reframeSlots: [], reframes: 0 },
    plan: createStepPlanner({
      ...{ device, arenas, pipelines, records, counts, of: made.of },
      seen: () => scope.seen,
      holds: (pool) => binds(pool) && sharesHold(pool, fail),
      ready: (pool, kept) => readyPool(scope, pool, kept),
    }),
  }
  return {
    /** Steps `pools` in `encoder`, culled against the image's view where it has one (`seen`): the
     *  world's `viewProj`, its `eye` and its clock `time`. Returns the dispatches encoded. */
    run: (pools: readonly ParticlePool[], encoder: GPUCommandEncoder, seen?: SeenView) =>
      stepImage(scope, pools, encoder, seen),
    /** The image that stepped the pools is submitted: their counts map. */
    submitted: counts.submitted,
    draw: drawn.draw,
    ...{ landed: drawn.landed, askRouted: drawn.askRouted },
    askHoldout: drawn.askHoldout,
    askPictures: drawn.askPictures,
    /** The programs of the keys the pools sort by, known ahead (`PoolSorts.ask`). */
    askSorts: scope.sorts.ask,
    dispose() {
      made.dispose()
      drawn.dispose()
      arenas.dispose()
      slots.dispose()
      counts.dispose()
      retire(device, empty)
    },
  }
}

/** `pool` readied for the image before its steps, stepped or not, `kept` its state where it has
 *  one: culled or woken from the image's view — one with none culled before one is made, so an
 *  effect culled from its birth holds no place —, its rate's share at the world's effects quality
 *  taken, its window emptied at a restart, its place brought to the capacity the page last gave the
 *  pool — one no arena binds left to the plan, which refuses the pool — and its particles listed
 *  for re-expression where its space switched (`poolReshape.ts`), its modules brought to the page's
 *  last change; its place given back where the view culls it to clear (`ParticlePool.cleared`).
 *  Returns the state it still holds. */
function readyPool(scope: ImageScope, pool: ParticlePool, kept: PoolState | undefined) {
  if (!kept) {
    if (scope.seen) cullUnheld(pool, scope.view)
    return undefined
  }
  if (scope.seen) cullPool(pool, kept.ring, scope.view)
  else shareInto(kept.ring, pool)
  if (pool.cleared) {
    uncounted(pool, kept)
    scope.made.drop(pool)
    return undefined
  }
  const { device, lay } = scope
  if (restarted(pool, kept.ring)) emptyWindow(device, pool, kept)
  if (kept.capacity !== pool.capacity && scope.binds(pool))
    reshapeState(device, scope.arenas, pool, kept)
  if (reframeState(scope.slots, lay.stepped.slots, pool, kept)) {
    scope.reframed[scope.reframes] = kept
    scope.reframeSlots[scope.reframes++] = lay.stepped.slots++
  }
  return refreshModules(device, kept, pool)
}

/** The image's steps of `pools` in `encoder`, seen by `seen`: each pool readied, its picture brought
 *  up to date, its steps planned and its sort listed; the steps laid into the image's words, then
 *  the sorts', after theirs; the arenas' carries and clears encoded; then the pass. Returns the
 *  dispatches. */
function stepImage(
  scope: ImageScope,
  pools: readonly ParticlePool[],
  encoder: GPUCommandEncoder,
  seen?: SeenView,
) {
  const { records, counts, sorts, made, drawn, lay } = scope
  records.clear()
  ;(scope.reframed as unknown[]).fill(undefined, 0, scope.reframes)
  lay.stepped.slots = scope.reframes = 0
  counts.begin()
  sorts.begin(seen)
  const counting = counts.ready()
  scope.seen = seen
  if (seen) seeView(scope.view, seen)
  const common = scope.pipelines.common()
  for (let at = 0; at < pools.length; at++) {
    const pool = pools[at],
      kept = readyPool(scope, pool, made.peek(pool))
    // A picture's levels are drawn by passes of their own, ahead of the step's and the draw's; their
    // program swapped in under the image's gate. An image without a view draws none.
    if (seen && kept && (pool.spawn.flipbook || kept.pictureOf))
      drawn.picture(pool, kept, encoder, seen.gate)
    // Until the plan and the bound land, every pool's births and time wait.
    if (common !== undefined) scope.plan(pool, kept, common, counting)
    // A sorted pool is sorted each image it draws, stepped or not; a state made this image is
    // sorted from its next.
    if (kept?.look.sorted) sorts.take(pool, kept)
  }
  const count = layImage(scope)
  sorts.lay(lay.stepped)
  made.keep(pools)
  scope.arenas.prepare(encoder)
  if (!common || (!count && !sorts.any && !scope.reframes)) return 0
  return encodeImage(scope, encoder, common, count)
}

/** The image's records laid into its words after the slots taken so far, by arena, round and set.
 *  Returns the rounds laid. */
function layImage(scope: ImageScope) {
  const { records, arenas, rounds, lay, seen } = scope
  if (!records.count) return 0
  lay.viewProj = seen?.viewProj
  lay.drawn = seen?.drawn
  return layRounds(lay, records.records, records.ordered(arenas.list), rounds)
}

/** The image's pass in `encoder`: its words sent, the counts cleared ahead, the arenas' groups made,
 *  its re-expressions first (`poolReshape.ts`), its `count` rounds of steps, its sorts, then its
 *  counts copied. Returns the dispatches. */
function encodeImage(
  scope: ImageScope,
  encoder: GPUCommandEncoder,
  common: CommonPipelines,
  count: number,
) {
  const { device, layouts, counts, sorts, slots, lay, pass, arenas, rounds, seen } = scope
  slots.send(lay.stepped.slots, WORDS_PAST)
  counts.clear(encoder)
  for (let at = 0; at < arenas.list.length; at++)
    arenaGroups(device, layouts, arenas.list[at], slots, counts.words)
  const computing = pass.begin(encoder).pass
  const depth = scope.depth(seen?.depth, slots)
  const dispatches =
    encodeReframes(computing, common.reframe, scope, slots) +
    encodeSteps(computing, common, slots, depth, rounds, count) +
    sorts.encode(computing)
  pass.end()
  counts.copy(encoder)
  return dispatches
}

/** The renderer's particles on one device (`createWebgpuParticles`). */
export type WebgpuParticles = ReturnType<typeof createWebgpuParticles>
