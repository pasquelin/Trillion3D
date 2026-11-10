// A pool's steps of an image (`webgpuParticles.ts`): what the processor counted for it — bursts, the
// world's time, time asked ahead, a restart (`../../../../sdk-core/src/fluids/particles.ts`) — turned
// into steps of a fifteenth of a second at most, the rate's births counted at each, each step's ring
// slots, birth numbers and clock the renderer's own: the GPU never waits for the processor, and a
// pool replays the same effect from a restart, however its steps fall on the images. A fractional
// number crosses no call a step: V8 boxes one a call it does not inline takes or gives, a heap
// allocation each time (`../../../../sdk-core/src/world/sequence/registers.ts`).
import { MAX_STEP, type ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'

/** Steps one pool takes in one image at the most: time asked ahead past them is taken by the next
 *  images (Niagara's seek, spread under its `MaxSimTime`). */
const MOST_STEPS = 64

/** One step: `count` births land from ring slot `first`, the first of them birth number `born`, then
 *  live ones move `dt` s; `from` is where the emitter stood at the step before, `clock` the seconds
 *  stepped before it since the pool's start. */
export type ParticleStep = {
  first: number
  count: number
  dt: number
  born: number
  clock: number
  readonly from: Float64Array
}

/** What the renderer keeps of a pool's ring between steps: its next slot and birth number, the
 *  seconds stepped, the rate's fraction owed and the share of the rate it spawns (none while the
 *  view culls it, `poolCull.ts`, else its share at the world's effects quality, `qualityShare.ts`),
 *  the restarts it was emptied at, the world's time the view last saw it, and where the emitter
 *  stood at the last step. */
export type PoolRing = {
  cursor: number
  born: number
  clock: number
  owed: number
  share: number
  restarts: number
  seen: number
  readonly last: Float64Array
}

/** A ring at its start, the emitter at `pool`'s place. */
export const ringOf = (pool: ParticlePool): PoolRing => ({
  cursor: 0,
  born: 0,
  clock: 0,
  owed: 0,
  share: 1,
  restarts: pool.restarts,
  seen: -Infinity,
  last: Float64Array.from(pool.origin),
})

/** Whether `pool` was restarted since `ring` last stepped it: the ring is then back at its start —
 *  births numbered from 0, the clock at 0 —, and its window is to be emptied on the GPU. */
export function restarted(pool: ParticlePool, ring: PoolRing) {
  if (ring.restarts === pool.restarts) return false
  ring.cursor = ring.born = ring.clock = ring.owed = 0
  ring.restarts = pool.restarts
  ring.last.set(pool.origin)
  return true
}

/** One step of `step.dt` seconds, written into `step`: the rate's births over it (`ring.share` of
 *  them, the fraction owed carried, at most one step's births), the bursts asked, the ring's next
 *  slots and birth numbers, the place the emitter moves from. */
function takeStep(pool: ParticlePool, ring: PoolRing, step: ParticleStep) {
  const { rate = 0, active = true } = pool.spawn
  if (active && rate > 0) {
    ring.owed += rate * ring.share * step.dt
    const owed = Math.min(Math.floor(ring.owed), pool.emitPerFrame)
    ring.owed = Math.min(ring.owed - owed, 1)
    pool.birth(owed)
  }
  const count = pool.staged
  step.first = ring.cursor
  step.count = count
  step.born = ring.born
  step.clock = ring.clock
  step.from.set(ring.last)
  ring.last.set(pool.origin)
  ring.born = (ring.born + count) >>> 0
  ring.cursor = (ring.cursor + count) % pool.capacity
  ring.clock += step.dt
  pool.staged = 0
  pool.liveFor -= step.dt
  return step
}

/** Skips the first of the `step.dt` seconds asked ahead that leave nothing alive at their end —
 *  every particle alive now dies in them, and so does every one born in them —, counting their
 *  births and clock without a step; `step.dt` is left with the seconds still to step. Whether it
 *  skipped any: the pool's window is then to be emptied on the GPU. */
function skipDead(pool: ParticlePool, ring: PoolRing, step: ParticleStep) {
  const skip = step.dt - pool.spawn.lifetimeMost - MAX_STEP
  if (!(skip > pool.liveFor)) return false
  const { rate = 0, active = true } = pool.spawn
  const owed = ring.owed + (active ? rate * ring.share * skip : 0),
    count = Math.floor(owed) + pool.staged
  ring.owed = owed % 1
  pool.emitted += count - pool.staged
  ring.born = (ring.born + count) >>> 0
  ring.cursor = (ring.cursor + count) % pool.capacity
  ring.clock += skip
  ring.last.set(pool.origin)
  pool.staged = 0
  pool.liveFor = 0
  step.dt -= skip
  return true
}

/** What a pool's steps of an image did: the steps taken, and whether its GPU window is to be
 *  emptied first, time skipped ahead. */
export type PoolSteps = { taken: number; emptied: boolean }

/** A step's time within a rounding of `MAX_STEP` is taken whole: a time cut in steps leaves no
 *  sliver of a step behind. */
const WHOLE_STEP = MAX_STEP * (1 + 1e-9)

/**
 * `pool`'s steps of this image, each taken into `step` and handed to `took` before the next: its
 * time asked ahead (`ahead`), the world's time of the image folded into it — the seconds that leave
 * nothing alive skipped —, cut into steps of `MAX_STEP` at most, `MOST_STEPS` of them, the rest left
 * for the next image; else the image's own step, its time clamped to `MAX_STEP`, taken when it has
 * time or births.
 */
export function planSteps(
  pool: ParticlePool,
  ring: PoolRing,
  step: ParticleStep,
  took: (step: Readonly<ParticleStep>) => void,
  out: PoolSteps,
) {
  step.dt = Math.min(pool.pending, MAX_STEP) + pool.ahead
  pool.pending = pool.ahead = 0
  // Only time asked ahead can outlast the particles: the skip's time handed in `step.dt`.
  out.emptied = step.dt > MAX_STEP && skipDead(pool, ring, step)
  let left = step.dt,
    taken = 0
  while ((left > 0 || (taken === 0 && pool.staged > 0)) && taken < MOST_STEPS) {
    step.dt = left <= WHOLE_STEP ? left : MAX_STEP
    left -= step.dt
    took(takeStep(pool, ring, step))
    taken++
  }
  if (left > 0) pool.ahead = left
  out.taken = taken
  return out
}
