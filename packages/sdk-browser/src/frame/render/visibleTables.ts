import { PAGE_INFO_STRIDE, VIS_MAX_PAGES } from '../../visibility/types.ts'
import { createBinStages, createGpuBins, type GpuBins } from '../../visibility/bins/bins.ts'
import { drawBatches } from '../../visibility/bins/contract.ts'
import { createGpuDecode } from '../../visibility/decode/decode.ts'
import { createClusterMeasure } from '../../geometry/dag/info/measure.ts'
import { constructGpuResources } from '../../gpu/core/deviceLedger.ts'
import { retire, retireDisposable } from '../../gpu/core/frameRetire.ts'
import { DAG_CLUSTER_TRIANGLES } from '../../../../sdk-core/src/page/format.ts'
import { pageTableBuffer } from './pageTable.ts'
import { uploadPlacementTables } from './placementTables.ts'
import { flushCoplanarLayers } from '../../placement/coplanar/sessionCoplanar.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { families } from '../../session/host/families.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** The decode and the stages of the bins asked, off the thread, at the frame's entry: the frame
 *  waits for them (`PreparedPipeline.ask`), and the measure of the clusters' edges with them; the
 *  decode of the copies, once their family arrived, swapped in ahead of the first copy drawn
 *  (`GpuDecode.compiled`): the session's first image waits for it, a later one is drawn with the
 *  plain decode in its stead (`decodeOf`) until it lands, its landing drawing the view again. */
export function askVisibleStages(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis } = rt
  vis.gpuDecode ??= createGpuDecode(device)
  if (families.modelCopies.arrived) {
    vis.gpuCopyDecode ??= createGpuDecode(device, true)
    vis.gpuCopyDecode.compiled(rt.run.gate, CAUSE.programLanded)
  }
  if (!vis.binStages || vis.binStages.layerSlots !== vis.drawLayerSlots)
    vis.binStages = createBinStages(device, vis.drawLayerSlots)
  vis.clusterMeasure ??= createClusterMeasure(device)
  vis.clusterMeasure.ask()
}

/** The corners of a DAG cache's widest cluster: the least the draw batches are opened for. */
const CLUSTER_MAX_CORNERS = 3 * DAG_CLUSTER_TRIANGLES

/** The ceiling of every page draw: the widest page the catalogue `census` holds — at the open its
 *  own, a DAG cache's widest cluster at least —, raised by a wider page joining the session
 *  (`growCatalogue`, `describePageSlots`), the bins made again for it.
 *  @internal */
export const drawCorners = (census: { maxCorners: number }) =>
  Math.max(census.maxCorners, CLUSTER_MAX_CORNERS)

/** Whether `bins` batch a catalogue whose widest page has `maxCorners` corners as they stand: made
 *  for it, or for a page of the same batches (`drawBatches`), which they hold from then on
 *  (`GpuBins.maxCorners`). The batches are worked out again only once the widest page moved — a
 *  wider one joined (`growCatalogue`). */
function batchesHold(bins: GpuBins, maxCorners: number) {
  if (bins.maxCorners === maxCorners) return true
  const { corners, perRow } = drawBatches(maxCorners)
  if (corners !== bins.corners || perRow !== bins.perRow) return false
  bins.maxCorners = maxCorners
  return true
}

/**
 * THE TABLES SIZED BY THE CUT'S LIST OF VISIBLE CLUSTERS, brought to its room before the frame
 * reads them (`GpuSelection.visibleCap`, `../../geometry/dag/visible/visibleGrowth.ts`): the decoded
 * clusters the passes bind whole (`WebgpuVisState.pageTable`), the bins and the work buffer
 * (`../../visibility/bins/bins.ts`), the raster's lists — each a record for each cluster the list
 * holds room for —, and the stages of the bins for the layers the session draws. A table of another
 * size is made anew beside the one it replaces, which is retired: the commands of the frame about
 * to be encoded name the new one alone, since this runs first. So are the bins once the widest page
 * the catalogue holds asks other batches (`drawCorners`, `batchesHold`). The decode's
 * pipelines, the placements' records the decode reads and the measure of the clusters' edges follow
 * here too. False while the frame has no cut, or its records are not in place.
 */
export function followVisibleTables(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis, run, setup } = rt,
    cut = run.gpuSelection
  if (!cut) return false
  const cap = cut.visibleCap
  if (cap > VIS_MAX_PAGES)
    throw new Error(
      `VISIBILITY_ID_RANGE: ${cap} visible clusters exceed the ${VIS_MAX_PAGES} a visibility identifier addresses`,
    )
  askVisibleStages(rt, device)
  const bytes = Math.max(PAGE_INFO_STRIDE, cap * PAGE_INFO_STRIDE)
  if (!vis.pageTable || vis.pageTable.size !== bytes) {
    if (vis.pageTable) retire(device, vis.pageTable)
    vis.pageTable = constructGpuResources(device, () => pageTableBuffer(device, bytes))
  }
  const stages = vis.binStages!,
    old = vis.gpuBins,
    maxCorners = drawCorners(setup.census)
  if (!old || old.cap !== cap || old.slots !== stages.slots || !batchesHold(old, maxCorners)) {
    retireDisposable(device, old)
    vis.gpuBins = constructGpuResources(device, () =>
      createGpuBins(device, stages, cap, maxCorners),
    )
  }
  const raster = vis.gpuRaster
  if (raster && raster.capacity !== cap)
    constructGpuResources(device, () => raster.growLists(device, cap)).commit()
  // The layers the placed, moved or ordered objects changed are records to write too, before the
  // placements' (`uploadPlacementTables`).
  if (rt.run.gpuSelection) flushCoplanarLayers(rt, device)
  return uploadPlacementTables(rt, device)
}

/** The clusters whose records the residency wrote since the last image measured, their longest edges
 *  in the cut's table before it reads them (`../../geometry/dag/info/measure.ts`). */
export function encodeClusterMeasure(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const { vis, run, gpu } = rt,
    cut = run.gpuSelection
  if (!vis.clusterMeasure?.pending || !cut || !gpu.cache || !vis.concatPos) return
  const measured = vis.clusterMeasure.encode(encoder, {
    indices: gpu.cache.buffer,
    positions: vis.concatPos,
    info: cut.info,
    edges: cut.edges,
  })
  // The cluster cull reads the edges: a cut that stood on the ones before stands no more.
  if (measured) cut.measured?.()
}
