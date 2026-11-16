import { PAGED_SHADOW_LEVEL0_TEXELS } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { localMip } from '../denseLevels.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** A light's identity: the scene's id of it. */
type LightKey = string | number

/** A local light a frame draws in its classic shadow: its identity (stable from frame to frame, unlike its map ids), whether it is a spot light (else a point light) and the resolution it asks. */
export interface BudgetedLight {
  readonly key: LightKey
  readonly spot: boolean
  resolution: number
}

/** The mip each light drew in last frame, by its key: a change of it is a full redraw of the light's maps. */
export type HeldMips = Map<LightKey, number>
/** How many frames in a row each light was held back by the limit, by its key. */
export type HeldWaits = Map<LightKey, number>

/** The share of the drop to the new size that the desired resolution must have covered for a map to shrink: the guard band that keeps a light from changing size back and forth. */
const SHRINK_GUARD = 0.5

/**
 * The cap on the lights whose maps are drawn again in full because their resolution moved to another mip, per frame, point lights and spot lights each with their own limit
 * (`shadowMaxPointCacheUpdatesPerFrame`, `shadowMaxSpotCacheUpdatesPerFrame`; a negative limit is none). A light past its kind's limit keeps the resolution of its mip of last frame
 * for this one, so its cached maps stay valid; a light drawn for the first time is never held. A map shrinks only once the resolution asked has dropped half of the way to the new size.
 * The lights that wait longest are served first (the order of the lights breaks a tie), so that a light does not starve behind others that change every frame. `held` and `waits` are
 * updated to what the frame draws, and forget the lights not in `lights`.
 */
export function capResolutionChanges(
  lights: readonly BudgetedLight[],
  held: HeldMips,
  limitPoint: number,
  limitSpot: number,
  waits: HeldWaits = new Map(),
) {
  capChanging(listChanging(lights, held, waits), held, waits, limitPoint, limitSpot)
  forgetGone(lights, held, waits)
}

/** The lights of `lights` drawn before whose resolution moved to another mip, into `changing`, the longest waiting first, of two as
 *  long the first in `lights`: how many. */
function listChanging(lights: readonly BudgetedLight[], held: HeldMips, waits: HeldWaits) {
  let count = 0
  for (let i = 0; i < lights.length; i++) {
    const light = lights[i]!
    const before = held.get(light.key)
    if (before === undefined || before === localMip(light.resolution)) continue
    const wait = waits.get(light.key) ?? 0
    let j = count - 1
    for (; j >= 0 && (waits.get(changing[j]!.key) ?? 0) < wait; j--) changing[j + 1] = changing[j]
    changing[j + 1] = light
    count++
  }
  return count
}

/** The first `count` lights of `changing`, emptied as read, each kept at its mip of last frame past its kind's limit or inside the
 *  guard band of a shrink, a light held back past the limit waiting one frame more. */
function capChanging(
  count: number,
  held: HeldMips,
  waits: HeldWaits,
  limitPoint: number,
  limitSpot: number,
) {
  let points = 0
  let spots = 0
  for (let i = 0; i < count; i++) {
    const light = changing[i]!
    changing[i] = undefined
    const before = held.get(light.key)!
    const used = light.spot ? ++spots : ++points
    const limit = light.spot ? limitSpot : limitPoint
    const size = PAGED_SHADOW_LEVEL0_TEXELS >> before
    const next = PAGED_SHADOW_LEVEL0_TEXELS >> localMip(light.resolution)
    const over = limit >= 0 && used > limit
    const drop = (size - light.resolution) / (size - next)
    const guarded = !over && next < size && drop > 0 && drop < SHRINK_GUARD
    if (over || guarded) {
      light.resolution = size
      if (light.spot) spots--
      else points--
      if (over) waits.set(light.key, (waits.get(light.key) ?? 0) + 1)
    } else waits.delete(light.key)
  }
}

/** The lights gone forgotten: every entry of `held` and `waits` marked unseen, those of `lights` seen again — `held` at the mip
 *  each draws now —, the others dropped. */
function forgetGone(lights: readonly BudgetedLight[], held: HeldMips, waits: HeldWaits) {
  held.forEach(markUnseen)
  for (let i = 0; i < lights.length; i++) {
    const light = lights[i]!
    held.set(light.key, localMip(light.resolution))
  }
  held.forEach(dropUnseen)
  waits.forEach(markUnseen)
  for (let i = 0; i < lights.length; i++) {
    const wait = waits.get(lights[i]!.key)
    if (wait !== undefined && wait < 0) waits.set(lights[i]!.key, -1 - wait)
  }
  waits.forEach(dropUnseen)
}

/** The lights of a call that move to another mip (`capResolutionChanges`), the longest waiting first; emptied as they are read. */
const changing: (BudgetedLight | undefined)[] = frameRecord([])

/** Marks an entry of `table` unseen: its value as `-1 - value`, the values never negative between calls. */
function markUnseen(value: number, key: LightKey, table: Map<LightKey, number>) {
  table.set(key, -1 - value)
}

/** Drops an entry of `table` no light saw again (`markUnseen`). */
function dropUnseen(value: number, key: LightKey, table: Map<LightKey, number>) {
  if (value < 0) table.delete(key)
}
