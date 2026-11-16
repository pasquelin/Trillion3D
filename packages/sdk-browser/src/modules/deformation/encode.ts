import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { TransparentTable } from '../../blend/transparent/table.ts'
import { createDeformedEntries, sendDeformedEntries, writeDeformedEntries } from './blendedRows.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The stage's buffers, refilled each image: the compute keeps its own copy when it binds them. */
const buffers: (GPUBuffer | GPUTextureView)[] = frameRecord([])

/** Fills `buffers` with what the stage reads and writes: the geometry pool, the normal atlas, the
 *  decoded clusters `pages`, the UVs and the work buffer `list` that lists those to deform — the
 *  camera's by default. False while one is missing. */
function fillBuffers(
  rt: WebgpuPagesRuntime,
  pages = rt.vis.pageTable,
  list = rt.vis.gpuBins?.workBuffer ?? rt.vis.zeroRows,
) {
  const { gpu, vis } = rt
  const cache = gpu.cache
  if (!cache || !vis.concatPos || !vis.concatNrm || !vis.concatUv || !pages) return false
  buffers[0] = cache.buffer
  buffers[1] = vis.concatPos
  buffers[2] = vis.concatNrm // the normal atlas's view
  buffers[3] = pages
  buffers[4] = vis.concatUv
  buffers[5] = list!
  return true
}

/** The deformation's first stage, once an image, before the cut, selection or raster: the bank pass
 *  — every image the session holds a track (`bankTracks.ts`) —, then the float-pool blocks, which
 *  the rows of the pooled table deform for every page that reads them. The clusters the image
 *  draws deform later, once their records are decoded (`encodeDeformedClusters`). */
export function encodeDeformation(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const { vis } = rt
  if (!vis.deformationCompute || !fillBuffers(rt)) return
  vis.deformationCompute.encode(
    encoder,
    buffers,
    rt.run.frame,
    vis.pooledDeformation,
    vis.deformation,
  )
}

/** The deformation's second stage, once a pass of the cut: the clusters whose vertices a deformation
 *  moves, which the pass's decode listed, deformed, before the bins and the rasters read their
 *  vertices. */
export function encodeDeformedClusters(rt: WebgpuPagesRuntime, run: ComputeRun) {
  const { vis } = rt
  if (!vis.deformationCompute || !fillBuffers(rt)) return
  vis.deformationCompute.encodeClusters(run, buffers, rt.run.frame)
}

/** The deformation's stage for the shadow views, after each decode of the shadow casters
 *  (`../../lighting/shadows/casters/casterFeed.ts`), in the shadow raster's `pass`: the clusters
 *  the views keep whose vertices move — each view picks its own level of detail, coarser than the
 *  camera's where its map is coarse — deformed to this image's pose before the raster reads them,
 *  from the casters' decoded clusters and list. Those the camera's passes deformed this image are
 *  left as they are (`computeWgsl.ts`, `deformedNow`): a cluster is deformed once an image. */
export function encodeDeformedCasters(
  rt: WebgpuPagesRuntime,
  pass: GPUComputePassEncoder,
  casters: { pages: GPUBuffer; work: GPUBuffer },
) {
  const { vis } = rt
  if (!vis.deformationCompute || !vis.deformation?.any) return
  if (!fillBuffers(rt, casters.pages, casters.work)) return
  vis.deformationCompute.encodeCasters(pass, buffers, rt.run.frame)
}

/** The deformation of the transparent clusters, once an image, as their instances are made and
 *  before anything draws them: no decode lists them (`blendedRows.ts`). Their rows are written
 *  again when a span moved; called ahead of the spans' upload, which clears the marks it reads. */
export function encodeDeformedEntries(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  table: TransparentTable,
) {
  const { vis, blendState, run } = rt,
    device = rt.gpu.device
  if (!device || !vis.deformation || !vis.deformationCompute) return
  const held = (vis.deformedEntries ??= createDeformedEntries())
  if (blendState.dirtySpans.count) held.stale = true
  if (held.frame === run.frame || !fillBuffers(rt)) return
  if (held.stale) {
    writeDeformedEntries(held, table, blendState, vis.deformation)
    sendDeformedEntries(device, held)
    held.stale = false
  }
  held.frame = run.frame
  if (held.count) vis.deformationCompute.encodeEntries(encoder, buffers, run.frame, held)
}
