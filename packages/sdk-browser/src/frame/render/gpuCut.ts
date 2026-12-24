import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { cameraSelectionUniforms } from '../../gpu/core/selection.ts'
import {
  CULL_CLIP_PLANE_OFF,
  CULL_DRAW_DISTANCE_OFF,
  CULL_FRUSTUM_OFF,
  CULL_MIN_LOD_OFF,
  CULL_SPHERE_EDGE_OFF,
} from '../../geometry/dag/shader/viewsWgsl.ts'
import { taaRenderMatrix } from '../../post/taa/frame.ts'
import { writeCutOcclusion } from './cutPyramid.ts'
import { pyramidStands } from './pyramidSources.ts'
import { restCut } from './cutRest.ts'
import { OCCLUSION_STILL } from '../../geometry/dag/shader/occlusionWgsl.ts'
import { primeHizFrame } from './primeHiz.ts'
import { writeCutViewSet } from './cutViewSet.ts'
import { readCutSetting as cutSetting } from '../../../../sdk-core/src/contracts/cutOptions.ts'
import { writeDrawDistanceScales } from './drawDistanceView.ts'
import { abandonFrameEncoder, openFrameEncoder } from './encoder.ts'
import { encodeDraws } from './encodeDraws.ts'
import { encodeClusterMeasure, followVisibleTables } from './visibleTables.ts'
import { followPlacementMobility } from './followMobility.ts'
import { ensureGpuRaster } from './encodeVisSetup.ts'
import { writeRasterJudgement } from '../../visibility/raster/judgement.ts'
import { admitGpuCut } from './gpuCutAdmission.ts'
import { cutOf, dispatchCut, dispatchWaitingSelection, streamCutResidency } from './gpuCutStream.ts'
import { imageDrawn, imageNotDrawn, keepWebgpuFrame } from '../loop/hold.ts'
import { holdsImage } from '../loop/slot.ts'
import { adoptPendingFreeze, cullStep } from './cutFreeze.ts'
import { recordGpuCutTiming, traceGpuCutFrame, traceGpuCutWaiting } from './gpuCutTrace.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { cutListCaps } from '../../geometry/dag/lists/cutListCaps.ts'
import { planeCullOn, viewClipFlags } from './viewClip.ts'
import { CAUSE, NOT_DRAWN } from '../../diagnostic/why/names.ts'

/** Logs the configuration of the first image once. */
function logFirstRenderPath(rt: WebgpuPagesRuntime) {
  const { run, gpu, diag, layout } = rt
  if (run.renderPathLogged) return
  run.renderPathLogged = true
  diag.engineDiagnostic('first-render-path', 'WebGPU first render configuration', {
    clearColor: `#${run.clearColor.toString(16).padStart(6, '0')}`,
    targetSize: gpu.targetSize,
    residentCandidates: layout.clusters.candidateCount,
  })
}

/**
 * One image drawn by the GPU cluster cut, the engine's one cut (#1483): the clusters it lists the
 * frame it cuts are the draw, the readback of the previous one decides streaming and metrics. A view
 * drawn beside the main one — a capture, a persistent view — cuts on the same tables, with lists of
 * its own (`../../geometry/dag/aside.ts`). A scene without a cluster draws what is not paged alone.
 */
export function renderGpuCut(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  pixelError: number,
  cpuStart: number,
) {
  const { run, gpu, services } = rt,
    gpuDevice = gpu.device,
    marks = rt.timing.marks
  if (!gpuDevice || !gpu.cache) {
    // Origin of the resource change: the device or the cache has gone.
    run.gate.resourcesChanged(CAUSE.deviceGone)
    return
  }
  marks.cpuStart = cpuStart
  adoptAndAdmit(rt, cam, pixelError)
  if (run.gpuSelection && !services.bootstrapState.ready) {
    // The root cover is not resident yet: nothing can be drawn, nor held. Once it is, every surface
    // is drawn by a resident representation (`../../geometry/cut/rule.ts`), and no frame waits again.
    // The wait keeps asking for missing pages, syncing residency and sending selection — that is
    // the only send that can produce the sample of the resume.
    run.gate.resourcesChanged(CAUSE.coverPending)
    run.gpuMetricsReady = false
    streamCutResidency(rt, gpuDevice)
    // No image follows, nor a post pass: the cut runs in one.
    if (cullStep(rt) !== 'held') run.selectionUniforms.occlusion = 0
    if (!dispatchWaitingSelection(rt)) dropFailedView(rt)
    traceGpuCutWaiting(rt)
    imageNotDrawn(rt, NOT_DRAWN.coverPending)
    return
  }
  streamCutResidency(rt, gpuDevice)
  if (cutFrame(rt, gpuDevice, cam)) encodeImage(rt, gpuDevice, cam)
}

/**
 * The drawn view's occlusion, decided once its tables are followed: two passes when the host asks
 * them (`cutTwoPassOcclusion`, `cutOcclusionCulling`), the image draws clusters — its visibility
 * passes then encode the post pass (`../../visibility/passes/passes.ts`) — and the view's last
 * pyramid stands for it (`./cutPyramid.ts`); that pyramid bound for the next dispatch of the drawn
 * view's cut, the main one or its own aside (`cutOf`). A frozen cut keeps what it froze with; a
 * resting one (`rests`, `./cutRest.ts`) runs in one pass.
 */
function decideOcclusion(rt: WebgpuPagesRuntime, cam: EngineCamera, rests: boolean) {
  const { run, layout } = rt
  if (cullStep(rt) === 'held') return
  // A still view's cut runs in one pass (`./cutRest.ts`): its occlusion hid nothing, and no pixel
  // centre culls a box (`OCCLUSION_STILL`).
  if (rests) {
    run.selectionUniforms.occlusion = OCCLUSION_STILL
    cutOf(rt)?.bindPyramid(undefined)
    return
  }
  const asked =
    cutSetting(rt, 'cutTwoPassOcclusion') &&
    cutSetting(rt, 'cutOcclusionCulling') &&
    layout.packedPages.length > layout.blendedPageCount
  // The pyramid the view has none of, primed from a small draw when the setting asks it.
  if (asked) primeHizFrame(rt, cam, pyramidStands)
  const pyramid = writeCutOcclusion(rt, cam, run.selectionUniforms, asked)
  cutOf(rt)?.bindPyramid(pyramid)
}

/**
 * The level of detail's factor of the drawn view (`cutLodBiasFollowsUpscale`): an image the
 * temporal pass reconstructs to a wider display is cut as the display would be — its threshold
 * divided by the width's ratio, shifted by `2^-cutLodBiasOffset` —, never finer than
 * `2^-cutLodBiasMin`; any other image at its own size.
 */
function lodBiasFactor(rt: WebgpuPagesRuntime) {
  const { gpu } = rt
  if (!gpu.temporal?.frame.active || !cutSetting(rt, 'cutLodBiasFollowsUpscale')) return 1
  const upscale = gpu.displaySize[0] / Math.max(1, gpu.targetSize[0])
  return Math.min(
    upscale * 2 ** -cutSetting(rt, 'cutLodBiasOffset'),
    2 ** -cutSetting(rt, 'cutLodBiasMin'),
  )
}

/** The fraction of the screen error the cut's GPU time budget asks of the drawn view's cut: the
 *  main view's, whose time the budget measures; 1 for a view drawn beside it, or no budget. */
function edgeFraction(rt: WebgpuPagesRuntime) {
  const { views } = rt
  if (views.active !== views.main) return 1
  return views.main.scale.edge.ask(
    cutSetting(rt, 'cutEdgeScaleBudgetMs'),
    cutSetting(rt, 'cutEdgeScaleMinPercent'),
  )
}

/**
 * The drawn view's selection uniforms under `cam`: its pixels at the size the image is drawn at,
 * the image's render matrix — its jitter included — the boxes' pixel centres are found with, the
 * culls the host turned off, the scale of the draw distances, the view's clip plane and filter, the
 * frame. The threshold the cut reads is the host's pixels per edge divided by the view's
 * level-of-detail factor (`lodBiasFactor`) and the streaming quality scale
 * (`../../geometry/residency/poolPressure.ts`): residency coarsens, one DAG level where a page is
 * missing (`../../geometry/cut/rule.ts`) — or, where a GPU time budget asks it, by the lesser of
 * that scale and the edge scale's fraction, the main view's cut alone: the view whose time the
 * budget measures (`../scale/scaleControl.ts`, `cutEdgeScaleBudgetMs`).
 */
function writeCutUniforms(rt: WebgpuPagesRuntime, cam: EngineCamera, pixelError: number) {
  const { run, gpu, services } = rt,
    uniforms = run.selectionUniforms,
    size = gpu.targetSize
  const scale = Math.min(services.residency.qualityScale, edgeFraction(rt))
  const threshold = pixelError / (lodBiasFactor(rt) * scale)
  cameraSelectionUniforms(cam, threshold, size, uniforms, taaRenderMatrix(rt, cam))
  uniforms.cullOff =
    (cutSetting(rt, 'cutFrustumCulling') ? 0 : CULL_FRUSTUM_OFF) |
    (cutSetting(rt, 'cutMinLodCulling') ? 0 : CULL_MIN_LOD_OFF) |
    (cutSetting(rt, 'cutDrawDistanceCulling') ? 0 : CULL_DRAW_DISTANCE_OFF) |
    (cutSetting(rt, 'cutDistanceCullToSphereEdge') ? 0 : CULL_SPHERE_EDGE_OFF) |
    (planeCullOn(rt) ? 0 : CULL_CLIP_PLANE_OFF)
  // What the view does with its plane beside the cull: its raster cuts at it, a mirror's culls what rests on it.
  uniforms.clipFlags = viewClipFlags(rt, cam)
  // The view's clip plane and its lists of hidden and shown objects (`./cutViewSet.ts`).
  writeCutViewSet(rt, cam, uniforms, cutSetting(rt, 'cutViewFiltering'))
  // The scales the draw distances are judged by from the same eye.
  writeDrawDistanceScales(rt, cam, uniforms)
  // What the cut judges the rasters by: the software raster, the edge a cluster goes to the hardware
  // raster at, the tessellation, the depth buckets (`../../visibility/raster/judgement.ts`).
  writeRasterJudgement(rt, cam, size[1], uniforms)
  // The clock a cut in two passes is known by.
  uniforms.frame = run.frame
}

/** The view's selection uniforms written, its last readback adopted and its cut admitted. */
function adoptAndAdmit(rt: WebgpuPagesRuntime, cam: EngineCamera, pixelError: number) {
  const { run, services } = rt,
    marks = rt.timing.marks
  // A frozen cut keeps the uniforms of the camera it froze at (`./cutFreeze.ts`).
  if (cullStep(rt) !== 'held') writeCutUniforms(rt, cam, pixelError)
  // The caps the session's settings give the cut's lists, from its next cut on.
  run.gpuSelection?.holdLists(cutListCaps(rt.context))
  adoptPendingFreeze(rt)
  // An image that adopts no readback moves no page; the adoption reports what it actually moved.
  run.pagesEntered = 0
  run.pagesExited = 0
  services.adoptViewCut()
  // A scene without a cluster DAG waits for no readback: its counts are the image's own, and it has
  // no cut to move — held, or a still view of unpaged surfaces alone would never be.
  if (!run.gpuSelection) run.gpuMetricsReady = run.cutHeld = run.cutPosesHeld = true
  marks.adoptEnd = cpuNow()
  admitGpuCut(rt)
  marks.admissionEnd = cpuNow()
}

/** The frame's encoder opened, the tables sized by the cut's list followed, the clusters measured, the
 *  occlusion decided and the cut dispatched into it; false when the image stops there. */
function cutFrame(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice, cam: EngineCamera) {
  let cut: boolean
  try {
    const encoder = openFrameEncoder(rt, gpuDevice)
    // Before anything is encoded against them: the decoded table, the bins and the lists the cut's
    // room asks, the raster, the tessellation it holds.
    followPlacementMobility(rt)
    if (followVisibleTables(rt, gpuDevice)) ensureGpuRaster(rt, gpuDevice)
    encodeClusterMeasure(rt, encoder)
    rt.vis.deformationCode?.encodeDeformation(rt, encoder)
    decideOcclusion(rt, cam, restCut(rt, cam))
    cut = dispatchCut(rt, encoder)
  } catch (error) {
    abandonFrameEncoder(rt)
    imageNotDrawn(rt, NOT_DRAWN.encodeFailed)
    rt.diag.diagnosticFailure('gpu-selection-dispatch-failed', error)
    dropFailedView(rt)
    return false
  }
  // A cut that did not run — its tables released or lost; tables that grow are made beside the
  // ones it cuts on — draws nothing: the view keeps the image it has, said not drawn, and the next
  // frame asks again.
  if (!cut) {
    abandonFrameEncoder(rt)
    imageNotDrawn(rt, NOT_DRAWN.tablesHeld)
  }
  return cut
}

/** The cut image's draws encoded and submitted, its counts, timing and trace recorded. */
function encodeImage(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice, cam: EngineCamera) {
  const { run } = rt,
    marks = rt.timing.marks
  marks.selectionEnd = cpuNow()
  logFirstRenderPath(rt)
  const imageBeforeEncode = run.imageRevision
  marks.encodeStart = cpuNow()
  try {
    encodeDraws(rt, gpuDevice, cam)
  } finally {
    // An encode path that returned without submitting would strand the selection's readback slot.
    abandonFrameEncoder(rt)
  }
  marks.cpuEnd = cpuNow()
  // The cut's own triangles came back with the readback, every transparent cluster among them.
  if (run.gpuMetricsReady) run.submittedTriangles = run.selectedTriangles
  recordGpuCutTiming(rt)
  traceGpuCutFrame(rt, cam)
  // An encode that submitted nothing drew no image, said so (a missing target already said why);
  // one that holds its submit for the last image's slot drew it (`../loop/slot.ts`).
  if (run.imageRevision === imageBeforeEncode && !holdsImage(rt))
    return imageNotDrawn(rt, NOT_DRAWN.unsubmitted)
  // Submitted: its verdict published and its poses kept, before the hold keeps it. Its pyramid
  // stands for the next image once the encoder that built it is submitted (`notePyramidBuilt`).
  imageDrawn(rt)
  // The world's time the view's image was drawn at, stamped once it is submitted — never for a
  // frame that drew none —: every pass of the next image, and the hold, compare the time with the
  // view's last image (`worldTimeMoved`).
  run.drawnTime = run.graphClocks.time
  // The image was encoded and submitted in full: it alone allows a hold, and only if the previous
  // one was already identical to it.
  keepWebgpuFrame(rt)
}

/** A send that failed, said by its caller: the image is skipped, never a lost device — only
 *  `device.lost` says that (#1483). A view drawn aside drops its cut: it cuts anew at its next image. */
function dropFailedView(rt: WebgpuPagesRuntime) {
  const { run, views } = rt
  if (views.active === views.main || !run.asideCut) return
  run.asideCut.dispose()
  run.asideCut = undefined
}
