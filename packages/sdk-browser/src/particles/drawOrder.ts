// The pools an image draws and their order (`gpu/webgpuParticleDraw.ts`): by their sort priority, the
// lower behind, then far to near from the eye by origin, one emitter's smoke over the one behind it,
// the pools of one place — one effect's — by their sort order hint then their emitter's order, as
// Niagara draws a system's renderers; nothing sorted within a pool (a sorted pool sorts itself,
// `gpu/poolSort.ts`).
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
  for (let at = 0; at < pools.length; at++) if (drawsPool(pools[at], passes)) return true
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

/** Sorts the first `n` of `into` by `key`, the lowest first, those of one key kept in their order
 *  (`sortInPlace`). */
function sortLowestFirst(into: ParticlePool[], n: number, key: (pool: ParticlePool) => number) {
  for (let k = 0; k < n; k++) keys[k] = -key(into[k])
  sortInPlace(into, n)
}

const emitterOrderOf = (pool: ParticlePool) => pool.spawn.emitterOrder ?? 0,
  sortOrderHintOf = (pool: ParticlePool) => pool.spawn.sortOrderHint ?? 0,
  sortPriorityOf = (pool: ParticlePool) => pool.spawn.sortPriority ?? 0

/** The pools that draw (`drawsPool`), in `into`, by their sort priority — the lower behind —, then
 *  far to near from `eye` by origin: one emitter's smoke over the one behind it; those of one place
 *  — one effect's — by their sort order hint, then their emitter's order, the lower first, then in
 *  the order they came. Each key a stable sort of its own, the least first, each of the three but
 *  the distance taken only where a pool sets it: nothing sorted within a pool, nothing allocated. */
export function drawOrder(
  pools: readonly ParticlePool[],
  eye: Vec,
  into: ParticlePool[],
  passes?: number,
) {
  let n = 0,
    prioritized = false,
    ordered = false
  for (let at = 0; at < pools.length; at++) {
    const pool = pools[at]
    if (!drawsPool(pool, passes)) continue
    const { sortPriority, sortOrderHint, emitterOrder } = pool.spawn
    if (sortPriority) prioritized = true
    if (sortOrderHint || emitterOrder) ordered = true
    into[n++] = pool
  }
  into.length = n
  if (ordered) {
    sortLowestFirst(into, n, emitterOrderOf)
    sortLowestFirst(into, n, sortOrderHintOf)
  }
  // Each pool's squared distance to the eye, `distanceSqVector3`'s terms in its order, summed here,
  // no number returned by a call (docs/engine/rules-across-files.md, "No garbage in a frame").
  const ex = eye[0],
    ey = eye[1],
    ez = eye[2]
  for (let k = 0; k < n; k++) {
    const o = into[k].origin,
      dx = o[0] - ex,
      dy = o[1] - ey,
      dz = o[2] - ez
    keys[k] = dx * dx + dy * dy + dz * dz
  }
  sortInPlace(into, n)
  // Sorted again, stably, by their priorities, the lowest first, where one is not 0: those of one
  // priority stay far to near. An image of none pays nothing for them.
  if (prioritized) sortLowestFirst(into, n, sortPriorityOf)
  // The spare list lets go of the pools it held, its length kept.
  ;(spare as unknown[]).fill(undefined, 0, n)
  return into
}
