// A pool's steps of an image planned (`webgpuParticles.ts`): its state made or brought to its
// modules where it moves, its pipelines landed, its scene depth where it collides; each step taken
// written into the next slot of the image's step slots, the pool listed for the image's pass, and
// its count asked where the page reads it.
import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { particleGroups } from './particlesWgsl.ts'
import { emptyWindow, uncounted } from './poolBuffers.ts'
import { writeStepWords, type PoolSight } from './stepWords.ts'
import { STEP } from './stepLayout.ts'
import { poolClip } from '../drawWords.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { refreshModules, type PoolBuffers, type PoolState } from './poolModules.ts'
import { planSteps, type ParticleStep, type PoolSteps } from './poolStep.ts'
import type { SteppedPools } from './stepEncode.ts'
import type { createStepPipelines } from './particleStep.ts'
import type { createPoolCounts } from './poolCount.ts'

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
}

/** The scene's depth of the image as a colliding step binds it: its group, made again when the
 *  image's depth is another view; none while the image has none. */
export function sceneDepth(device: GPUDevice, layout: GPUBindGroupLayout) {
  let seen: SeenView | undefined, held: GPUTextureView | undefined, made: GPUBindGroup | undefined
  return joined({
    see(next: SeenView | undefined) {
      seen = next
    },
    get viewProj() {
      return seen?.viewProj
    },
    get drawn() {
      return seen?.drawn
    },
    group() {
      const view = seen?.depth
      if (!view) return undefined
      if (view !== held) {
        held = view
        made = device.createBindGroup({
          label: `${PARTICLES_PASS} scene depth`,
          layout,
          entries: [{ binding: 0, resource: view }],
        })
      }
      return made
    },
  })
}

/** What plans the steps: the step's buffers (their device and slots among them), its pipelines,
 *  each pool's state (`of`), whether the device binds a pool's, the image's stepped pools, its
 *  counts and its scene depth, and what readies a state made this image (`ready`). */
export type PlanScope = {
  buffers: PoolBuffers
  pipelines: ReturnType<typeof createStepPipelines>
  of: (pool: ParticlePool) => PoolState
  holds: (pool: ParticlePool) => boolean
  stepped: SteppedPools
  counts: ReturnType<typeof createPoolCounts>
  depth: ReturnType<typeof sceneDepth>
  ready: (pool: ParticlePool, kept: PoolState) => PoolState | undefined
}

/** `pool`'s state where this image steps it — `held`, or made, its modules written —: it moves;
 *  one `bound` could not compile for, or the device cannot bind, is `refused`. */
function takes(
  scope: PlanScope,
  pool: ParticlePool,
  held: PoolState | undefined,
  bound: GPUComputePipeline | null,
) {
  if (!pool.moving) return undefined
  pool.refused = !bound || !scope.holds(pool)
  if (pool.refused) return undefined
  return held ?? refreshModules(scope.buffers, scope.of(pool), pool)
}

/** The planner of `scope`'s pools: `plan` plans a pool's steps of the image, each step taken
 *  written into the next slot (the view where it collides), its count asked where `counting`. */
export function createStepPlanner(scope: PlanScope) {
  const { buffers, stepped, counts } = scope,
    { device, slots } = buffers
  const step: ParticleStep = {
      first: 0,
      count: 0,
      dt: 0,
      born: 0,
      clock: 0,
      from: new Float64Array(3),
    },
    steps: PoolSteps = { taken: 0, emptied: false }
  let current: ParticlePool, sight: PoolSight | undefined
  const took = (taken: Readonly<ParticleStep>) => {
    const slot = stepped.slots++,
      groups = particleGroups(taken.count),
      words = slots.reserve(slot)
    writeStepWords(words, slots.base(slot), current, taken, groups, sight, scope.depth.drawn)
    stepped.births[slot] = groups
    stepped.offsets[slot] = slots.offset(slot)
  }
  /** Lists a counted `pool` stepped this image, its word in its last step's (`slot`) words. */
  const count = (pool: ParticlePool, kept: PoolState, slot: number, counting: boolean) => {
    if (!pool.counted || !counting) return
    slots.reserve(slot).uints[slots.base(slot) + STEP.at.tally] = counts.take(pool, kept, slot)
  }
  /** Plans `pool`'s steps of the image, its state `held`, where its pipelines have landed. */
  return (
    pool: ParticlePool,
    held: PoolState | undefined,
    bound: GPUComputePipeline | null,
    counting: boolean,
  ) => {
    const kept = takes(scope, pool, held, bound),
      set = kept && scope.pipelines.of(kept.stepKey, kept.stepModules)
    pool.refused ||= set === null
    if (!kept || !set) return
    // A state made this image is culled before its first step, given back where that clears it.
    if (!held && !scope.ready(pool, kept)) return
    if (!pool.moving) return
    sight = undefined
    if (set.collides) {
      // A colliding pool waits for an image with a depth to collide with, and its drawn size.
      if (!(kept.sceneDepth = scope.depth.group()) || !scope.depth.drawn) return
      sight = poolClip(pool, scope.depth.viewProj!)
    }
    const first = stepped.slots
    current = pool
    if (planSteps(pool, kept.ring, step, took, steps).emptied) emptyWindow(device, pool, kept)
    if (!steps.taken) return
    // Every particle dead at the image's end, counted or not: none alive, whatever came before.
    if (pool.liveFor <= 0) uncounted(pool, kept)
    stepped.states.push(kept)
    stepped.sets.push(set)
    stepped.firsts.push(first)
    stepped.counts.push(steps.taken)
    count(pool, kept, first + steps.taken - 1, counting)
  }
}
