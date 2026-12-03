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
