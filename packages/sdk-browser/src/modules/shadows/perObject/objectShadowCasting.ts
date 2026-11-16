import { resized } from '../../../../../math/src/sequence/resized.ts'
import { itemNode } from '../../../blend/items.ts'
import { asksTransparentShadow } from '../../../materials/surface/transparentShadow.ts'
import type { TranslucentCaster } from '../../../lighting/shadows/perObject/translucentCasters.ts'
import type { BlendGpuItem } from '../../../blend/state.ts'
import type { TransparentTable } from '../../../blend/transparent/table.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'

/** What the casting walk of the translucent object shadows' depth pass fills (`objectShadowDepths.ts`,
 *  `writeObjects`): each caster's node to its place in the list, each item's caster (its place plus
 *  one, 0 for none), and each caster's range of finest clusters and the cursor it is filled by. */
export type CastingState = {
  placeOf: Map<Object3D, number>
  casting: Uint32Array<ArrayBuffer>
  ranges: Uint32Array<ArrayBuffer>
  cursors: Uint32Array<ArrayBuffer>
}

/** `visit` called for each finest-level cluster of `item`: the entries of its range of `table` that
 *  are of level 0, what a draw of the whole object from the light keeps. */
export function forFinest(
  table: TransparentTable,
  item: BlendGpuItem,
  visit: (entry: number) => void,
) {
  if (item.pagedIndex === undefined) return
  const first = table.itemRanges[item.pagedIndex * 2]!
  const held = table.itemRanges[item.pagedIndex * 2 + 1]!
  for (let e = first; e < first + held; e++) if (table.isFinest(e)) visit(e)
}

/**
 * Which caster of `casters` each of `items` casts for, and how many finest clusters each caster's
 * range holds, into `state`: a surface casts by its own ask, or by its node's volumetric switch
 * while those cast (`volumetric`) — on a node that holds a pane, the pane alone casts by its ask.
 * An item a class move retired casts nothing: its node casts by the surface it wears, once.
 */
export function countCasting(
  state: CastingState,
  items: readonly BlendGpuItem[],
  casters: readonly TranslucentCaster[],
  volumetric: boolean,
  table: TransparentTable,
) {
  const { placeOf } = state
  placeOf.clear()
  casters.forEach((caster, place) => placeOf.set(caster.node, place))
  state.casting = resized(state.casting, items.length)
  state.ranges = resized(state.ranges, casters.length * 2)
  state.cursors = resized(state.cursors, casters.length)
  const { ranges, casting } = state
  ranges.fill(0, 0, casters.length * 2)
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    const place = item.retired ? undefined : placeOf.get(itemNode(item) as Object3D)
    const casts =
      place !== undefined &&
      (asksTransparentShadow(item.surface) || (casters[place]!.switched && volumetric))
    casting[i] = casts ? place + 1 : 0
    if (casts) forFinest(table, item, () => (ranges[place * 2 + 1] = ranges[place * 2 + 1]! + 1))
  }
}
