import { boxGroundDistance } from '../../../math/src/geometry/boxDistance.ts'

/**
 * WHICH COMPONENTS A TERRAIN HOLDS: those whose box, seen from above, lies within `loadingRange` of
 * one of its streaming sources — every view's eye, and the points a page names (a player) —, as the
 * reference's world partition streams a landscape's proxies by a grid's loading range on the
 * ground (`../geometry/partition/source.ts`, `hashSet`). A component held is let go only past the
 * range and `UNLOAD_MARGIN` of it more, so a source on the edge does not load and drop it at every
 * step. An infinite range holds every component.
 */

/** The share of the loading range a held component may stray past it before it is let go. */
const UNLOAD_MARGIN = 0.1

/**
 * Whether the component boxed by `box` at `o` (six numbers, local) is held: `held` it is now, within
 * `range` of one of `sources` (x, z pairs, local); past it by `UNLOAD_MARGIN` to let go one held.
 */
export function holdsAt(
  box: ArrayLike<number>,
  o: number,
  sources: ArrayLike<number>,
  count: number,
  range: number,
  held: boolean,
) {
  if (range === Infinity) return true
  const reach = held ? range * (1 + UNLOAD_MARGIN) : range
  for (let s = 0; s < count; s++)
    if (boxGroundDistance(box, o, sources[2 * s], sources[2 * s + 1]) <= reach) return true
  return false
}
