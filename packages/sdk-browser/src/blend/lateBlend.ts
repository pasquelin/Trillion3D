/**
 * THE BLENDED PAGES OF AN HLOD ACTOR COME AND GO WITH ITS CELL'S RECORDS
 * (`../frame/prepare/lateActors.ts`). The items that draw them are the open's, one per blended
 * surface of the world's actors and placement of its model (`../geometry/hlod/worldRecords.ts`,
 * `wornRoots`): the draw order alone is laid again, as an open of the actors in lays it, between two
 * images. Nothing where the actor blends none.
 */
import type { PageRec } from '../geometry/selection/types.ts'
import type { BlendCopy } from '../geometry/cluster/blendCopyContract.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { growTransparentOcclusion } from './transparent/occlusionHost.ts'
import { mountBlendResources } from './resources.ts'
import { blendGeometry } from './prepare.ts'
import { readSpans } from './growth.ts'

/** The copies whose surface no page had been read of take what its first pages carry
 *  (`BlendCopy.pageFlags`), read of `pages`: the items drawn, and those waiting for a cut. */
function learnFlags({ blendState, growth }: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const flags = new Map<unknown, number>()
  for (const { transparent, material, geometryPage } of pages)
    if (transparent && geometryPage && !flags.has(material)) flags.set(material, geometryPage.flags)
  const learns = (copy: BlendCopy | undefined) => {
    const read = copy && flags.get(copy.surface)
    if (read === undefined || copy!.pageFlags !== undefined) return false
    copy!.pageFlags = read
    return true
  }
  for (const copy of growth?.copies ?? []) learns(copy)
  for (const item of blendState.blendGpu)
    if (learns(item.copy)) item.geometry = blendGeometry(item.copy!)
}

/** The transparent pass draws the blended pages the actors have now, `pages` those of them that came
 *  since it was last laid: once an image, however many came or left. */
export function layLateBlend(rt: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const { blendState, layout } = rt,
    { table } = blendState,
    device = rt.gpu.device
  learnFlags(rt, pages)
  if (!device || !table?.pagedItems.length) return
  table.lay(layout.selectionRoots)
  readSpans(rt, 0)
  blendState.compaction?.relay()
  blendState.diagnosticMode = undefined
  growTransparentOcclusion(rt)
  mountBlendResources(rt, device)
}
