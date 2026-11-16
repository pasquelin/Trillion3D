// A pool's steps of an image (`webgpuParticles.ts`): what the processor counted for it — bursts, the
// world's time, time asked ahead, a restart (`../../../../../sdk-core/src/modules/particles/particles.ts`) — turned
// into steps of a fifteenth of a second at most, the rate's births counted at each, each step's ring
// slots, birth numbers and clock the renderer's own: the GPU never waits for the processor, and a
// pool replays the same effect from a restart, however its steps fall on the images. A fractional
// number crosses no call a step: V8 boxes one a call it does not inline takes or gives, a heap
// allocation each time (`../../../../../sdk-core/src/world/sequence/registers.ts`).
import {
  MAX_STEP,
  type ParticlePool,
} from '../../../../../sdk-core/src/modules/particles/particles.ts'

/** Steps one pool takes in one image at the most: time asked ahead past them is taken by the next
 *  images (Niagara's seek, spread under its `MaxSimTime`). The rounds of an image's pass, too
 *  (`stepRecords.ts`). */
export const MOST_STEPS = 64

/** One step: `count` births land from ring slot `first`, the first of them birth number `born`, then
 *  live ones move `dt` s; `from` is where the emitter stood at the world's previous frame for the
 *  image's first step (`ParticlePool.stood`), where it stands for the next; `clock` the seconds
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
 *  the restarts it was emptied at, and the world's time the view last saw it. */
export type PoolRing = {
  cursor: number
  born: number
  clock: number
  owed: number
  share: number
  restarts: number
  seen: number
}

/** A ring at its start. */
export const ringOf = (pool: ParticlePool): PoolRing => ({
  cursor: 0,
  born: 0,
  clock: 0,
  owed: 0,
  share: 1,
  restarts: pool.restarts,
  seen: -Infinity,
})

/** Whether `pool` was restarted since `ring` last stepped it: the ring is then back at its start —
 *  births numbered from 0, the clock at 0 —, and its window is to be emptied on the GPU. */
export function restarted(pool: ParticlePool, ring: PoolRing) {
  if (ring.restarts === pool.restarts) return false
  ring.cursor = ring.born = ring.clock = ring.owed = 0
  ring.restarts = pool.restarts
  return true
}

/** One step of `step.dt` seconds, written into `step`: the rate's births over it (`ring.share` of
 *  them, the fraction owed carried, at most one step's births), the bursts asked, the ring's next
 *  slots and birth numbers. */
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
  ring.born = (ring.born + count) >>> 0
  ring.cursor = (ring.cursor + count) % pool.capacity
  ring.clock += step.dt
  pool.staged = 0
  pool.liveFor -= step.dt
  return step
}

/** The births `steps` whole steps of the rate take after the bursts staged, as `takeStep` numbers
 *  them one by one: the fraction owed carried, at most `emitPerFrame` a step — the first's beside
 *  the bursts, the rest of its room's dropped —, `ring.owed` left as they leave it. Their count, the
 *  bursts' among them. */
function skippedBirths(pool: ParticlePool, ring: PoolRing, steps: number) {
  const { rate = 0, active = true } = pool.spawn,
    most = pool.emitPerFrame,
    each = rate * ring.share * MAX_STEP
  if (!active || !(each > 0)) return pool.staged
  let owed = ring.owed + each
  const first = Math.min(Math.floor(owed), most),
    beside = Math.min(first, most - pool.staged)
  owed = Math.min(owed - first, 1)
  pool.dropped += first - beside
  let count = pool.staged + beside
  // A step's room or past it, the room takes each step's, the fraction owed held at one; below
  // it, the fraction carries whole, a sum within a rounding of a whole number that number.
  const rest = steps - 1
  if (each >= most) {
    count += rest * most
    owed = Math.min(owed + rest * (each - most), 1)
  } else {
    const total = owed + rest * each,
      whole = Math.floor(total + 1e-9)
    count += whole
    owed = Math.max(total - whole, 0)
  }
  ring.owed = owed
  return count
}

/** Skips the whole steps of the first of the `step.dt` seconds asked ahead that leave nothing
 *  alive at their end — every particle alive now dies in them, and so does every one born in them
 *  —, their births numbered as their steps would (`skippedBirths`) and their clock run without a
 *  step; `step.dt` is left with the seconds still to step, cut where stepping them all would cut
 *  them. Whether it skipped any: the pool's window is then to be emptied on the GPU. */
function skipDead(pool: ParticlePool, ring: PoolRing, step: ParticleStep) {
  const steps = Math.floor((step.dt - pool.spawn.lifetimeMost - MAX_STEP) / MAX_STEP + 1e-9),
    skip = steps * MAX_STEP
  if (!(steps > 0 && skip > pool.liveFor)) return false
  const count = skippedBirths(pool, ring, steps)
  pool.emitted += count - pool.staged
  ring.born = (ring.born + count) >>> 0
  ring.cursor = (ring.cursor + count) % pool.capacity
  ring.clock += skip
  step.from.set(pool.origin)
  pool.staged = 0
  pool.liveFor = 0
  step.dt -= skip
  return true
}

/** What a pool's steps of an image did: the steps taken, and whether its GPU window is to be
 *  emptied first, time skipped ahead. */
export type PoolSteps = { taken: number; emptied: boolean }

/** `MAX_STEP`, then a step's time within a rounding of it, taken whole: a time cut in steps leaves
 *  no sliver of a step behind. Read from this array as doubles: an imported number is a heap
 *  object, and a choice between it and a time computed here boxes the time, an allocation each
 *  step. */
const BOUNDS = Float64Array.of(MAX_STEP, MAX_STEP * (1 + 1e-9))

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
  const most = BOUNDS[0],
    whole = BOUNDS[1]
  step.dt = Math.min(pool.pending, most) + pool.ahead
  pool.pending = pool.ahead = 0
  step.from.set(pool.stood)
  // Only time asked ahead can outlast the particles: the skip's time handed in `step.dt`.
  out.emptied = step.dt > most && skipDead(pool, ring, step)
  let left = step.dt,
    taken = 0
  while ((left > 0 || (taken === 0 && pool.staged > 0)) && taken < MOST_STEPS) {
    step.dt = left <= whole ? left : most
    left -= step.dt
    took(takeStep(pool, ring, step))
    // The image's next steps stand where the emitter stands.
    step.from.set(pool.origin)
    taken++
  }
  if (left > 0) pool.ahead = left
  out.taken = taken
  return out
}
