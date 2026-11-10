// The pools an image draws and their order (`gpu/webgpuParticleDraw.ts`): by their sort priority, the
// lower behind, then far to near from the eye by origin, one emitter's smoke over the one behind it,
// nothing sorted within a pool (a sorted pool sorts itself, `gpu/poolSort.ts`).
import { distanceSqVector3 } from '../../../math/src/vector/vector.ts'
import type { ParticlePool } from '../../../sdk-core/src/fluids/particles.ts'
import { translucencyPassBit } from '../blend/translucencyPasses.ts'

type Vec = ArrayLike<number>

/** Each listed pool's key, and the lists a merge writes into, kept from image to image. */
const keys: number[] = [],
  spareKeys: number[] = [],
  spare: ParticlePool[] = []

/** Whether `pool` draws: it has particles alive — paused or not —, in one of the set of passes
 *  `passes` (`translucencyPassBit`) where one is given. */
const drawsPool = (pool: ParticlePool, passes?: number) =>
  !pool.refused &&
  pool.liveFor > 0 &&
  (!passes || (passes & translucencyPassBit(pool.spawn.translucencyPass)) !== 0)

/** Whether one of `pools` draws (`drawsPool`). */
export function anyDrawn(pools: readonly ParticlePool[], passes?: number) {
  for (const pool of pools) if (drawsPool(pool, passes)) return true
  return false
}

/** Sorts the first `n` of `items` by their `keys`, the largest first, those of one key in the order
 *  they came: merges of runs doubling in width through the spare lists — `n · log₂ n` steps however
 *  the pools lie, nothing allocated once the lists have grown. Returns the list holding them. */
function sortLargestFirst(items: ParticlePool[], n: number) {
  let from = items,
    fromKeys = keys,
    to = spare,
    toKeys = spareKeys
  for (let width = 1; width < n; width *= 2) {
    for (let lo = 0; lo < n; lo += 2 * width) {
      const mid = Math.min(lo + width, n),
        hi = Math.min(lo + 2 * width, n)
      for (let i = lo, j = mid, k = lo; k < hi; k++) {
        const right = j < hi && (i >= mid || fromKeys[j] > fromKeys[i])
        const at = right ? j++ : i++
        to[k] = from[at]
        toKeys[k] = fromKeys[at]
      }
    }
    const held = from,
      heldKeys = fromKeys
    from = to
    fromKeys = toKeys
    to = held
    toKeys = heldKeys
  }
  return from
}

/** Sorts the first `n` of `into` by their `keys`, the largest first (`sortLargestFirst`), in place. */
function sortInPlace(into: ParticlePool[], n: number) {
  const sorted = sortLargestFirst(into, n)
  for (let k = 0; sorted !== into && k < n; k++) into[k] = sorted[k]
}

/** The pools that draw (`drawsPool`), in `into`, by their sort priority — the lower behind —, then
 *  far to near from `eye` by origin: one emitter's smoke over the one behind it, nothing sorted
 *  within a pool, nothing allocated. */
export function drawOrder(
  pools: readonly ParticlePool[],
  eye: Vec,
  into: ParticlePool[],
  passes?: number,
) {
  let n = 0,
    prioritized = false
  for (const pool of pools) {
    if (!drawsPool(pool, passes)) continue
    keys[n] = distanceSqVector3(pool.origin, eye)
    if (pool.spawn.sortPriority) prioritized = true
    into[n++] = pool
  }
  into.length = n
  sortInPlace(into, n)
  // Sorted again, stably, by their priorities, the lowest first, where one is not 0: those of one
  // priority stay far to near. An image of none pays nothing for them.
  if (prioritized) {
    for (let k = 0; k < n; k++) keys[k] = -(into[k].spawn.sortPriority ?? 0)
    sortInPlace(into, n)
  }
  // The spare list lets go of the pools it held, its length kept.
  ;(spare as unknown[]).fill(undefined, 0, n)
  return into
}
