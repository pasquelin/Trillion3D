import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { SIGHT, STEP } from './stepLayout.ts'
import { CURL_PERIOD } from './forcesWgsl.ts'
import type { ParticleStep } from './poolStep.ts'
import { turnedBack } from '../drawWords.ts'
import { partialsAt } from './arena.ts'
import type { PoolState } from './poolModules.ts'

const at = STEP.at
const turned = new Float64Array(3)
const UNTURNED = [0, 0, 0, 1] as const,
  EAST = [1, 0, 0] as const

/** Where step words are written: the same words seen as floats and as unsigned integers. */
export type StepTarget = { readonly floats: Float32Array; readonly uints: Uint32Array }
/** The view's clip matrix from a pool's frame and its inverse, which a colliding step reads the
 *  scene's depth by (`../drawWords.ts`, `poolClip`). */
export type PoolSight = { readonly clip: Float64Array; readonly unclip: Float64Array }

/** Writes the world vector `v` at word `to` of `floats`, turned into a local pool's frame; a world
 *  pool's as it is, word by word, no copy made. */
function vector(floats: Float32Array, pool: ParticlePool, v: readonly number[], to: number) {
  if (pool.space !== 'local') {
    for (let c = 0; c < 3; c++) floats[to + c] = v[c]
    return
  }
  floats.set(turnedBack(turned, pool.orientation, v), to)
}

/**
 * The step's words, the WGSL `Step` (`stepLayout.ts`), of one of `pool`'s steps, written into
 * `target` from word `base`, nothing allocated: the ring's births and the time; for a world-space
 * pool, where the emitter stood and stands from the pool's anchor, its turn, the share of its
 * velocity over the frame (`ParticlePool.span`) a newborn takes, the acceleration and the wind as
 * they are; for a local-space pool, the
 * emitter at zero, unturned, inheriting nothing, the acceleration and the wind turned into its
 * frame; and the curl noise's drift by the step's clock, in lattice cells, wrapped by the lattice's
 * period. `groups`, the births' workgroups `bound` folds; `drawn`, the size a colliding pool's image
 * is drawn in at the top left of the scene's depth.
 */
export function writeStepWords(
  target: StepTarget,
  base: number,
  pool: ParticlePool,
  step: Readonly<ParticleStep>,
  groups: number,
  drawn?: ArrayLike<number>,
) {
  const { floats, uints } = target,
    { origin, anchor, spawn } = pool,
    world = pool.space === 'world'
  vector(floats, pool, spawn.acceleration, base + at.acceleration)
  floats[base + at.dt] = step.dt
  uints[base + at.first] = step.first
  uints[base + at.count] = step.count
  uints[base + at.capacity] = pool.capacity
  uints[base + at.groups] = groups
  uints[base + at.born] = step.born >>> 0
  uints[base + at.seed] = pool.seed
  // The emitter's velocity over the frame's seconds, not over the step's, clamped after a stall.
  const share = world && pool.span > 0 ? (spawn.inheritVelocity ?? 0) / pool.span : 0
  for (let c = 0; c < 3; c++) {
    floats[base + at.stood + c] = world ? step.from[c] - anchor[c] : 0
    floats[base + at.stands + c] = world ? origin[c] - anchor[c] : 0
    floats[base + at.inherit + c] = (origin[c] - step.from[c]) * share
    const drift = (spawn.curlNoise?.pan?.[c] ?? 0) * step.clock * (spawn.curlNoise?.frequency ?? 1)
    floats[base + at.pan + c] = drift - Math.floor(drift / CURL_PERIOD) * CURL_PERIOD
  }
  floats.set(world ? pool.orientation : UNTURNED, base + at.orientation)
  vector(floats, pool, spawn.wind?.velocity ?? EAST, base + at.wind)
  if (!drawn) return
  floats[base + at.drawnWidth] = drawn[0]
  floats[base + at.drawnHeight] = drawn[1]
}

/** Writes where `kept`'s pool lies in its arena into its step's words at word `base` of `target`:
 *  its member, the first of its slots and of its partial windows, the first rows of its curves and
 *  of its mesh shape among the tables (0 for none: nothing reads them). */
export function writePlaceWords({ uints }: StepTarget, base: number, kept: PoolState) {
  uints[base + at.member] = kept.member
  uints[base + at.base] = kept.slots.start
  uints[base + at.partials] = partialsAt(kept.slots.start)
  uints[base + at.curves] = kept.curveRows?.start ?? 0
  uints[base + at.mesh] = kept.meshRows?.start ?? 0
}

/** Writes a colliding pool's view (`SIGHT`) into `target` from word `base`. */
export function writeSight({ floats }: StepTarget, base: number, sight: PoolSight) {
  floats.set(sight.clip, base + SIGHT.at.clip)
  floats.set(sight.unclip, base + SIGHT.at.unclip)
}
