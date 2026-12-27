import { jitterViewProjection, taaJitter, upscalePhases } from './jitter.ts'
import { stampFor } from '../../gpu/core/stampOnSubmit.ts'
import { writeTaaView, type TaaHistoryTerms } from './view.ts'
import { exposureChange, preExposureOf } from '../exposure/pre.ts'
import { copyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { AccumulatedImage } from '../../lighting/deferred/program.ts'
import type { Responsive } from '../../blend/responsive.ts'
import { writtenFilter } from '../../blend/display/displayFilter.ts'
import {
  shownTranslucency,
  shownTranslucencyDrawn,
  shownModulation,
  shownTranslucencyScaled,
} from '../../blend/translucency.ts'
import {
  drawFrameAt,
  imageIntervalMs,
  scaleOfImage,
  taaRuns,
} from '../../frame/backend/state/renderScale.ts'
import {
  countStillImage,
  dropTaaHistory,
  followViewCut,
  stillReachOf,
  viewSettled,
} from './landing.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import { aheadImageSize } from '../../frame/prepare/aheadSize.ts'
import type { MeasuredScene } from './analysis.ts'
import { guideDrawOf, temporalActive, type TaaFrameState } from './frameState.ts'
import type { LentJitter } from '../../frame/backend/state/viewOverrides.ts'
import type { TaaInputs } from './inputs.ts'
import { followVelocity, keepImage, readVelocityInputs } from './velocityFrame.ts'
import { taaViewCode } from '../../visibility/shader/shadeMode.ts'
import { analysisStepOf, taaKnobs, type AnalysisStep, type AnalysisWork } from './levels.ts'
import { drawnWork, workOf } from './imageWork.ts'
import {
  TEMPORAL_RULES,
  THIN_GEOMETRY_SHADING_RANGES,
  type TemporalValues,
} from '../../../../sdk-core/src/contracts/temporalOptions.ts'
import { resolveSettingsStamped } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { FLAGS_VIEW } from '../../materials/surface/surfaceOutputs.ts'
import { writesResponsive } from '../../frame/prepare/responsiveTarget.ts'
import { distortedThisImage } from '../../blend/distortion.ts'
import { layerMotionTarget, layerMotionThisImage } from '../../blend/layerMotionHeld.ts'
import { keepFrame, planFrame, type FrameSlices } from './historyFrames.ts'
import { sameShape, wantedShapeOf, type HistoryShape } from './historyShape.ts'
import { executionOf } from './waveOps.ts'
import { remakeTemporalFormats } from './prepare.ts'
import { fuseMotionBlur, motionBlurPlanned } from '../../frame/render/effectsFrame.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The size the translucency the image was composed with was drawn at (`shownTranslucencyDrawn`), rewritten by each image. */
const translucencyDrawn = new Float32Array(2)
/** What the pass's uniform says of its history this image (`writeTaaView`), rewritten by each. */
const historyTerms = {} as { -readonly [K in keyof TaaHistoryTerms]: TaaHistoryTerms[K] }
/** The pass's settings this image, resolved in place: the one reading of them every image makes. */
const settings = {} as TemporalValues

/** What the thin coverage measure reads of this image, rewritten by each. */
const measured = frameRecord({} as MeasuredScene)

/** The image each view's measures were last taken for. */
const measuredAt = new WeakMap<object, number>()

/**
 * The measures the analysis takes on the scene before any translucency is composed onto `image` —
 * the lit image, or the one its depth of field blurred where no near layer came before —, once an image, where the flicker measure or the thin geometry
 * detection runs (`TemporalAntialiasing.measure`): the flicker luma exposed as the shading rejection
 * measures it (the shading's exposure offset, `view.preExposure.y`), the material's coverage where the detection runs. Called before each
 * composition of the translucency (`../../frame/render/encodeBlend.ts`, `surfaceLighting.ts`), the
 * first one measuring.
 */
export function measureBeforeTranslucency(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  image: GPUTextureView,
) {
  const temporal = rt.gpu.temporal,
    { gpu, vis, run } = rt
  if (!temporal?.frame.active || !vis.visView || !vis.pageTable || !gpu.surfaces) return
  if (measuredAt.get(temporal) === run.frame) return
  resolveSettingsStamped(TEMPORAL_RULES, rt.context, settings)
  const work = imageWorkOf(
    rt,
    temporal,
    workOf(taaKnobs(gpu.temporalLevel, settings), taaViewCode(run.diagnostic), settings),
  )
  if (!work.flicker && !work.thin) return
  const scale = 2 ** settings.temporalShadingExposureOffset
  measured.ids = vis.visView
  measured.pages = vis.pageTable
  measured.flags = gpu.surfaces.views()[FLAGS_VIEW]
  measured.range = THIN_GEOMETRY_SHADING_RANGES.indexOf(settings.temporalThinGeometryShadingRange)
  if (temporal.measure(encoder, image, measured, gpu.targetSize, scale, work.thin))
    measuredAt.set(temporal, run.frame)
}

/** Whether the analysis `work` makes a history it left unwritten describe no image: a flicker or
 *  thin geometry measure running again after images without it. Such a history starts again, with
 *  the history it is told against (`keepAnalysis`). */
const analysisRestarts = (state: TaaFrameState, work: AnalysisWork) =>
  (work.flicker && !state.flickerRan) || (work.thin && !state.thinRan)

/** Keeps the analysis `work` this image runs, the history started again where `restart`
 *  (`analysisRestarts`). */
function keepAnalysis(
  encoder: GPUCommandEncoder,
  state: TaaFrameState,
  work: AnalysisWork,
  restart: boolean,
) {
  if (restart) dropTaaHistory(state)
  // Ran once `encoder` is submitted (`stampFor`): an image dropped ran nothing its retry counts on.
  const next = stampFor(encoder, state)
  next.set('flickerRan', work.flicker)
  next.set('thinRan', work.thin)
}

/**
 * Image entry of the pass, called once per image drawn, where the image's motion is known. A view
 * with no pass — a surface capture, a capture image drawn with it off — and a diagnostic view do
 * not accumulate: they render at the centre of the pixel, as their contract says; so does an image
 * with the pass off, drawn at the controller's scale (`scaleOfImage`), which the composition
 * upscales. A colour
 * capture holds a pass of its own and accumulates its images (`startCaptureAccumulation`). Otherwise the current
 * rank's jitter is set on the render view-projection, selection always reads the engine camera's
 * own planes. The pass runs on every image drawn, so a still view keeps converging; its history
 * is reset on a view cut alone (`dropTaaHistory`), the jitter back to phase zero with it;
 * each display pixel between render texels meets the phases that align with it (`sampleWeight`).
 */
export function beginTaaFrame(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  const temporal = rt.gpu.temporal
  // What an image asked and not drawn puts back (`undoTaaFrame`).
  if (temporal) {
    temporal.frame.stochasticBefore = temporal.frame.stochasticSample
    temporal.frame.guideDrawBefore = temporal.frame.guideDraw
  }
  // Switched off, the pass is kept but nothing accumulates (`setWebgpuTemporalAntialiasing`).
  const active = taaRuns(rt)
  if (temporal) {
    temporal.frame.active = active
    // The water of this image has yet to say where it samples.
    temporal.inputs.place = undefined
    temporal.frame.laidBefore = temporal.frame.laid
    temporal.frame.laid = false
  }
  // The motion the passes read is measured once, by the velocity stage (`encodeVelocity`).
  followVelocity(rt, active)
  // The lighting's noise turns on every image drawn, with the pass or without it; a capture drawn aside, with no pass of its
  // own, is not the view's, and leaves its sequence as it was.
  // A session that freezes its temporal sequences leaves the sample where it is.
  if (temporal && (active || !rt.capture.capturing) && rt.context.freezeTemporalSequences !== true)
    temporal.frame.stochasticSample++
  // The resolve's own noise follows the noise clock, as the lighting's does: the final image of an establishment is drawn at zero.
  // The shading history draws by that index, and by one more each image where the clock is frozen.
  if (temporal) {
    temporal.frame.noise = noiseFrame(rt)
    temporal.frame.guideDraw = guideDrawOf(
      temporal.frame,
      rt.context.freezeTemporalSequences === true,
    )
  }
  if (!temporal || !active) {
    // No temporal upscaler: the dynamic scale still steers a beauty image, which the composition
    // upscales spatially; a capture or a diagnostic view is drawn at the bounds' maximum.
    const { scale, steered } = scaleOfImage(rt, true)
    return drawFrameAt(rt, scale, steered)
  }
  const state = temporal.frame
  followViewCut(state, rt.run.gate.temporalRevision)
  // At the controller's scale (`scaleOfImage`); a texture convergence is not steered.
  const { scale, steered } = scaleOfImage(rt, false)
  drawFrameAt(rt, scale, steered)
  // The jitter is in the pixels the frame is drawn in; its phases follow the ratio to the display.
  const { targetSize, displaySize } = rt.gpu
  state.phases = upscalePhases(targetSize[0], displaySize[0])
  taaJitter(state.sample, state.jitter, state.phases)
  state.jitterGrid[0] = targetSize[0]
  state.jitterGrid[1] = targetSize[1]
  jitterViewProjection(
    state.viewProjection,
    cam.viewProjection,
    state.jitter[0],
    state.jitter[1],
    targetSize[0],
    targetSize[1],
  )
}
/** An image `beginTaaFrame` began and that was not drawn (`imageNotDrawn`,
 *  `../../frame/loop/hold.ts`): the lighting's sample and the histories' draw index put back as
 *  they stood, so that a frame no image showed advances no temporal clock. The history itself is
 *  only kept by an image whose resolve ran (`keepTaaImage`), the jitter's rank with it. */
export function undoTaaFrame(rt: WebgpuPagesRuntime) {
  const frame = rt.gpu.temporal?.frame
  if (!frame) return
  frame.stochasticSample = frame.stochasticBefore
  frame.guideDraw = frame.guideDrawBefore
  // The image to come follows the last one drawn.
  frame.laid = frame.laidBefore
}
/** The jitter the active view's owner lends its image (`ViewOverrides.jitter`), none where it is steady. */
function followedJitter(rt: WebgpuPagesRuntime, { overrides } = rt.views.active) {
  const lent = overrides?.jitter
  return lent && lent.grid[0] > 0 ? lent : undefined
}

/** The lent offset on an axis, brought from its grid to the pixels of `size`. */
const lentPixels = (lent: LentJitter, size: ArrayLike<number>, axis: number) =>
  (lent.offset[axis]! * size[axis]!) / lent.grid[axis]!

/**
 * What the main view's image about to be drawn takes, as `beginTaaFrame` will set it: its size in the targets into `size`, and, where its
 * temporal pass runs, its jitter in pixels into `jitter` (the same sample of the same phases), or the jitter its owner lends it
 * (`ViewOverrides.jitter`, a reference capture's sample); false, `jitter` untouched, where it is drawn steady. A history `beginTaaFrame`
 * drops on the view's cut restarts the sample at zero, which only that call knows.
 */
export function aheadTaaImage(rt: WebgpuPagesRuntime, size: number[], jitter: Float64Array) {
  const temporal = rt.gpu.temporal
  const runs = !!temporal && taaRuns(rt)
  aheadImageSize(rt, size)
  const lent = followedJitter(rt, rt.views.main)
  if (lent) {
    for (let axis = 0; axis < 2; axis++) jitter[axis] = lentPixels(lent, size, axis)
    return true
  }
  if (!runs) return false
  taaJitter(temporal.frame.sample, jitter, upscalePhases(size[0]!, rt.gpu.displaySize[0]))
  return true
}

/** The jitter this image's scene is drawn with, in the pixels of its target (`gpu.targetSize`), into `out`: what the render matrix
 *  (`taaRenderMatrix`) is shifted by — the lent offset brought to the target's grid where the view's owner lends one
 *  (`ViewOverrides.jitter`), the temporal pass's where the image accumulates —; `null`, `out` set to (0, 0), where it is drawn
 *  steady: what the lighting's view words are handed, then +0. */
export function taaDrawnJitter<Out extends { [axis: number]: number }>(
  rt: WebgpuPagesRuntime,
  out: Out,
): Out | null {
  const lent = followedJitter(rt)
  const frame = rt.gpu.temporal?.frame
  if (!lent && !frame?.active) {
    out[0] = out[1] = 0
    return null
  }
  const { targetSize } = rt.gpu
  for (let axis = 0; axis < 2; axis++)
    out[axis] = lent ? lentPixels(lent, targetSize, axis) : frame!.jitter[axis]!
  return out
}

/** `taaDrawnJitter` into `out`, (0, 0) where steady: what every pass that places a pixel of the jittered raster reads (the
 *  reflections, the subsurface, the guides, the selection). */
export const taaRenderJitter = <Out extends { [axis: number]: number }>(
  rt: WebgpuPagesRuntime,
  out: Out,
) => (taaDrawnJitter(rt, out), out)

/** Render matrix of this image: the camera's when the image does not accumulate. */
export function taaRenderMatrix(rt: WebgpuPagesRuntime, cam: EngineCamera): ArrayLike<number> {
  const lent = followedJitter(rt)
  if (lent)
    return jitterViewProjection(
      lent.matrix,
      cam.viewProjection,
      lent.offset[0],
      lent.offset[1],
      lent.grid[0],
      lent.grid[1],
    )
  const temporal = rt.gpu.temporal
  return temporal?.frame.active ? temporal.frame.viewProjection : cam.viewProjection
}
/** Render projection of this image into `out`: the camera's projection shifted by the jitter
 *  `beginTaaFrame` set — the same clip offset, from the same jitter and grid, as the render
 *  matrix's —, the camera's own when the image does not accumulate. */
export function taaRenderProjection(rt: WebgpuPagesRuntime, cam: EngineCamera, out: Float64Array) {
  const lent = followedJitter(rt)
  if (lent)
    return jitterViewProjection(
      out,
      cam.projection,
      lent.offset[0],
      lent.offset[1],
      lent.grid[0],
      lent.grid[1],
    )
  const frame = rt.gpu.temporal?.frame
  if (!frame?.active) return copyMatrix4(out, cam.projection)
  const { jitter, jitterGrid } = frame
  return jitterViewProjection(
    out,
    cam.projection,
    jitter[0],
    jitter[1],
    jitterGrid[0],
    jitterGrid[1],
  )
}
/** Writes into `inputs` the lit image and what the blends wrote beside it: the responsiveness they
 *  carry, and the offsets the refracting layers bent the scene by where this image drew them. */
function readSharedInputs(
  rt: WebgpuPagesRuntime,
  inputs: TaaInputs,
  current: GPUTextureView,
  responsive?: Responsive,
) {
  inputs.current = current
  inputs.translucency = shownTranslucency(rt.gpu)
  inputs.modulation = shownModulation(rt.gpu)
  inputs.reducedTranslucency = shownTranslucencyScaled(rt.gpu)
  // Bound where the blends wrote it; else the 1×1 zero: none (`writesResponsive`).
  inputs.responsive = writesResponsive(rt) ? responsive?.view : undefined
  // Bound where this image drew them; else the 1×1 zero, which the uniform says is none.
  inputs.distortion = distortedThisImage(rt)
  // The layers' motion target, bound wherever the frame's targets hold it — the uniform says whether
  // this image's pass drew it (`layerMotionThisImage`) —, so the analysis's groups stay as they were
  // from a moving image to a still one; else the texel of none.
  inputs.layerMotion = layerMotionTarget(rt)
}

/** The pass of the view this image is encoded for. */
type Temporal = NonNullable<WebgpuPagesRuntime['gpu']['temporal']>

/** Remakes the history where the level and these settings ask another shape — a level of another
 *  size, a setting of the resurrection — or the analysis another `step` of its grid, which starts
 *  again; the pass itself, where the history formats the setting asks are not the ones it was made
 *  with. Returns the shape asked. */
function fitHistory(rt: WebgpuPagesRuntime, temporal: Temporal, step: AnalysisStep) {
  const { gpu } = rt
  if (temporal.packed !== settings.temporalHistoryPacked) remakeTemporalFormats(rt, temporal)
  const shape = wantedShapeOf(
    rt,
    temporal,
    gpu.temporalLevel,
    gpu.displaySize[0],
    gpu.displaySize[1],
  )
  if (!temporal.shape || !sameShape(temporal.shape, shape) || temporal.shading.step !== step) {
    const before = temporal.historyBytes
    if (temporal.resize(shape, ...gpu.allocatedSize, step)) dropTaaHistory(temporal.frame)
    gpu.targetBytes += temporal.historyBytes - before
  }
  return shape
}

/** The analysis this image draws of the one `asked` (`drawnWork`), its targets made for its grid's
 *  step by the measures taken before the translucency, the first to read them, so that the pass
 *  after reads the targets of the same step (`fitHistory`, which the pass runs too). */
function imageWorkOf(rt: WebgpuPagesRuntime, temporal: Temporal, asked: AnalysisWork) {
  const work = drawnWork(rt, temporal, asked),
    step = analysisStepOf(work)
  if (temporal.shading.step !== step) fitHistory(rt, temporal, step)
  return work
}

/** What the uniform of an image says besides the camera and the settings: the history's shape and
 *  frames, the level's knobs and analysis, the view, the pre-exposures, and whether a placement moved. */
interface ImageTerms {
  readonly shape: HistoryShape
  readonly slices: FrameSlices
  readonly knobs: ReturnType<typeof taaKnobs>
  readonly work: AnalysisWork
  readonly viewCode: number
  readonly pre: ReturnType<typeof preExposureOf>
  readonly moved: boolean
}

/** Writes the pass's uniform for this image. */
function writeImageUniform(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  temporal: Temporal,
  cam: EngineCamera,
  { shape, slices, knobs, work, viewCode, pre, moved }: ImageTerms,
) {
  const { gpu, vis } = rt
  const { inputs, frame, filterHistory } = temporal
  historyTerms.width = shape.width
  historyTerms.height = shape.height
  historyTerms.scale = frame.historyScale
  historyTerms.field = knobs.reprojectionField
  historyTerms.fieldSpeed = settings.temporalReprojectionFieldSpeed
  historyTerms.resurrects = slices.resurrects
  historyTerms.settings = settings
  writeTaaView(
    device,
    temporal.uniform,
    frame,
    cam,
    gpu.targetSize,
    gpu.displaySize,
    temporal.analysisSize,
    moved,
    !!inputs.filter && filterHistory.written,
    !!vis.deformationCompute || vis.rasters.offsets.length > 0,
    // The interval between the main view's two last images on the clock the world lives by, whichever view is drawn.
    imageIntervalMs(rt),
    viewCode,
    knobs,
    work,
    // The colour history holds light multiplied by the pre-exposure of the image before, brought to this image's by the ratio.
    exposureChange(pre.now, pre.previous),
    historyTerms,
    pre.now,
    shownTranslucencyDrawn(gpu, translucencyDrawn),
    temporal.shading,
    layersOf(rt, frame),
  )
}

/** What the layers give the history to follow this image (`TaaLayerTerms`), rewritten by each image:
 *  their own motion where this image's pass drew it whole (`layerMotionThisImage`), the refraction
 *  where it drew the distortion (`distortedThisImage`), none on an image the velocity stage found
 *  still (`Velocity.still`); how far a still pixel's history reaches as the camera of `frame`
 *  stood (`stillReachOf`), on an image where something moves alone; and whether the images before
 *  it were still as many as settle a view (`viewSettled`), which the pass tells on a still image
 *  alone. */
const layerTerms = { motion: false, refracted: false, still: true, reach: 0, settled: false }
const layersOf = (rt: WebgpuPagesRuntime, frame: TaaFrameState) => {
  const { gpu } = rt
  const render = gpu.targetSize[0],
    display = gpu.displaySize[0],
    most = settings.temporalHistorySampleCount
  layerTerms.still = gpu.velocity?.still !== false
  layerTerms.motion = layerMotionThisImage(rt) !== undefined
  layerTerms.refracted = distortedThisImage(rt) !== undefined
  // The reach on an image the engine finds moving alone, the verdict the still images are counted by
  // (`keepTaaImage`, `TaaFrameState.accumulated`) and the hold reads (`taaConverged`): a view drawn
  // for ever because something moves keeps its still pixels from shimmering; a still image weighs
  // one whole history, so a still view forgets the view before as a history of one does
  // (`taaForgettingImages`) and is held then.
  layerTerms.reach = layerTerms.still ? 0 : stillReachOf(frame, render, display, most)
  // Told on a still image alone (`writeLayers`): an image where something moves begins a run anew.
  layerTerms.settled = layerTerms.still && viewSettled(frame, render, display, most)
  return layerTerms
}

/** Keeps what the next image reads of this one: its camera and frame, the number of
 *  still images — an image that is not still begins the run again —, and the ranks of the jitter
 *  and of the lighting samples. */
function keepTaaImage(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  state: TaaFrameState,
  cam: EngineCamera,
  { slices, pre }: ImageTerms,
  holds: boolean,
  still: boolean,
) {
  const { targetSize } = rt.gpu
  // What the next image reads of this one is its once `encoder` is submitted (`stampFor`): the
  // frame's slot written in place, which a retry of the same image writes again.
  const next = keepImage(rt, encoder, state, targetSize),
    ring = stampFor(encoder, state.ring)
  keepFrame(state.ring, slices, holds, cam.viewProjection, cam.eye, pre.now, targetSize, ring)
  countStillImage(state, still, next)
  next.set('sample', (state.sample + 1) % state.phases)
}

/** Whether this image runs the pass `temporal`: on, the surfaces drawn, and the vectors and the
 *  placements' motion of the velocity stage, drawn before the lighting (`encodeVelocity`), measured
 *  and read into its inputs — the pass reads them, and its decisions about this image. Nothing is
 *  flattened for the motion blur until the image asks it (`fuseMotionBlur`). */
function readMotion(rt: WebgpuPagesRuntime, temporal: Temporal | undefined): temporal is Temporal {
  const { velocity, surfaces } = rt.gpu
  if (temporal) temporal.inputs.flatten = undefined
  if (!temporal?.frame.active || !surfaces || !velocity?.measured) return false
  if (!readVelocityInputs(rt, temporal.inputs)) return false
  temporal.inputs.vectors = velocity.vectors
  return true
}

/** Whether the pass writes the half-size image the scene's chain reads, beside the resolved
 *  colour: nothing then draws it — unless the quality asks the chain's own pass for it, or the
 *  motion blur, which draws after and writes its own, does (`temporalDownsampleQuality`). */
const writesHalf = (rt: WebgpuPagesRuntime) =>
  settings.temporalDownsampleQuality === 'low' && !motionBlurPlanned(rt)

/** The motion blur flattens its motion in the nearest velocity, which dilates it: the blur's targets and uniform are set up here, ahead of
 *  the dispatch. Its program swapped in: until it lands the blur flattens its own motion, as where the device cannot bind it, no frame held. */
function readBlur(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  inputs: NonNullable<WebgpuPagesRuntime['gpu']['temporal']>['inputs'],
) {
  inputs.flatten = fuseMotionBlur(rt, cam, rt.gpu.velocity!)
  if (inputs.flatten) rt.gpu.temporal!.fusedSwapped(inputs.flatten.variant, rt.run.gate)
}

/**
 * Encodes this image's temporal pass and its display layers; returns the accumulated image
 * composition reads, `undefined` when none. Writes the uniform, advances the jitter, keeps the
 * unjittered view-projection, the render grid the render-resolution histories are
 * kept at; its motion is the velocity stage's (`encodeVelocity`); the image is reconstructed to the
 * display from whatever size it was drawn at. `responsive`, cleared when blends draw, holds the
 * responsiveness the blends and transmissive layers carry (`../../blend/responsive.ts`), which the
 * analysis reads as the flags of the pixel. The as-is pixels of a debug view are none of its: the
 * composition draws them over its output (`../../lighting/deferred/shaders.ts`).
 */
export function encodeTaaPass(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  current: GPUTextureView,
  responsive?: Responsive,
): AccumulatedImage | undefined {
  const { gpu, run } = rt,
    { temporal } = gpu
  if (!readMotion(rt, temporal)) return undefined
  const { inputs } = temporal,
    velocity = gpu.velocity!
  const state = temporal.frame,
    { moved, still } = velocity
  inputs.filter = writtenFilter(gpu.displayFilter) // `displayFilter.ts`
  resolveSettingsStamped(TEMPORAL_RULES, rt.context, settings)
  const pre = preExposureOf(rt)
  const knobs = taaKnobs(gpu.temporalLevel, settings),
    viewCode = taaViewCode(run.diagnostic)
  const work = drawnWork(rt, temporal, workOf(knobs, viewCode, settings)),
    restart = analysisRestarts(state, work)
  const shape = fitHistory(rt, temporal, analysisStepOf(work))
  // The frames this image reads and writes in the history, which starts again with the analysis.
  const holds = state.hasHistory && !restart
  const slices = planFrame(state.ring, holds)
  const half = writesHalf(rt)
  const execution = executionOf(rt, device),
    // A diagnostic view of the pass is stored to its own target, the frames written as the beauty
    // writes them (`viewOut`, `resolveWgsl.ts`).
    viewed = viewCode !== 0
  // Where the water says where it read its bed, alone: any other image is drawn as without that rule.
  inputs.seeks = still === false && !!velocity.movers && !!inputs.place
  // The analysis, the update and the resolve run whole or not at all: a pass missing a program leaves
  // the histories, the flags and the counts as the last image left them, swapped in (`listSwapped`).
  if (!temporal.ready(run.gate, inputs, slices, work, half, execution, viewed)) return undefined
  keepAnalysis(encoder, state, work, restart)
  state.slices = slices
  // Weighed on the pre-exposed colour as the image holds it (`1 / (luma + 4)`), never the exposure composed later.
  const terms = { shape, slices, knobs, work, viewCode, pre, moved }
  writeImageUniform(rt, device, temporal, cam, terms)
  readSharedInputs(rt, inputs, current, responsive)
  readBlur(rt, cam, inputs)
  const output = temporal.encode(
    encoder,
    inputs,
    gpu.targetSize,
    slices,
    cam.perspective === 0,
    work,
    half,
    execution,
    viewed,
  )
  countTaaBytes(rt, temporal, !!inputs.filter, viewed)
  keepTaaImage(rt, encoder, state, cam, terms, holds, still)
  return output
}

/** The bytes the pass's filtered layers and its diagnostic view hold beyond the targets counted. */
function countTaaBytes(
  rt: WebgpuPagesRuntime,
  temporal: Temporal,
  filter: boolean,
  viewed: boolean,
) {
  if (filter) rt.gpu.targetBytes += temporal.layers.uncounted()
  if (viewed) rt.gpu.targetBytes += temporal.viewUncounted()
}

/** Jitter phases of the view's cycle: one without temporal accumulation. */
export const taaPhaseCount = (rt: WebgpuPagesRuntime) =>
  temporalActive(rt.gpu.temporal?.frame) ? rt.gpu.temporal!.frame.phases : 1
