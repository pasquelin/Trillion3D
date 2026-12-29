import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import { boxTransform } from '../../../../math/src/geometry/box.ts'
import { rowParked } from '../rows/rows.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** True when the session takes nothing any more: no device, a lost or disposed one (a dispose
 *  marks it lost first), or no page pool. A session whose cut selects nothing — opened on a scene
 *  of no shape and no model — takes content all the same: the cut made over what joins it is its
 *  first (`startGrownCut`). */
export const shut = ({ gpu, run }: Pick<WebgpuPagesRuntime, 'gpu' | 'run'>) =>
  !gpu.device || run.lost || !gpu.cache

/** Whether a growth is under way: a cut over the roots that joined asked, being made, or made and
 *  not adopted yet (`startGrownCut`, `adoptGrownCut`). */
export const growthInFlight = (growth: WebgpuPagesRuntime['growth']) =>
  !!growth && (growth.asked || !!growth.making || !!growth.ready)

/** Whether a root its owner shows, its box one `holds` keeps — any, without —, waits for a cut
 *  asked, being made or made: an image soon draws it. None where the device refused that cut, nor for one still hidden — a mesh's own cut,
 *  its stand-in drawn meanwhile. */
export const shownRootWaits = (
  growth: WebgpuPagesRuntime['growth'],
  holds?: (box: ArrayLike<number>) => boolean,
) =>
  growthInFlight(growth) &&
  growth!.roots.some(({ placement, localBox, world }) => {
    if (rowParked(placement)) return false
    if (!holds || !localBox) return true
    boxTransform(worldBox, 0, localBox, 0, world.elements)
    return holds(worldBox)
  })
const worldBox = new Float64Array(6)

/** Whether roots of `source`, let go, wait for the cut that takes them: noted then, they leave
 *  before that cut is packed, or as it is adopted (`leavingRoots.ts`). */
export function leavesWaiting({ growth }: WebgpuPagesRuntime, source: DrawSource) {
  if (!growth?.roots.some((root) => root.placement?.rows === source.rows)) return false
  ;(growth.leaving ??= new Set()).add(source)
  return true
}

/** The growth of `rt`, begun when none is (`webgpuGrowth.ts`). */
export const growing = (rt: WebgpuPagesRuntime) =>
  (rt.growth ??= { roots: [], copies: [], appended: 0, asked: false })

/** The session asks for a cut that can take the groups above its instances' roots, over the roots
 *  it holds: the running cut's node table has no room for the node of one, or the leaves of its
 *  placement tree hold no ball for it, its packing having named none
 *  (`GpuSelection.rootParentWorld`). Taken at the next frame entry, a burst of them making one cut
 *  (`startGrownCut`). */
export function askNodeRoom(rt: WebgpuPagesRuntime) {
  const growth = growing(rt)
  growth.asked = true
  growth.starved = true
}
