/**
 * THE BLENDED PAGES OF AN HLOD ACTOR COME AND GO WITH ITS CELL'S RECORDS
 * (`../frame/prepare/lateActors.ts`). The items that draw them are the open's, one per blended
 * surface of the world's actors and placement of its model (`../geometry/hlod/worldRecords.ts`,
 * `wornRoots`): the draw order alone is laid again, as an open of the actors in lays it, between two
 * images. Nothing where the actor blends none.
 */
import type { PageRec } from '../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { growTransparentOcclusion } from './transparent/occlusionHost.ts'
import { mountBlendResources } from './resources.ts'
import { blendGeometry } from './prepare.ts'
import { readSpans } from './growth.ts'

/** The items whose surface no page had been read of take what its first pages carry
 *  (`BlendCopy.pageFlags`), read of `pages`. */
function learnFlags({ blendState }: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const flags = new Map<unknown, number>()
  for (const { transparent, material, geometryPage } of pages)
    if (transparent && geometryPage && !flags.has(material)) flags.set(material, geometryPage.flags)
  for (const item of blendState.blendGpu) {
    const { copy } = item,
      read = copy && flags.get(copy.surface)
    if (read === undefined || copy!.pageFlags !== undefined) continue
    copy!.pageFlags = read
    item.geometry = blendGeometry(copy!)
  }
}

/** The transparent pass draws the blended ones among `pages`, an actor's that came, or no more those
 *  that left. */
export function layLateBlend(rt: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const { blendState, layout } = rt,
    { table } = blendState,
    device = rt.gpu.device
  if (!device || !table?.pagedItems.length || !pages.some((page) => page.transparent)) return
  learnFlags(rt, pages)
  table.lay(layout.selectionRoots)
  readSpans(rt, 0)
  blendState.compaction?.relay()
  blendState.diagnosticMode = undefined
  growTransparentOcclusion(rt)
  mountBlendResources(rt, device)
}
