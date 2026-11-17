// A pool's steps of an image planned (`webgpuParticles.ts`): its state made or brought to its
// modules where it moves, its pipelines landed, the image's depth where it collides; each step taken
// kept among the image's records (`stepRecords.ts`) — laid and encoded with every other pool's of
// its arena and its set of modules (`roundLayout.ts`, `stepEncode.ts`) —, its window and its slots
// emptied where its time ahead skipped what leaves nothing alive, and its count asked where the page
// reads it.
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { emptyWindow, uncounted } from './poolBuffers.ts'
import { refreshModules, type PoolState } from './poolModules.ts'
import { planSteps, type ParticleStep, type PoolSteps } from './poolStep.ts'
import type { createStepPipelines, CommonPipelines, StepPipelines } from './particleStep.ts'
import type { createPoolCounts } from './poolCount.ts'
import type { createStepRecords, StepRecord } from './stepRecords.ts'
import type { Arenas } from './arenas.ts'

/** What the step reads of the image, beside what the draw reads (`ParticleView`): the world's
 *  view-projection, the eye and the world's clock in seconds, which the culling reads, and the
 *  scene's opaque depth and the size the image is drawn in at its top left (`gpu.targetSize`, the
 *  render scale's), which a colliding step reads (`collisionWgsl.ts`). */
export type SeenView = {
  viewProj: ArrayLike<number>
  eye: ArrayLike<number>
  time: number
  depth?: GPUTextureView
  drawn?: ArrayLike<number>
  /** The camera's world matrix, whose forward axis a sorted pool's depth is along (`poolSort.ts`). */
  world?: ArrayLike<number>
  /** The session's frame gate, which a sort's program swapped in tells as it lands (`poolSort.ts`); a view without one
   *  (a test's) reads whether the program is compiled alone. */
  gate?: LandingGate
}

/** What plans the steps: the device, the arenas, the step's pipelines, each pool's state (`of`),
 *  whether an arena binds a pool, the image's records, its counts and its view, and what readies a
 *  state made this image (`ready`). */
export type PlanScope = {
  device: GPUDevice
  arenas: Arenas
  pipelines: ReturnType<typeof createStepPipelines>
  of: (pool: ParticlePool) => PoolState
  holds: (pool: ParticlePool) => boolean
  records: ReturnType<typeof createStepRecords>
  counts: ReturnType<typeof createPoolCounts>
  seen: () => SeenView | undefined
  ready: (pool: ParticlePool, kept: PoolState) => PoolState | undefined
}

/** `pool`'s state where this image steps it — `held`, or made, its modules written —: it moves;
 *  one the plan and the bound could not compile for, or no arena binds, is `refused`. */
function takes(
  scope: PlanScope,
  pool: ParticlePool,
  held: PoolState | undefined,
  common: CommonPipelines | null,
) {
  if (!pool.moving) return undefined
  pool.refused = !common || !scope.holds(pool)
  if (pool.refused) return undefined
  return held ?? refreshModules(scope.device, scope.of(pool), pool)
}

/** Whether a colliding pool's image has a depth to collide with and its drawn size: it waits for
 *  one, its time kept. */
const seesDepth = (scope: PlanScope) => !!scope.seen()?.depth && !!scope.seen()?.drawn

/** The planner of `scope`'s pools: `plan` plans a pool's steps of the image, each kept as the
 *  record of its round, its last one's count asked where `counting`. */
export function createStepPlanner(scope: PlanScope) {
  const { records, counts } = scope
  const step: ParticleStep = {
      first: 0,
      count: 0,
      dt: 0,
      born: 0,
      clock: 0,
      from: new Float64Array(3),
    },
    steps: PoolSteps = { taken: 0, emptied: false }
  let kept: PoolState, pool: ParticlePool, set: StepPipelines, last: StepRecord | undefined
  const took = (taken: Readonly<ParticleStep>) => {
    last = records.take(kept, pool, set, last ? last.round + 1 : 0, taken)
  }
  /** Plans `pool`'s steps of the image, its state `held`, where its pipelines have landed. */
  return (
    planned: ParticlePool,
    held: PoolState | undefined,
    common: CommonPipelines | null,
    counting: boolean,
  ) => {
    const state = takes(scope, planned, held, common),
      pipelines = state && scope.pipelines.of(state.stepKey, state.stepModules)
    planned.refused ||= pipelines === null
    if (!state || !pipelines) return
    // A state made this image is culled before its first step, given back where that clears it.
    if (!held && !scope.ready(planned, state)) return
    if (!planned.moving || (pipelines.collides && !seesDepth(scope))) return
    kept = state
    pool = planned
    set = pipelines
    last = undefined
    if (planSteps(pool, kept.ring, step, took, steps).emptied) {
      emptyWindow(scope.device, pool, kept)
      // Its particles lie in its slots as the skip found them, alive by their age: a window that
      // spans them again would step them. Cleared, they are dead, as the skipped steps leave them.
      scope.arenas.empty(kept)
    }
    if (!steps.taken) return
    // Every particle dead at the image's end, counted or not: none alive, whatever came before.
    if (pool.liveFor <= 0) uncounted(pool, kept)
    if (pool.counted && counting) last!.tally = counts.take(pool, kept)
  }
}
