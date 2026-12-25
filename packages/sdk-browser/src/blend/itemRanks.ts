/**
 * THE TRANSPARENT PASS AT A COMPACTION OF THE SESSION'S RANKS (`../placement/ranks/rankMap.ts`),
 * between two images, while the old ranks stand. The items let go for good (`BlendGpuItem.left`)
 * leave the pass and their copies the session's list (`setup.blendCopies`); those that stay take the
 * first ranks in their order, and what names an item by its rank or counts them follows: the draw
 * list, the retired and the transmissive ones, the index by node, the walks that skip a retired item
 * (`retireRevision`), the deformed transparent rows. The transparent table is the one an open of the
 * items and roots that stay makes, made in place (`TransparentTable.renumber`), its rows written
 * again into the compaction's buffers (`TransparentCompaction.rewrite`), every corner of the
 * occlusion test derived again, the entries' identity written again. Once the lists follow, the
 * scene buffers are mounted over the items that stay as at a growth (`followItemRanks`): the statics,
 * the records, the plan and the expansion — let go where none stays. O(items + entries), once a
 * compaction.
 */
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { idleTooLong } from '../gpu/core/idleKeep.ts'
import type { BlendCopy } from '../geometry/cluster/blendCopyContract.ts'
import {
  compactList,
  holdRanks,
  type RankMap,
  type Renumbering,
} from '../placement/ranks/rankMap.ts'
import { appendAll } from '../../../math/src/sequence/lists.ts'
import { partitionBy } from '../../../math/src/select.ts'
import { drawnBlendItems } from './drawnItems.ts'
import { disposeBlendResources, mountBlendResources } from './resources.ts'
import { refreshBlendScene } from './sceneRefresh.ts'
import type { BlendGpuItem, WebgpuBlendState } from './state.ts'

/** The copies of the items let go leave `copies`, the others in their order: those of the items
 *  that stay, and those still waiting to join. */
function leaveCopies(copies: BlendCopy[], items: readonly BlendGpuItem[]) {
  const gone = new Set<BlendCopy | undefined>()
  for (const item of items) if (item.left) gone.add(item.copy)
  copies.length = partitionBy(copies, copies.length, (copy) => !gone.has(copy))
}

/** The table at the items and pages `map` keeps, its rows written again into the compaction's
 *  buffers, every corner of the occlusion test derived again from them at the next image, and the
 *  entries' identity written again. */
function renumberEntries(blendState: WebgpuBlendState, map: RankMap) {
  const { table, occlusionMoved } = blendState
  if (!table) return
  table.renumber(map.items, map.packed)
  blendState.compaction?.rewrite()
  blendState.dirtySpans.clear()
  blendState.occlusionEpoch = -1
  occlusionMoved.from = Infinity
  occlusionMoved.to = -1
  blendState.occlusionPosed.clear()
  blendState.diagnosticMode = undefined
}

/** How many of `items` `has` says. */
const countOf = (items: readonly BlendGpuItem[], has: (item: BlendGpuItem) => unknown) =>
  items.reduce((count, item) => count + (has(item) ? 1 : 0), 0)

/** The transparent pass of `rt` follows every compaction of its ranks (see the module's note). */
export function holdItemRanks(
  rt: Pick<WebgpuPagesRuntime, 'layout' | 'blendState' | 'setup' | 'vis'>,
) {
  holdRanks(rt.layout, 'blendItems', (map) => {
    const { blendState } = rt,
      items = blendState.blendGpu
    leaveCopies(rt.setup.blendCopies, items)
    renumberEntries(blendState, map)
    compactList(items, map.items)
    blendState.visibleBlend.length = 0
    appendAll(blendState.visibleBlend, items)
    blendState.retiredItems = countOf(items, (item) => item.retired)
    blendState.transmissive = countOf(items, (item) => item.transmissive)
    blendState.keyMoved.from = Infinity
    blendState.keyMoved.to = -1
    blendState.blendIndex.revision++
    blendState.retireRevision++
    if (rt.vis.deformedEntries) rt.vis.deformedEntries.stale = true
  })
}

/** The scene buffers let go while the pass draws no item, and what the pass is compiled for written
 *  again: the switches of the retired items that stand, noted first so that one drawn again mounts
 *  the buffers anew (`followDrawnItems`), none where no item stands (`refreshBlendScene`). */
function letSceneGo(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { blendState } = rt
  disposeBlendResources(blendState)
  blendState.parkedUnmounted = blendState.blendGpu.length > 0
  blendState.undrawnSince = undefined
  refreshBlendScene(rt, device)
}

/** The scene buffers mounted over the items that stay once the lists follow a compaction that let
 *  some go (`items`), as a growth mounts them; let go where none stays drawn (`letSceneGo`),
 *  the lists written again without the items gone where they were let go before. None where none were mounted. */
export function followItemRanks(rt: WebgpuPagesRuntime, items: Renumbering) {
  const { blendState } = rt,
    device = rt.gpu.device
  if (!device || !(blendState.itemBuffer || blendState.parkedUnmounted)) return
  if (items.kept === items.before) return
  if (drawnBlendItems(blendState) > 0) return mountBlendResources(rt, device)
  letSceneGo(rt, device)
}

/** At an image's entry: the scene buffers let go once every item standing stayed retired — removed or
 *  parked, none drawn, their ranks held till a compaction — for the images a resource is kept (`idleTooLong`:
 *  one that goes opaque and back remakes nothing), as a compaction that keeps such items
 *  alone lets them go at once (`followItemRanks`), and mounted again over every item once one is drawn again. */
export function followDrawnItems(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { blendState } = rt
  if (drawnBlendItems(blendState) > 0) {
    blendState.undrawnSince = undefined
    if (blendState.parkedUnmounted) mountBlendResources(rt, device)
  } else if (blendState.itemBuffer && blendState.blendGpu.length) {
    const since = (blendState.undrawnSince ??= rt.run.frame)
    if (idleTooLong(rt.run.frame, since)) letSceneGo(rt, device)
  }
}
