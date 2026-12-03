import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { listSwapped } from '../../lighting/deferred/fullscreen.ts'
import type { RasterPass } from '../raster/contract.ts'
import type { BinningSteps } from '../raster/raster.ts'
import type { DecodeInputs } from '../decode/decode.ts'
import type { BinInputs } from '../bins/bins.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { MeshEdges } from '../../../../sdk-core/src/diagnostic/meshEdges.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { sameValue } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** What the steps of a pass's binning read, set before each binning and read only by its steps:
 *  nothing allocated on a replayed frame. */
const running = frameRecord({
  rt: undefined as WebgpuPagesRuntime | undefined,
  pass: 0 as RasterPass,
})
const decodeInputs = frameRecord({} as DecodeInputs)
const binInputs = frameRecord({} as BinInputs)

/** @internal The decode a session runs: the copies' variant once it draws a copy, the variant is
 *  compiled (`WebgpuVisState.gpuCopyDecode`) and the fade groups it binds are made
 *  (`PlacementGpu.fades`), else the decode of a session that draws none — a copy drawn the while
 *  without its random number and fade, never a frame held. */
export const decodeOf = ({ vis }: Pick<WebgpuPagesRuntime, 'vis'>) =>
  vis.drawsCopies && vis.gpuCopyDecode?.ready && vis.placementGpu?.fades
    ? vis.gpuCopyDecode
    : vis.gpuDecode!

const deformClusters = (run: ComputeRun) =>
  running.rt!.vis.deformationCode?.encodeDeformedClusters(running.rt!, run)

const steps: BinningSteps = {
  ready() {
    const { vis, gpu, run } = running.rt!
    const device = gpu.device!
    // Both held lists asked, whatever the first answers: nothing allocated.
    const decoded = listSwapped(device, decodeOf(running.rt!).chain(running.pass), run.gate)
    return listSwapped(device, vis.binStages!.chain(running.pass), run.gate) && decoded
  },
  clear: (encoder) => running.rt!.vis.gpuBins!.clear(encoder),
  decode(compute) {
    const { vis, run, rootWorlds } = running.rt!
    const bins = vis.gpuBins!,
      cut = run.gpuSelection!
    decodeInputs.visible = cut.visible
    decodeInputs.info = cut.info
    decodeInputs.rootWorlds = rootWorlds!.worlds!
    decodeInputs.placements = vis.placementGpu!.buffer
    decodeInputs.outputs = vis.placementGpu!.outputs
    decodeInputs.fades = vis.placementGpu!.fades
    decodeInputs.pages = vis.pageTable!
    decodeInputs.work = bins.workBuffer
    decodeInputs.args = bins.argsBuffer
    decodeOf(running.rt!).encode(compute, running.pass, decodeInputs)
  },
  bins(compute) {
    const { vis, run } = running.rt!
    binInputs.pages = vis.pageTable!
    binInputs.visible = run.gpuSelection!.visible
    binInputs.lists = vis.gpuRaster!.lists
    vis.gpuBins!.encode(compute, running.pass, binInputs)
  },
}

/** Whether the image is a see-through view's — the x-ray's (`./xray.ts`) or the wireframe's
 *  (`./meshEdges.ts`) —, whose surfaces are the background its edges are drawn over. */
export const seeThrough = ({ run }: WebgpuPagesRuntime) =>
  run.diagnostic === 'xray' || run.diagnostic === 'wireframe'

/** The wireframe view's edges: each surface's colour, opaque (`'wireframe'`). */
const SURFACE_EDGES: MeshEdges = { color: null, opacity: 1 }

/** The edges the image lays over its view (`./meshEdges.ts`): the page's (`run.meshEdges`), else
 *  the wireframe view's own; none otherwise — then no pass is made, compiled or encoded. */
export const meshEdgesOf = ({ run }: WebgpuPagesRuntime): MeshEdges | null =>
  run.meshEdges ?? (run.diagnostic === 'wireframe' ? SURFACE_EDGES : null)

/** Whether two edges are the same: none both, or one opacity and one colour, number by number —
 *  each a new object at every write of the page's (`resolveMeshEdges`). */
const sameEdges = (a: MeshEdges | null, b: MeshEdges | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.opacity === b.opacity &&
    (a.color === b.color || (!!a.color && !!b.color && sameValue(a.color, b.color))))

/** The page's edges (`Engine.setMeshEdges`), from the next image: the software raster's rows go to
 *  the slots the edges walk (`writeBinOptions`), so a held image is drawn again — its temporal
 *  history kept, the edges lying after it. The same edges written again change nothing; others
 *  move the scene in place: they reshape no node, so a slider's every tick walks nothing. */
export function setWebgpuMeshEdges(rt: WebgpuPagesRuntime, edges: MeshEdges | null) {
  if (sameEdges(edges, rt.run.meshEdges)) return
  rt.run.meshEdges = edges
  rt.run.gate.movedInPlace(CAUSE.diagnosticView)
}

/** Sends the image's options to the bins (`GpuBins.write`), once before its passes: an image that
 *  draws every cluster again by the hardware raster — the x-ray's edges, the mesh edges
 *  (`meshEdgesOf`) — has the software raster's clusters binned to the hardware slots as well. */
export function writeBinOptions(rt: WebgpuPagesRuntime) {
  rt.vis.gpuBins!.write({ softwareSlots: rt.run.diagnostic === 'xray' || !!meshEdgesOf(rt) })
}

/**
 * The steps `pass`'s binning runs (`../raster/raster.ts`, `encodeBinning`): its counters cleared, the
 * decode of the clusters the cut listed for it, the deformation of those that move — only where
 * the session deforms —, and the bins. The one object, rewritten here: it names the runtime
 * until the next call.
 */
export function binningSteps(rt: WebgpuPagesRuntime, pass: RasterPass): BinningSteps {
  running.rt = rt
  running.pass = pass
  steps.deform = rt.vis.deformationCompute && rt.vis.deformation?.any ? deformClusters : undefined
  return steps
}
