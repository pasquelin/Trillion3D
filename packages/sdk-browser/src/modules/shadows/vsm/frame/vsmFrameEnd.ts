// The shadow maps' frame end: what this frame hands the next, and the counters read back late.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { VSM_COUNTERS } from '../../../../lighting/shadows/vsm/constants.ts'
import { finishVirtualShadowFrame } from '../frameSetup.ts'
import { keepFilterableHistory, keepVsmFrame } from '../pageManagementEncode.ts'
import { noteVsmFrame, stampVsmStats } from '../../../../frame/backend/state/vsmSettle.ts'
import type { EngineVsm } from './engineVsm.ts'
import { vsmDescentRequestsSubmitted } from '../../../../lighting/shadows/vsm/traversal/requests.ts'
import { commitOnSubmit, onSettled } from '../../../../gpu/core/frameRetire.ts'
import { letGoViewPassLights } from '../../../../lighting/shadows/vsm/render/renderViewPasses.ts'
import { letGoAfterMasks, letGoProjectionImage } from './projectionImage.ts'
import { letGoRayTracedLayers, letGoRayTracedPlan } from './vsmRayTraced.ts'
import { letGoSelfShadowLayers } from './vsmSelfShadow.ts'
import { endCapsuleImage } from '../../capsuleShadows/host.ts'

/** The pages the pool of `vsm` holds are no longer known to be those its cache kept: the next frame
 *  that shadows draws every light uncached, as a pool newly made is, reads no previous frame's
 *  buffers and projects its mask again. */
export function forgetVsmPages(vsm: EngineVsm) {
  vsm.state.cache.invalidate()
  keepVsmFrame(vsm.res, 'drop')
  vsm.projectionHold.drop()
}

/** What a set follows of its last frame end: whether the queue took the part of the image that
 *  carries it, and the hooks that part's encoder runs — at its submit (`commitOnSubmit`), and once
 *  it is settled, submitted or dropped (`onSettled`). Made once a set: a frame makes none. */
export interface VsmFrameEnd {
  taken: boolean
  readonly submitted: () => void
  readonly settled: () => void
}

/** The frame end `vsm` follows (`EngineVsm.frameEnd`), made at its first. */
function frameEndOf(vsm: EngineVsm) {
  if (vsm.frameEnd) return vsm.frameEnd
  const end: VsmFrameEnd = {
    taken: true,
    submitted: () => void (end.taken = true),
    settled: () => {
      if (end.taken) return
      end.taken = true
      forgetVsmPages(vsm)
    },
  }
  return (vsm.frameEnd = end)
}

/**
 * The frame end of `vsm`, recorded at once, stands only once the queue takes `encoder`, the part of
 * the image that carries it: a part dropped unsubmitted — its image abandoned after the plan
 * (`objectShadowTableAwaited`), its encode thrown, the queue refusing it or a part before it — ran
 * none of the frame, so the pages the cache would keep from it, and the previous frame's buffers it
 * swapped in, are forgotten as it is settled (`forgetVsmPages`): the next frame that shadows draws
 * every light uncached, never pages that hold nothing or another frame's depths.
 */
function holdFrameEnd(vsm: EngineVsm, encoder: GPUCommandEncoder) {
  const end = frameEndOf(vsm)
  end.taken = false
  commitOnSubmit(encoder, end.submitted)
  onSettled(encoder, end.settled)
}

/** What a set's frames rebuild in place (`EngineVsm.frameScratch`, `EngineVsm.rasterScene`) past its
 *  frame's end, or its image dropped: the projection context is no longer this frame's, and what the
 *  frame named of the image and the session — its encoder, its camera, its plan, a projection held
 *  and never encoded, the device, the depth pyramid and the camera's view the context read, the
 *  lights its raster drew and what the raster's frame named, the lights its view passes were taken
 *  in (`letGoViewPassLights`), what the projection's image named — its context, masks, source, grid,
 *  the strands', the self shadow's and the rays' inputs, the denoise and the depth and normals its
 *  view read (`letGoProjectionImage`), the scene trace of the rays' plan (`letGoRayTracedPlan`) —, what the per-light layers' callbacks of its frame were handed —
 *  the lights, the rays' plan, the surfaces' views and the added shadows' callbacks (`letGoAfterMasks`,
 *  `letGoSelfShadowLayers`, `letGoRayTracedLayers`) —, the image's targets, light lists and masks the
 *  projection's source and target and the marking's view read (`letGoImageInputs`) — is let go,
 *  written again by the next frame that draws before any reads it (`vsmFrameOf`, `projectionContext`,
 *  `rasterLights`, `encodeVsmRaster`, `vsmViewPasses`, `encodeVsmProjection`, `fillOpaqueSource`,
 *  `fillTarget`, `fillMarkingView`, `afterMasksOf`, `perLightSelfShadow`, `perLightRayTraced`), every
 *  reader between two frames reading the context only while `projecting`; a stretch of frames with no
 *  shadow, or a view removed, keeps none of it alive. What names only
 *  the set's own stays: the projection's records a rank, kept once made, the atlas's plan and buffer,
 *  the throttle, the marking's tables and settings, the frame's runtime and device. Nothing made: the
 *  raster's list of lights keeps its length and its store, its entries written over. */
function endFrameScratch(vsm: Pick<EngineVsm, 'frameScratch' | 'rasterScene'> | undefined) {
  // The view passes' lists and the projection's image are the modules', whichever set drew.
  letGoViewPassLights()
  letGoProjectionImage()
  letGoRayTracedPlan()
  const raster = vsm?.rasterScene?.frame
  if (raster) {
    raster.device = undefined as never
    raster.lights = undefined as never
    raster.lightCount = 0
    raster.throttle = undefined
    raster.atlas = undefined
  }
  const scratch = vsm?.frameScratch
  if (!scratch) return
  scratch.projecting = false
  scratch.held = undefined
  scratch.holding.frame = undefined as never
  scratch.holding.views = undefined as never
  const { frame, context, raster: drawn } = scratch
  letGoAfterMasks(frame)
  letGoSelfShadowLayers(frame)
  letGoRayTracedLayers(frame)
  frame.encoder = undefined as never
  frame.cam = undefined as never
  frame.plan = undefined as never
  context.device = undefined as never
  context.hizDepth = undefined as never
  context.camera.view = undefined as never
  for (let k = 0; k < drawn.length; k++) drawn[k] = undefined as never
  letGoImageInputs(scratch)
}

/** The image's targets, light lists, light grid and masks the projection's source and target and the marking's view of
 *  the engine's frame name, let go: the image's depth, normals and flags, the strands' shadow, the water's depth, the front
 *  layer and the sampled lighting's samples among them, which a stretch of frames with no shadow kept alive. */
function letGoImageInputs(scratch: NonNullable<EngineVsm['frameScratch']>) {
  const { opaque, target, markingView: view, marking } = scratch
  opaque.depth = opaque.normalRough = opaque.flags = undefined as never
  opaque.subsurface = opaque.lobes = undefined as never
  opaque.deferredView = opaque.directLights = opaque.tileLights = undefined
  target.suns = undefined as never
  target.locals = target.lightGrid = target.capsule = target.hairShadow = undefined
  view.depth = view.normalRough = view.flags = undefined as never
  view.view = view.directLights = view.tileLights = view.lightGrid = undefined as never
  view.lightVsmIds = view.sunMapIds = undefined as never
  view.front = view.water = view.hair = view.samples = view.frontSamples = undefined
  marking.view = undefined
}

/** Frame end: the feedback copy, the uncached mark of a skipped raster and the frame data extraction
 *  (the frame's buffers become the previous frame's; a frame with no map leaves the previous one in
 *  place), all of it standing once the queue takes `encoder` (`holdFrameEnd`). */
export function finishVsmFrame(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const vsm = rt.lights.vsm,
    plan = vsm?.plan
  // The frame's projection context and what its frame named are this frame's alone, and so is what
  // the capsule shadows' passes were handed.
  endFrameScratch(vsm)
  endCapsuleImage(rt)
  if (!vsm || !plan) return
  vsm.plan = undefined
  holdFrameEnd(vsm, encoder)
  const hasData = plan.projectionCount > 0
  // The feedback measures this view's plan's asks: tagged with the name its plan began under.
  if (hasData) vsm.feedback.encode(encoder, vsm.res.feedback, vsm.res.stats, rt.views.active.id)
  if (hasData && vsm.countersOn) {
    const staging = vsm.statsReadback.take()
    if (staging) {
      encoder.copyBufferToBuffer(vsm.res.stats, 0, staging, 0, VSM_COUNTERS * 4)
      stampVsmStats(vsm.settle, staging, rt.run.frame)
    }
  }
  // A frame with no map leaves the stats of the frame before: no row of its own.
  if (hasData)
    vsm.accumulate.encode(
      encoder,
      vsm.res.stats,
      vsm.state.maps.shadows.shadowAccumulateStats,
      (csv) => rt.diag.engineDiagnostic('shadow-stats', csv, {}),
    )
  const rendered = vsm.renderedStamp === plan.frameStamp
  noteVsmFrame(
    vsm.settle,
    rt.run.frame,
    plan,
    vsm.stats.invalidationThreads,
    vsm.state.cache.pressureBias,
    rendered,
  )
  finishVirtualShadowFrame(vsm.state, plan, rendered)
  vsm.renderedStamp = 0
  // The prefiltered distant shadow's history is kept from every frame with data whose blend asks it;
  // a frame with none leaves it, as it leaves the rest of the previous frame.
  if (hasData)
    keepFilterableHistory(
      vsm.res,
      vsm.state.maps.shadows.shadowPrefilteredDistantHistoryBlendFactor > 0,
      plan.sunBase,
      encoder,
    )
  keepVsmFrame(vsm.res, hasData ? 'swap' : 'keep')
  vsm.stats.freePages = vsm.state.cache.lastFreePages ?? 0
  vsm.overflow.drain((line) => rt.diag.engineDiagnostic('shadow-overflow', line, {}))
}

/** The image is dropped unsubmitted (`abandonFrameEncoder`): what the capsule shadows' passes were
 *  handed of it is let go as a frame end lets it go (`endCapsuleImage`), whether or not a plan stands,
 *  so that no record keeps the dropped image's sources, jobs and targets. With a plan no frame end
 *  took, its encode threw between the two — a mirrored view's is caught and the page goes on
 *  (`drawMirrored`) —, its raster's marks and the ids it moved standing for pages the GPU never drew. They are forgotten as a frame end dropped is
 *  (`forgetVsmPages`), and the plan with them, so that no later frame end keeps it: the next frame
 *  that shadows draws every light uncached, in every view. An image dropped after its frame end left
 *  no plan: its end's own hooks forget (`holdFrameEnd`). */
export function vsmImageDropped(
  rt: { lights: { vsm?: EngineVsm } } & Parameters<typeof endCapsuleImage>[0],
) {
  endCapsuleImage(rt)
  const vsm = rt.lights.vsm
  if (!vsm?.plan) return
  forgetVsmPages(vsm)
  vsm.plan = undefined
  vsm.renderedStamp = 0
  endFrameScratch(vsm)
}

/** After the frame's submit: the feedback, counters and shadow views' requests
 *  copies map, and land a few frames late. The statistics drawn over the image map theirs with the
 *  debug views' code (`../../../instruments/debugViewsCode.ts`). */
export function vsmSubmitted(rt: { lights: { vsm?: EngineVsm } }) {
  const vsm = rt.lights.vsm
  if (!vsm) return
  vsm.feedback.afterSubmit()
  vsm.statsReadback.submitted()
  vsm.accumulate.afterSubmit()
  vsmDescentRequestsSubmitted(vsm.res)
}
