import { HLOD_INDEX } from '../../diagnostic/see/colors.ts'
import type { PlacementInfoSource } from '../../geometry/cluster/placementInfo.ts'
import { PLACEMENT_INFO_BYTES } from '../../geometry/dag/info/placementInfoLayout.ts'
import { rowSwitched, rowWrittenAs } from '../prepare/worldRoot.ts'
import type { WebgpuPagesCore, WebgpuPagesRuntime } from '../backend/runtime.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { viewDistanceFactor } from '../../../../sdk-core/src/contracts/cutOptions.ts'
import { families } from '../../session/host/families.ts'
import { rowCopyCentre } from '../../placement/rows/rows.ts'

/**
 * What the placements' records are made from (`../../geometry/cluster/placementInfo.ts`), read
 * off the runtime when a record is made: the session's deformation, what each root's object says of
 * its surfaces' offsets, the HLOD level the placement draws as and whether a world's switch draws
 * it, the cut's pages, the deformed results
 * of the root's pages and the placement's coplanar layer. Bound once, at the services' making.
 */
export function placementSource(rt: WebgpuPagesCore): PlacementInfoSource {
  const { layout } = rt
  return {
    deformWord: (rank) => rt.vis.deformation?.rowWord(rank) ?? 0,
    offsets: (rank) => rt.vis.rootOffsets.rowOf(rank),
    hlod(rank) {
      const drawn = rowWrittenAs(layout.selectionRoots, rank)
      return drawn >= 0 ? HLOD_INDEX.level0 + drawn : HLOD_INDEX.none
    },
    switched: (rank) => rowSwitched(layout.selectionRoots, rank),
    infoShift: (rank) => rt.run.gpuSelection?.infoShift[rank] ?? 0,
    pageBase: (rank) => layout.placement.baseOfRoot[rank] ?? 0,
    outputs: (rank) => layout.selectionRoots[rank]?.deformationOutputs,
    pageCount: (rank) => layout.selectionRoots[rank]?.pages.length ?? 0,
    row: (rank) => layout.selectionRoots[rank]?.placement,
    centre: (rank, into) => rowCopyCentre(layout.selectionRoots[rank]?.placement, into),
    drawsCopy(fades) {
      rt.vis.drawsCopies = true
      if (fades) rt.vis.fadesCopies = true
    },
    cullMoved: (rank) => rt.run.gpuSelection?.cullPointMoved(rank),
    layer: (rank) => rt.vis.coplanar?.layers.layerOf(rank) ?? 0,
  }
}

/**
 * The placements' records and the deformed results of their pages sent to the GPU, before the cut
 * and the decode read them: made at their first image, larger when the placements or the results
 * grew — the whole table sent again then, and whenever the cut was made again, whose page
 * indices the records name (`infoShift`) —, the records marked since sent in runs; in a session
 * that draws copies that fade, named to the cut, which culls such a copy at its centre from them
 * (`GpuSelection.drawCopies`). Returns whether they are in place.
 */
export function uploadPlacementTables(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis, run } = rt,
    host = rt.layout.clusters.placementInfo
  if (!run.gpuSelection) return false
  const placements = rt.layout.selectionRoots.length
  host.ensure(placements)
  const wantBytes = Math.max(PLACEMENT_INFO_BYTES, host.capacity * PLACEMENT_INFO_BYTES),
    wantOutputs = Math.max(8, host.outputWords * 4)
  const held = vis.placementGpu
  let fresh = false
  if (!held || held.buffer.size < wantBytes || held.outputs.size < wantOutputs) {
    if (held) {
      retire(device, held.buffer)
      retire(device, held.outputs)
    }
    vis.placementGpu = {
      buffer: device.createBuffer({
        label: 'Trillion3D placement records',
        size: grownLength(held?.buffer.size ?? 0, wantBytes),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
      outputs: device.createBuffer({
        label: 'Trillion3D placement results',
        size: grownLength(held?.outputs.size ?? 0, wantOutputs),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
      fades: held?.fades,
    }
    fresh = true
    const cut = held && cutHeld.get(held)
    if (cut) cutHeld.set(vis.placementGpu, cut)
  }
  const gpu = vis.placementGpu!
  // A cut made again names its pages by other indices: every record is made again for it.
  const whole = cutHeld.get(gpu) !== run.gpuSelection
  cutHeld.set(gpu, run.gpuSelection)
  host.flush(device, gpu.buffer, gpu.outputs, whole, fresh)
  // A session that draws no copy holds no table of fade groups and its decode binds none; one that
  // draws no copy that fades culls as it did before copies, one that does culls such a copy at its
  // whole copy's centre.
  if (!vis.drawsCopies) return true
  sendFades(rt, device, gpu)
  if (vis.fadesCopies) run.gpuSelection.drawCopies(gpu.buffer)
  return true
}

/** The cut each table of records was last made for. */
const cutHeld = new WeakMap<object, object>()

/** No copy's fade group: the table's word 0, none. */
const NO_FADES = new Uint32Array(1)

const fadeBuffer = (device: GPUDevice, size: number) =>
  device.createBuffer({
    label: 'Trillion3D copies fade groups',
    size,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })

/** The copies' fade groups at the view's distance scale (`copyFades.ts`), the one table the
 *  decode, the translucent items and the path tracer read; none before the session draws a copy
 *  (`WebgpuVisState.drawsCopies`). */
export const copyFadesOf = (rt: WebgpuPagesCore) =>
  rt.vis.drawsCopies ? families.modelCopies.get()?.fadeTable(viewDistanceFactor(rt), rt) : undefined

/** The fade groups' table each buffer last held (`copyFades.ts`). */
const fadesHeld = new WeakMap<GPUBuffer, Uint32Array>()

/** The copies' fade groups at the view's distance scale sent where they are another table than the
 *  buffer holds — a group made or let go, a new scale —, the buffer made at the first, grown when
 *  short. A few words: no record is made again. */
function sendFades(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  gpu: NonNullable<WebgpuPagesRuntime['vis']['placementGpu']>,
) {
  const table = copyFadesOf(rt) ?? NO_FADES
  if (gpu.fades && fadesHeld.get(gpu.fades) === table) return
  if (!gpu.fades || gpu.fades.size < table.byteLength) {
    if (gpu.fades) retire(device, gpu.fades)
    gpu.fades = fadeBuffer(device, grownLength(gpu.fades?.size ?? 0, table.byteLength))
  }
  device.queue.writeBuffer(gpu.fades, 0, table)
  fadesHeld.set(gpu.fades, table)
}
