import { storageTexture } from '../../gpu/core/storageTexture.ts'
import { wantsSubsurface } from '../../materials/surface/subsurface.ts'
import { forgetCapturedImage } from '../backend/state/capture.ts'
import { dropShownDisplay, keepShownDisplay } from '../io/displayRead.ts'
import { wantsPhysicalLobes } from './lobesTarget.ts'
import {
  DEPTH_FORMAT,
  DISPLAY_FORMAT,
  DISPLAY_LIGHT_FORMAT,
  FEEDBACK_FORMAT,
  hdrTargetDescriptor,
} from '../../scene/targetFormats.ts'
import { createSurfaceBuffer } from '../../materials/surface/surfaceAllocation.ts'
import { viewClosureMax } from './closures.ts'
import { closuresHeld } from '../../materials/surface/surfaceOutputs.ts'
import { createBackdrop, holdsRefraction } from '../../blend/transparent/transmission.ts'
import {
  createTranslucency,
  disposeTranslucency,
  translucencyBytes,
} from '../../blend/translucency.ts'
import { upsamplePipelinesOf } from '../../blend/translucencyCompose.ts'
import { sizeInPlace, translucencyPrograms } from './translucencyPrograms.ts'
import { sortedTranslucencyCode } from '../../modules/sortedTranslucency/engine.ts'
import { chainCompiled } from '../../lighting/deferred/fullscreen.ts'
import { askedWhileLoading } from '../../lighting/deferred/compileLedger.ts'
import { readSeparateTranslucencySetting } from '../../../../sdk-core/src/contracts/separateTranslucencyOptions.ts'
import { readFilmSetting } from '../../../../sdk-core/src/contracts/filmOptions.ts'
import { translucencyDepthPipelines } from '../../blend/translucencyDepth.ts'
import { upsampleResponsivePipelines } from '../../blend/translucencyResponsive.ts'
import { translucencyFits } from '../../blend/translucencyScale.ts'
import { createScreenReflection } from '../../lighting/reflections/gpu.ts'
import { reflectionsTraceReady } from '../../modules/reflections/engine.ts'
import { dropAside, releaseSet } from './targetsSet.ts'
import { ensureTaaTargets } from '../../post/taa/prepare.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { displayApart, type FrameSize } from '../backend/state/renderScale.ts'
import { makeResponsive, programsResponsive } from './responsiveTarget.ts'
import { programsMoved } from '../../blend/layerMotionHeld.ts'
import { makeLayerMotionTarget } from '../../blend/layerMotion.ts'
import {
  drawsLateTranslucency,
  drawsTranslucency,
  lateImageSize,
  makesDisplayColor,
  sceneBlends,
  translucencyExtentOf,
} from './targetAllocation.ts'
import { BUDGET_EXCEEDED, GpuBudgetExceeded } from '../../gpu/core/ledgerBooks.ts'
import { ledgerRoom } from '../../gpu/core/deviceLedger.ts'
import { attachmentUsage } from '../../gpu/core/attachmentTexture.ts'

/** True when the drawn view's frame targets in place are those of `size`, both sizes alike, the
 *  layers' motion target among them exactly where their plan counts it (`programsMoved`): a need that
 *  comes or goes — the temporal pass turned, the first layer, the programs' sorting — asks the set
 *  again, never a target made or freed within a frame. A set without it is still one the frames draw
 *  in meanwhile (`targetsHold`): an image follows no layer's motion there. */
export function targetsFit(rt: WebgpuPagesRuntime, size: FrameSize) {
  const { gpu } = rt
  return (
    targetsHold(rt, size.apart) &&
    !!gpu.layerMotion === programsMoved(rt) &&
    gpu.allocatedSize[0] === size.renderWidth &&
    gpu.allocatedSize[1] === size.renderHeight &&
    gpu.displaySize[0] === size.width &&
    gpu.displaySize[1] === size.height
  )
}

/** True when the drawn view's frame targets in place hold all a frame asks of them, whatever their
 *  sizes: a display colour of its own (`apart`) or none, what the session's surfaces draw into. */
export function targetsHold(rt: WebgpuPagesRuntime, apart: boolean) {
  const { gpu, vis } = rt
  return (
    !!gpu.hdrTexture &&
    !!gpu.colorTexture === makesDisplayColor(rt, { apart }) &&
    // The distortion's targets are full-size while the session holds a refracting surface.
    !!gpu.backdrop?.active === holdsRefraction(rt) &&
    // The translucency targets are full-size once the session holds a blend or a pool (`drawsTranslucency`).
    !!gpu.translucency?.active === drawsTranslucency(rt) &&
    // The late set of them is made once the session holds a layer drawn after the motion blur.
    !!gpu.translucency?.late === drawsLateTranslucency(rt) &&
    displayApart(gpu) === apart &&
    !!gpu.surfaces &&
    gpu.surfaces.hasSubsurface === wantsSubsurface(rt) &&
    // The lobes target is remade alone when it flips (`followLobes`), never the whole set.
    !!gpu.reflection &&
    // The front depth the blends write is full-size once the session holds a blend: one that joined
    // a session opened without remakes it (`sceneBlends`).
    gpu.reflection.front.wanted === sceneBlends(rt) &&
    !!vis.visTexture
  )
}

/** Releases the frame targets in place: none is drawn into or presented until the next are made.
 *  The view's temporal history goes with them — a capture draws in a view of its own —, unless
 *  `keepHistory`: the display's size stays, only the render size changes, and the display holding
 *  the image the canvas shows is kept until a frame composes into the next (`keepShownDisplay`).
 *  Targets made aside for this view go too (`targetsAside.ts`): those in place are what they were
 *  to replace. */
export function releaseTargets(rt: WebgpuPagesRuntime, keepHistory = false) {
  const { gpu, vis, capture } = rt
  dropAside(rt)
  keepShownDisplay(rt, keepHistory)
  releaseSet(gpu, vis)
  // The targets go, and with them the buffers the sorted layers were collected in, given back whole only here.
  if (gpu.device) sortedTranslucencyCode()?.disposeOit(gpu.device, gpu)
  forgetCapturedImage(capture)
  if (!keepHistory) gpu.temporal?.release()
}

/** The texture-feedback target, made while the pipelines write it (`./feedbackVariant.ts`, which
 *  makes and releases it in place): the material classes' shading stores its requests, the
 *  transparents draw theirs; only the A/B diagnostic copies it out. */
export function makeFeedbackTarget(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  width: number,
  height: number,
) {
  rt.gpu.feedbackTexture = storageTexture(
    device,
    'Trillion3D texture feedback target',
    { width, height },
    FEEDBACK_FORMAT,
    {
      also:
        GPUTextureUsage.RENDER_ATTACHMENT |
        (rt.context.feedbackTargetAB ? GPUTextureUsage.COPY_SRC : 0),
    },
  )
  rt.gpu.feedbackView = rt.gpu.feedbackTexture.createView()
}

/**
 * Makes the frame targets of `size`, of `targetBytes` before the history: what `targetGrant.ts`
 * runs under the device's out-of-memory check, the targets in place released first, the view's
 * Hi-Z pyramid brought to the render size. The display kept for the image the canvas shows
 * (`keepShownDisplay`) is the device's while it lives: kept only where the budget's room holds
 * these targets beside it, else let go — a capture then draws first —, never the targets refused
 * nor the scale stepped down for it. Returns what releases them again, and what they cost
 * (`frame-allocation`).
 */
export function makeTargets(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  size: FrameSize,
  targetBytes: number,
) {
  const { gpu, vis } = rt,
    { renderWidth: width, renderHeight: height } = size
  releaseTargets(
    rt,
    !!gpu.hdrTexture && gpu.displaySize[0] === size.width && gpu.displaySize[1] === size.height,
  )
  if (ledgerRoom(device) < targetBytes) dropShownDisplay(rt)
  buildTargets(rt, device, size, targetBytes)
  // The view's pyramid is one of its targets (#1483): refused, the targets are, for memory.
  if (vis.gpuHiz && !vis.gpuHiz.resize(device, width, height))
    throw new GpuBudgetExceeded(`${BUDGET_EXCEEDED}: the Hi-Z pyramid`)
  return { allocation: targetAllocationOf(rt), destroy: () => releaseTargets(rt) }
}

/** What the drawn view's targets cost, as `frame-allocation` says it. */
export const targetAllocationOf = (rt: WebgpuPagesRuntime) => ({
  frame: rt.run.frame,
  width: rt.gpu.allocatedSize[0],
  height: rt.gpu.allocatedSize[1],
  allocationBytes: rt.gpu.targetBytes,
  captureAllocationBytes: rt.capture.captureAllocationBytes,
  surfaceVersion: 1,
})

/** The maker of a texture of the render size under a label, or of another extent and usage. */
const targetMaker =
  (device: GPUDevice, width: number, height: number, usage: GPUTextureUsageFlags) =>
  (
    label: string,
    format: GPUTextureFormat,
    targetUsage = usage,
    extent: GPUExtent3DDict = { width, height },
  ) =>
    device.createTexture({
      label,
      size: extent,
      format,
      usage: targetUsage,
      // The display seen as light too, for what blends over it in light (`DISPLAY_LIGHT_FORMAT`).
      ...(format === DISPLAY_FORMAT ? { viewFormats: [DISPLAY_LIGHT_FORMAT] } : {}),
    })

type TargetMaker = ReturnType<typeof targetMaker>

/** The display colour, the depth, the HDR target, the feedback, the surface buffer and the
 *  responsive targets, at the render size. */
function makeRenderTargets(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  size: FrameSize,
  target: TargetMaker,
  usage: GPUTextureUsageFlags,
) {
  const { gpu, vis } = rt,
    { renderWidth: width, renderHeight: height } = size
  gpu.colorTexture = makesDisplayColor(rt, size)
    ? target('Trillion3D display color', DISPLAY_FORMAT)
    : undefined
  gpu.depthTexture = target(
    'Trillion3D opaque depth',
    DEPTH_FORMAT,
    usage | GPUTextureUsage.COPY_DST,
  )
  // One of the two HDR targets that take turns, the other the reflection's (`createLitImage`).
  gpu.hdrTexture = device.createTexture(hdrTargetDescriptor(width, height))
  if (vis.writesFeedback) makeFeedbackTarget(rt, device, width, height)
  gpu.surfaces = createSurfaceBuffer(device, width, height, {
    subsurface: wantsSubsurface(rt),
    emissiveAo: vis.writesEmissiveAo,
    lobes: wantsPhysicalLobes(rt),
    closures: viewClosureMax(rt),
  })
  if (programsResponsive(rt)) makeResponsive(rt, device, width, height)
  // The layers' motion target, where the plan counted it (`frameTargetAllocation`).
  if (programsMoved(rt, width, height)) makeLayerMotionTarget(rt, device, width, height)
}

/** The display's texture and the views of the display, depth and HDR targets. */
function makeDisplayTargets(
  rt: WebgpuPagesRuntime,
  size: FrameSize,
  target: TargetMaker,
  usage: GPUTextureUsageFlags,
) {
  const { gpu } = rt
  gpu.displayTexture = size.apart
    ? target('Trillion3D display', DISPLAY_FORMAT, usage, {
        width: size.width,
        height: size.height,
      })
    : gpu.colorTexture!
  gpu.displayView = gpu.displayTexture.createView()
  gpu.displayLightView = gpu.displayTexture.createView({ format: DISPLAY_LIGHT_FORMAT })
  // The display colour's view, the display's own: apart, none is made (`makesDisplayColor`).
  gpu.colorView = gpu.colorTexture
    ? size.apart
      ? gpu.colorTexture.createView()
      : gpu.displayView
    : undefined
  gpu.depthView = gpu.depthTexture!.createView()
  gpu.hdrView = gpu.hdrTexture!.createView()
}

/** The backdrop, the translucency targets and the screen reflection, at the render size. */
function makeBlendTargets(rt: WebgpuPagesRuntime, device: GPUDevice, size: FrameSize) {
  const { gpu } = rt,
    { renderWidth: width, renderHeight: height } = size
  gpu.backdrop = createBackdrop(device, width, height, holdsRefraction(rt))
  makeTranslucencyTargets(rt, device, size)
  gpu.reflection = createScreenReflection(
    device,
    width,
    height,
    sceneBlends(rt),
    rt.setup.reflectionStatistics,
    closuresHeld(viewClosureMax(rt)),
    // Its settings trace once the session holds the trace's code and kernels and the front stage
    // its front layer is drawn with: the image of the traced reflections module off until all landed.
    () => reflectionsTraceReady(rt),
  )
}

/** The pixels of the translucency targets a set of `size` makes (`createTranslucency`): what the sorted translucency's buffers are laid
 *  out for (`oitBytesFor`). */
export function translucencyPixelsOf(rt: WebgpuPagesRuntime, size: FrameSize) {
  if (!drawsTranslucency(rt)) return 1
  const extent = translucencyExtentOf(rt, size)
  return extent.scaled ? extent.width * extent.height : size.renderWidth * size.renderHeight
}

/** What the translucency targets take of the budget for `size` (`translucencyBytes`). */
function translucencyBudget(rt: WebgpuPagesRuntime, size: FrameSize) {
  const extent = translucencyExtentOf(rt, size)
  return translucencyBytes(
    drawsTranslucency(rt),
    drawsLateTranslucency(rt),
    extent.width,
    extent.height,
    lateImageSize(size),
    extent.scaled,
  )
}

/** What decided the size of the translucency targets the last time they were looked at (`followTranslucency`): the share, the basis, the
 *  alpha and display-layer switches and the allocated and display sizes; `scratch` is this image's, filled in place. */
const followed = new WeakMap<object, number[]>()
const scratch = [0, 0, 0, 0, 0, 0, 0, 0]

/**
 * At every image's start: the translucency targets are remade alone when the settings that name their size (the share, the basis) no
 * longer fit them (`translucencyFits`) — the frame's other targets stay, and so do the sorted layers' buffers (the targets alone are given
 * back). Nothing is allocated where the numbers that decide the size are those it was last looked at with. Where the new targets are the
 * smaller kind, the swap waits for the programs they run to compile (`reducedCompiled`), the old targets drawing in the meantime: the layers
 * do not vanish. The bytes they take are followed in `gpu.targetBytes`.
 */
export function followTranslucency(rt: WebgpuPagesRuntime) {
  const { gpu } = rt,
    device = gpu.device,
    old = gpu.translucency
  if (!device || !old) return
  scratch[0] = readSeparateTranslucencySetting(rt, 'translucencyScreenPercentage')
  scratch[1] = readSeparateTranslucencySetting(rt, 'translucencyResolutionBasis')
  scratch[2] = Number(!!readFilmSetting(rt, 'propagateAlpha'))
  scratch[3] = Number(!!rt.blendState.filtersDisplay)
  scratch[4] = gpu.allocatedSize[0]
  scratch[5] = gpu.allocatedSize[1]
  scratch[6] = gpu.displaySize[0]
  scratch[7] = gpu.displaySize[1]
  const last = followed.get(old)
  if (last && last.every((value, at) => value === scratch[at])) return
  const size = sizeInPlace(gpu)
  const extent = translucencyExtentOf(rt, size)
  if (translucencyFits(old, extent)) return void followed.set(old, [...scratch])
  if (extent.scaled && !reducedCompiled(device, !!old.late)) return
  const before = translucencyBytes(
    old.active,
    !!old.late,
    old.extent[0],
    old.extent[1],
    lateImageSize(size),
    !!old.reduced,
  )
  disposeTranslucency(gpu)
  makeTranslucencyTargets(rt, device, size)
  followed.set(gpu.translucency!, [...scratch])
  gpu.targetBytes += translucencyBudget(rt, size) - before
}

/** Whether the programs the smaller layers run are compiled (started now where they were not): no frame waits for them. */
const reducedCompiled = (device: GPUDevice, late: boolean) =>
  chainCompiled(
    ...translucencyDepthPipelines(device),
    ...upsampleResponsivePipelines(device),
    ...upsamplePipelinesOf(device, late),
  )

/** The translucency targets of `size`, and their programs asked. */
function makeTranslucencyTargets(rt: WebgpuPagesRuntime, device: GPUDevice, size: FrameSize) {
  const { gpu } = rt,
    { renderWidth: width, renderHeight: height } = size
  const late = drawsLateTranslucency(rt)
  gpu.translucency = createTranslucency(
    device,
    width,
    height,
    drawsTranslucency(rt),
    late ? lateImageSize(size) : undefined,
    translucencyExtentOf(rt, size),
  )
  // Compiled before the frame that makes them for layers that joined (`prepareGrantedTranslucency`).
  // One that is not is asked for the session's first image and started after it: the passes that bind
  // it swap it in (`stageSwapped`), no frame held.
  const { active, reduced } = gpu.translucency
  for (const program of translucencyPrograms(device, active, !!reduced, late))
    askedWhileLoading(device, program)
}

/**
 * Makes the frame targets of `size` in the runtime's groups, which hold none: every pass up to the
 * temporal resolve draws at the render size, the targets' or below it; the history and the display
 * colour are the display's. A new render size at the same display size keeps the temporal history,
 * which is the display's: the image goes on accumulating rather than restarting. `aside`: made
 * beside those in place, the temporal pass's own targets made at the swap (`ensureTaaTargets`).
 */
export function buildTargets(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  size: FrameSize,
  targetBytes: number,
  aside = false,
) {
  const { gpu, vis } = rt,
    { renderWidth: width, renderHeight: height } = size
  const sampled = attachmentUsage(),
    usage = sampled | GPUTextureUsage.COPY_SRC
  const target = targetMaker(device, width, height, usage)
  makeRenderTargets(rt, device, size, target, usage)
  makeDisplayTargets(rt, size, target, usage)
  makeBlendTargets(rt, device, size)
  // Temporal history follows the display size, its render-resolution targets the render size.
  const allocationBytes = targetBytes + ensureTaaTargets(rt, size, aside)
  gpu.targetBytes = allocationBytes
  gpu.allocatedSize = [width, height]
  gpu.allocatedScale = size.scale
  // Drawn at the targets' whole size until an image's entry says its scale (`drawFrameAt`).
  gpu.targetSize = [width, height]
  gpu.displaySize = [size.width, size.height]
  // Visibility targets too: one the device cannot make refuses the set, the mode kept. The
  // identifiers are written by the export of the visibility buffer, a compute pass
  // (`../../visibility/raster/export.ts`).
  vis.visTexture = target(
    'Trillion3D visibility',
    'r32uint',
    sampled | GPUTextureUsage.COPY_SRC | GPUTextureUsage.STORAGE_BINDING,
  )
  vis.visView = vis.visTexture.createView()
}
