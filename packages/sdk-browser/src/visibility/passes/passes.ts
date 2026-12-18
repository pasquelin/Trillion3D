import { skipsSecondaryPass } from '../../diagnostic/experiments/gpuGeometry.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { VisibilityRasterStages } from '../../frame/render/encodeVisSetup.ts'
import { HIZ_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { ComputeRun, LazyComputePass } from '../../gpu/core/lazyComputePass.ts'
import { prepared } from '../../frame/backend/state/prepared.ts'
import { notePyramidBuilt } from '../../frame/render/cutPyramid.ts'
import { cutPyramid } from '../../frame/render/pyramidSources.ts'
import { cutOf } from '../../frame/render/gpuCutStream.ts'
import { twoPassOf } from '../../geometry/dag/shader/occlusionWgsl.ts'
import { readHizSetting } from '../../../../sdk-core/src/contracts/hizOptions.ts'

/** The occlusion step's compute pass, opened by the first of its kernels that dispatches. */
const hizPass = new LazyComputePass(HIZ_PASS)
const visibilitySteps = new ComputeRun()

/**
 * Whether the image's last build of the pyramid also builds its trace layers (`GpuHiz.encodeFull`):
 * the lit image reads them (`reflection`), and the transparents' fold (`hizFoldTransparents`) builds
 * them after the front pass instead, from the depth that holds those
 * (`../../lighting/reflections/frame.ts`). The grass blades' seal builds it again by the same rule
 * (`../../modules/terrain/grass/blades/bladesFrame.ts`).
 */
export const buildsTraceLayers = (rt: WebgpuPagesRuntime) =>
  !!rt.gpu.reflection && !readHizSetting(rt, 'hizFoldTransparents')

/**
 * The trace layers the image's builds left to a seal (`hizTraceOwed`) that did not build them — its
 * pass left before it, or drew nothing —, built after the seal's point over the depth, which then
 * holds level 0's words (`sceneDepthSource.ts`), as the seal builds them; over level 0 while that
 * kernel compiles: every reader after meets the layers a build of the visibility passes would have
 * made, bit for bit.
 */
export function encodeOwedTraceLayers(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  if (!rt.run.hizTraceOwed) return
  rt.run.hizTraceOwed = false
  const hiz = prepared(rt.vis, 'gpuHiz'),
    depth = rt.gpu.depthView
  const open = hizPass.begin(encoder)
  if (!depth || !hiz.encodeFromDepth(open, depth, true)) hiz.encodeFull(open)
  hizPass.end()
}

/** Whether the trace layers keep each pixel's plane (`hizTrace`): the levels uniform, written before
 *  the image runs, read by every build of the image that makes them. */
const tracePlanes = (rt: WebgpuPagesRuntime) =>
  prepared(rt.vis, 'gpuHiz').planes(readHizSetting(rt, 'hizTrace') === 'planes')

/** The pyramid built from the depth in the visibility buffer, which its first pass writes into level
 *  0, in a compute pass of its own: its culling layer, with its trace layers in the same dispatches
 *  where `full`. */
function encodePyramid(
  rt: WebgpuPagesRuntime,
  steps: ComputeRun,
  full: boolean,
  source: ReturnType<VisibilityRasterStages['depthSource']>,
) {
  const hiz = prepared(rt.vis, 'gpuHiz')
  if (full) tracePlanes(rt)
  const open = hizPass.begin(steps)
  hiz.encodeFromWork(open, source, full)
  hizPass.end()
  rt.run.hizPyramidFresh = true
}

/**
 * The visibility buffer, in the order of the cut's two-pass occlusion: the main pass's clusters —
 * hardware slots, then the software raster's (`raster.occluders`); the pyramid built from that
 * buffer, its level zero written with it; the cut's post pass, which judges against
 * it what the previous image's pyramid hid (`GpuSelection.encodePost`); the post pass's clusters
 * (`raster.rest`) and the pyramid built again from the whole depth, which the next image's main
 * pass reads, its trace layers (`buildsTraceLayers`) in the same dispatches; then the image closed (`raster.close`): the identifiers the software raster still has
 * to choose on a device without the 64-bit atomic maximum, and the export of the buffer into the
 * identifiers and the scene's depth (`../../frame/render/encodeVisSetup.ts`). A cut in one pass — a
 * view's first image, the occlusion turned off — draws everything in the first: the pyramid is
 * built once, from the whole depth, its trace layers with it. Both rasters write the one buffer by the one rule
 * (`visWriteWgsl`). Where a seal of the depth after the surfaces are written builds the pyramid
 * again (`sealed`, `PassSlotCode.sealsPyramid`), no build here makes the trace layers: the seal
 * does, else `encodeOwedTraceLayers` after its point.
 */
export function encodeWebgpuVisibilityPasses(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  raster: VisibilityRasterStages,
  sealed = false,
) {
  const { run } = rt
  const traced = buildsTraceLayers(rt)
  // A seal of the depth after the surfaces are written builds the trace layers from the whole
  // depth again (`PassSlotCode.sealsPyramid`): no build here makes them, owed till it does.
  run.hizTraceOwed = traced && sealed
  const full = traced && !sealed
  // A cut in one pass leaves no post pass: this build is the only one, from the whole depth.
  const single = !twoPassOf(run.selectionUniforms)
  // The software depth and the pyramid follow one another: one compute pass, but on a
  // frame timed per pass.
  const steps = visibilitySteps.begin(encoder)
  raster.occluders(encoder, steps)
  rt.run.hizPyramidFresh = false
  encodePyramid(rt, steps, full && single, raster.depthSource())
  steps.end()
  // The drawn view's cut, the main one or its own aside (`../../geometry/dag/aside.ts`).
  const post = !!cutOf(rt)?.encodePost(encoder, cutPyramid(rt))
  // The only diagnostic variant that touches encoded commands: it leaves the post pass's clusters
  // out of the image to weigh the main pass's alone, and therefore yields an incomplete image.
  const withRest = post && !skipsSecondaryPass(rt.context?.diagnosticGpuVariant)
  if (withRest) {
    visibilitySteps.begin(encoder)
    raster.rest(encoder, visibilitySteps)
    encodePyramid(rt, visibilitySteps, full, raster.depthSource())
    visibilitySteps.end()
  } else if (full && !single) {
    encodePyramid(rt, visibilitySteps.begin(encoder), true, raster.depthSource())
    visibilitySteps.end()
  }
  // The pyramid holds the image's whole depth — but where the post pass's clusters were left out —:
  // what the view's next main pass tests against.
  // The trace layers a seal owes read the planes set as a build here would set them.
  if (run.hizTraceOwed) tracePlanes(rt)
  notePyramidBuilt(rt, encoder, run.gate.cam, withRest || !post)
  raster.close(encoder, withRest)
  // Level 0 now holds every opaque pixel's depth.
  rt.run.depthDrawn = true
}
