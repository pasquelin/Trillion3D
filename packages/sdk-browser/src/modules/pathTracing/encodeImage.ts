import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { SkyLightReadSet } from '../sky/read/engine.ts'
import type { SceneRays } from '../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { PT_ACCUMULATE_BINDINGS } from './accumulateProgram.ts'
import {
  compactionDepthOf,
  writeBlock,
  type PathTracingBlockImage,
  type PathTracingBlocks,
  type PathTracingTile,
} from './blocks.ts'
import { isPayloadView, type PathTracingFrame, type PathTracingSettings } from './framePlan.ts'
import type { PathTracingGpu } from './gpuState.ts'
import type { PathTracingLights } from './lightRecords.ts'
import { encodeCloudMap, type PathTracingClouds } from './cloudFrame.ts'
import { PT_CAPTURED_VIEW, visualizeWords } from './visualizeWgsl.ts'
import { finishStageOf, type PathTracingPipelines } from './pipelines.ts'
import { encodeAir } from './airDepth.ts'
import { encodeSkyTable } from '../../lighting/skyTable/skyTableEncode.ts'
import { encodeLightGrid } from './tables.ts'
import type { PathTracingCounters } from './restart.ts'
import type {
  PathTracingGroupInputs,
  PathTracingGroups,
  createPathTracingGroups,
} from './encodeGroups.ts'
import type { hitShadePipelinesOf } from './shadeHitPipelines.ts'
import { queueListBase } from './queueWgsl.ts'
import {
  PT_CAPTURE,
  PT_CAPTURE_SHIFT,
  PT_STEPS,
  PT_VIEW,
  PT_VIEW_FLAG,
  PT_VIEW_STRIDE,
} from './viewWgsl.ts'
import { levelView } from '../../gpu/core/textureViews.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** Everything an image of the path tracer is encoded from. */
export interface PathTracingImageContext {
  readonly device: GPUDevice
  readonly encoder: GPUCommandEncoder
  readonly pipelines: PathTracingPipelines
  readonly gpu: PathTracingGpu
  readonly settings: PathTracingSettings
  readonly frame: PathTracingFrame
  readonly counters: PathTracingCounters
  readonly baseExposure: number
  readonly blocks: PathTracingBlocks
  readonly tiles: readonly PathTracingTile[]
  /** The last bounce (`pathTracingBounceLimit`): every bounce is traced, shaded and finished in dispatches of its own. */
  readonly depth: number
  /** The lights of a restart, none while the run goes on, and how many the run has. */
  readonly lights: PathTracingLights | undefined
  readonly lightCount: number
  /** The scene's atmosphere block as the light store packs it and its version: what the traced atmosphere reads. */
  readonly air: { readonly packed: Float32Array; readonly version: number }
  /** The clouds the paths trace in this image (`tracedCloudsOf`), none where they are not. */
  readonly clouds: PathTracingClouds | undefined
  /** The sky light's cube, none without a sky light; the table is made again at a restart, or at every image with the caching off. */
  readonly sky: SkyLightReadSet | undefined
  readonly rays: SceneRays
  /** The bind groups of the bounces, and what the hits' shade is made of: its pipelines, the entries of the resolve's group it keeps and the class keys the scene's hits are shaded as. */
  readonly groups: ReturnType<typeof createPathTracingGroups>
  readonly resolve: GPUBindGroupEntry[]
  readonly shade: ReturnType<typeof hitShadePipelinesOf>
  readonly classes: ReadonlySet<number>
  /** The rounds a bounce takes after its own (`HitPlacements.passRounds`). */
  readonly passRounds: number
  readonly viewInverse: Float64Array
  readonly viewProjection: Float64Array
  readonly eye: readonly [number, number, number]
  readonly size: readonly [number, number]
  /** The image of the ping-pong that holds the latest accumulation, none at a restart. */
  readonly latest: 0 | 1 | undefined
}

/** The blocks of an image's dispatches: round `r` of bounce `b` of tile `t` is block `(t * (depth + 2) + b) * PT_STEPS + r`. */
const blockOf = (tile: number, depth: number, bounce: number, round = 0) =>
  (tile * (depth + 2) + bounce) * PT_STEPS + round

/** @internal The bits of the first flags word the view asked for sets (`PT_VIEW_FLAG`, `PT_CAPTURE`): the meshes translucent whole left out where the views do not include them, and, for the views whose value only the trace knows, the field it keeps. */
export function viewFlagsOf(settings: PathTracingSettings) {
  const mode = settings.pathTracingDebugView
  if (mode === 'none') return 0
  const capture = PT_CAPTURED_VIEW[mode as keyof typeof PT_CAPTURED_VIEW] ?? PT_CAPTURE.none
  return (
    (settings.pathTracingDebugViewTranslucent ? 0 : PT_VIEW_FLAG.skipTranslucent) |
    (mode === 'HitKind' ? PT_VIEW_FLAG.keepBackFaces : 0) |
    (capture << PT_CAPTURE_SHIFT)
  )
}

/** The parameters every block of the image shares (`PathTracingBlockImage`): one record, written by each image before its blocks. */
const BLOCK_IMAGE = {} as { -readonly [K in keyof PathTracingBlockImage]: PathTracingBlockImage[K] }

function blockImage(context: PathTracingImageContext): PathTracingBlockImage {
  const { settings, counters, gpu } = context
  const image = BLOCK_IMAGE
  image.inverseViewProjection = context.viewInverse
  image.viewProjection = context.viewProjection
  image.eye = context.eye
  image.baseExposure = context.baseExposure
  image.size = context.size
  image.maxSamples = Math.max(settings.pathTracingPixelSamples, 1)
  image.iteration = counters.iteration
  image.temporalSeed = settings.pathTracingFixedSeed ? counters.frameIndex : counters.iteration
  image.maxBounces = settings.pathTracingBounceLimit
  image.misMode = settings.pathTracingSampleWeighting
  image.samplerType = settings.pathTracingSequenceKind
  image.maxPathIntensity = settings.pathTracingPathClamp
  image.approximateCaustics = settings.pathTracingSoftCaustics
  image.backgroundAlpha = settings.pathTracingBackdropOpacity
  image.emissive = settings.pathTracingEmissiveLight || isPayloadView(settings.pathTracingDebugView)
  image.viewFlags = viewFlagsOf(settings)
  image.visibleLights = settings.pathTracingShownLights
  image.adaptive = context.frame.adaptive
  image.lights = context.lightCount
  image.pathCapacity = gpu.tile * gpu.tile
  image.bounceLevels = gpu.bounceLevels
  image.compactionDepth = compactionDepthOf(
    settings.pathTracingPackDepth,
    settings.pathTracingBounceLimit,
  )
  image.errorThreshold = settings.pathTracingNoiseDrivenSamplingTolerance
  image.filterWidth = settings.pathTracingPixelFilterWidth
  image.passRounds = context.passRounds
  return image
}

/** The groups of the accumulation, by the image of the ping-pong read, and the layouts they were made for: made once each, the
 *  images of a tracer's resources standing for their life. */
interface AccumulateHeld {
  readonly layouts: PathTracingPipelines['accumulateLayouts']
  readonly groups: [AccumulateGroups | undefined, AccumulateGroups | undefined]
}
type AccumulateGroups = ReturnType<typeof makeAccumulateGroup>

const accumulateHeld = new WeakMap<PathTracingGpu, AccumulateHeld>()

/** The groups of the accumulation programs reading the image `read` and writing the other (`makeAccumulateGroup`), made at
 *  their first image and made again where the layouts moved. */
function accumulateGroup(context: PathTracingImageContext, read: 0 | 1) {
  const { gpu, pipelines } = context
  let held = accumulateHeld.get(gpu)
  if (held?.layouts !== pipelines.accumulateLayouts)
    accumulateHeld.set(
      gpu,
      (held = { layouts: pipelines.accumulateLayouts, groups: [undefined, undefined] }),
    )
  return (held.groups[read] ??= makeAccumulateGroup(context, read, read === 0 ? 1 : 0))
}

/** The group of the accumulation programs, one for each layout: the paths and the images before (read), with the images of this
 *  image the resolve writes (`resolve`) or the variance it writes (`variance`, which the start of adaptive sampling reads by too). */
function makeAccumulateGroup(context: PathTracingImageContext, read: number, write: number) {
  const { device, gpu, pipelines } = context
  const B = PT_ACCUMULATE_BINDINGS
  const before = gpu.images[read]!
  const after = gpu.images[write]!
  const shared: GPUBindGroupEntry[] = [
    { binding: B.view, resource: { buffer: gpu.blocks, size: PT_VIEW.words * 4 } },
    { binding: B.states, resource: { buffer: gpu.states } },
    { binding: B.queue, resource: { buffer: gpu.queue } },
    { binding: B.radianceIn, resource: before.radiance.createView() },
    { binding: B.albedoIn, resource: before.albedo.createView() },
    { binding: B.normalIn, resource: before.normal.createView() },
    { binding: B.varianceIn, resource: before.variance.createView() },
    { binding: B.varianceDims, resource: { buffer: gpu.varianceDims } },
    { binding: B.depthIn, resource: before.depth.createView() },
  ]
  return {
    resolve: device.createBindGroup({
      layout: pipelines.accumulateLayouts.resolve,
      entries: [
        ...shared,
        { binding: B.radianceOut, resource: after.radiance.createView() },
        { binding: B.albedoOut, resource: after.albedo.createView() },
        { binding: B.normalOut, resource: after.normal.createView() },
        { binding: B.depthOut, resource: after.depth.createView() },
      ],
    }),
    variance: device.createBindGroup({
      layout: pipelines.accumulateLayouts.variance,
      entries: [...shared, { binding: B.varianceOut, resource: levelView(after.variance, 0) }],
    }),
  }
}

/** What the steps of a tile encode with: the image, the tile, its groups and its pass. One record, filled anew for each tile of each
 *  image: the steps are called for every round of every bounce, and make nothing. */
interface TileSteps {
  context: PathTracingImageContext
  tile: number
  groups: PathTracingGroups
  pass: GPUComputePassEncoder
}

const steps = frameRecord({} as TileSteps)

/** The one dynamic offset of a step's group, written in place: the pass copies it as it is set. */
const offsets = [0]

/** The offset of the parameters of round `round` of bounce `bounce` of the steps' tile, as the dynamic offsets of a group. */
function offsetOf(s: TileSteps, bounce: number, round = 0) {
  offsets[0] = blockOf(s.tile, s.context.depth, bounce, round) * PT_VIEW_STRIDE
  return offsets
}

/** Sets the arguments of a round's dispatches and empties the list the round sends paths back to; it runs whether or not the dispatches are indirect. */
function setArguments(s: TileSteps, bounce: number, round = 0) {
  const { pass, groups } = s
  pass.setPipeline(s.context.pipelines.args.get()!)
  pass.setBindGroup(0, groups.argsView, offsetOf(s, bounce, round))
  pass.setBindGroup(1, groups.argsOut)
  pass.dispatchWorkgroups(1)
}

/** The paths of a bounce: over the count the bounce before wrote (indirect), or over every path of the tile, the threads past the count ending at once (`ptFlat` lays the groups the same way). */
function dispatchPaths(s: TileSteps, bounce: number, round = 0) {
  const { gpu, settings } = s.context
  if (settings.pathTracingGpuDrivenDispatch)
    s.pass.dispatchWorkgroupsIndirect(gpu.args, (bounce * PT_STEPS + round) * 12)
  else {
    const all = ceilDiv(gpu.tile * gpu.tile, 64)
    s.pass.dispatchWorkgroups(Math.min(all, 65535), Math.max(ceilDiv(all, 65535), 1))
  }
}

function setTrace(
  s: TileSteps,
  name: keyof PathTracingPipelines['trace'],
  bounce: number,
  round = 0,
) {
  const { pass, groups } = s
  pass.setPipeline(s.context.pipelines.trace[name].get()!)
  pass.setBindGroup(0, groups.trace0, offsetOf(s, bounce, round))
  pass.setBindGroup(1, groups.trace1)
}

/** The bounce and the round `shadeClass` shades, written before each walk of the classes. */
let shadeBounce = 0,
  shadeRound = 0

/** The hits of the class `key` of the steps' tile given their material, where its shade is compiled. */
function shadeClass(key: number) {
  const s = steps
  const shade = s.context.shade.of(key).get()
  if (!shade) return
  const { pass, groups } = s
  pass.setPipeline(shade)
  pass.setBindGroup(0, groups.shade0)
  pass.setBindGroup(1, groups.shade1, offsetOf(s, shadeBounce, shadeRound))
  dispatchPaths(s, shadeBounce, shadeRound)
}

/** The hits of each class of surfaces given their material, then the rest of the round. */
function shadeAndFinish(s: TileSteps, bounce: number, round: number) {
  const { pass, groups, context } = s
  shadeBounce = bounce
  shadeRound = round
  // Walked by a function made once: a loop over the set would make an iterator each round.
  context.classes.forEach(shadeClass)
  pass.setPipeline(finishStageOf(context.pipelines, context.settings.pathTracingDebugView).get()!)
  pass.setBindGroup(0, groups.finish0, offsetOf(s, bounce, round))
  pass.setBindGroup(1, groups.finish1)
  dispatchPaths(s, bounce, round)
}

const SAMPLE_PASS: GPUComputePassDescriptor = { label: 'Trillion3D path tracer sample' }

/** The paths of a tile traced, bounce by bounce: the trace of the bounce's rays, the shade of what they hit (a dispatch for each class of surfaces), and the rest of the bounce, each over the list of the paths the one
 *  before kept (`ptArgs` sets the arguments of its indirect dispatch); then the accumulation of the pixels the sample traced. */
function encodeTile(
  context: PathTracingImageContext,
  tile: number,
  groups: PathTracingGroups,
  accumulate: AccumulateGroups,
) {
  const { encoder, pipelines, gpu, settings, frame, counters, depth } = context
  const rect = context.tiles[tile]!
  encoder.clearBuffer(gpu.queue, 0, queueListBase(gpu.bounceLevels) * 4)
  const pass = encoder.beginComputePass(SAMPLE_PASS)
  const s = steps
  s.context = context
  s.tile = tile
  s.groups = groups
  s.pass = pass
  const adaptive = frame.adaptive && counters.iteration > 0
  // A view of the payload is the first bounce alone (every other view, and the lit image, takes them all).
  const last = isPayloadView(settings.pathTracingDebugView) ? 0 : depth
  for (let bounce = 0; bounce <= last; bounce++) {
    if (bounce === 0 && !adaptive) {
      // The camera's bounce over the tile puts every path in the list the rest of the bounce reads.
      setTrace(s, 'cameraGrid', 0)
      pass.dispatchWorkgroups(ceilDiv(rect[2], 8), ceilDiv(rect[3], 8))
      setArguments(s, 0)
    } else {
      if (bounce === 0) {
        pass.setPipeline(pipelines.accumulate.adaptiveStart.get()!)
        pass.setBindGroup(0, accumulate.variance, offsetOf(s, 0))
        pass.dispatchWorkgroups(ceilDiv(rect[2], 8), ceilDiv(rect[3], 8))
      }
      setArguments(s, bounce)
      setTrace(s, bounce === 0 ? 'cameraList' : 'inner', bounce)
      dispatchPaths(s, bounce)
    }
    shadeAndFinish(s, bounce, 0)
    // The rays that went through a surface that did not cover them are traced again in the same bounce, each round over the paths the round before sent back.
    for (let round = 1; round <= context.passRounds; round++) {
      setArguments(s, bounce, round)
      setTrace(s, 'inner', bounce, round)
      dispatchPaths(s, bounce, round)
      shadeAndFinish(s, bounce, round)
    }
  }
  if (frame.adaptive) {
    pass.setPipeline(pipelines.accumulate.variance.get()!)
    pass.setBindGroup(0, accumulate.variance, offsetOf(s, 0))
    pass.dispatchWorkgroups(ceilDiv(rect[2], 8), ceilDiv(rect[3], 8))
  }
  pass.setPipeline(pipelines.accumulate.resolve.get()!)
  pass.setBindGroup(0, accumulate.resolve, offsetOf(s, 0))
  pass.dispatchWorkgroups(ceilDiv(rect[2], 8), ceilDiv(rect[3], 8))
  pass.end()
  // No image is held past its encode.
  s.context = s.groups = s.pass = undefined as never
}

/** The images of the sample before copied into this sample's, so that the pixels adaptive sampling did not trace keep what they had:
 *  each as a copy names it, made with the images (`PathTracingImages.copies`). */
function copyUntraced(context: PathTracingImageContext, read: number, write: number) {
  const { encoder, gpu, size } = context
  const before = gpu.images[read]!.copies
  const after = gpu.images[write]!.copies
  for (let at = 0; at < before.length; at++)
    encoder.copyTextureToTexture(before[at]!, after[at]!, size)
}

/** What the groups of an image are made of (`PathTracingGroupInputs`): one record, written by each image before its groups are asked,
 *  let go at a session's close. */
const GROUP_INPUT = frameRecord(
  {} as { -readonly [K in keyof PathTracingGroupInputs]: PathTracingGroupInputs[K] },
)

/**
 * The compute work of an image of the path tracer, in the order the plan gives (`planPathTracingFrame`): at a restart the lights' buffer, the light grid and the sky's table; the
 * parameters of every dispatch written at once; then for each tile of the view the queue cleared, the sample traced bounce by bounce and accumulated; the error chain's mips when
 * adaptive sampling is on. Returns the image of the ping-pong this sample wrote, none when no sample was traced (the accumulation has stopped).
 */
export function encodePathTracingImage(context: PathTracingImageContext): 0 | 1 | undefined {
  const { device, encoder, pipelines, gpu, frame, settings, counters, tiles, depth, latest } =
    context
  // The optical depth table is built over several images; the grid and the tables of a restart do not wait for it, or the later images (which carry no restart) would find them never built.
  const airReady = encodeAir(
    device,
    encoder,
    pipelines,
    gpu,
    settings,
    context.air.packed,
    context.air.version,
  )
  if (context.lights) {
    encodeLightGrid(
      device,
      encoder,
      pipelines,
      gpu,
      context.lights,
      Math.min(settings.pathTracingLightCellMaxLights, gpu.gridCapacity),
      settings.pathTracingLightCellAxis,
    )
    // The view of the payload, with the count and the length its views take, rides in the grid's parameters (past the box and the counts); the options restart the run, so it is written with them.
    device.queue.writeBuffer(
      gpu.gridParams,
      52,
      visualizeWords(
        settings.pathTracingDebugView,
        settings.pathTracingDebugViewCap,
        settings.pathTracingDebugViewOcclusionRange,
      ),
    )
  }
  if (context.sky && (context.lights || !settings.pathTracingSkyLightReuse))
    encodeSkyTable(
      device,
      encoder,
      gpu.sky,
      context.sky,
      settings.pathTracingWeightingCorrection && settings.pathTracingSampleWeighting === 2,
      'Trillion3D path tracer sky table',
    )
  if (!airReady || !frame.needsMoreRays) return undefined
  if (context.clouds)
    encodeCloudMap(
      device,
      encoder,
      pipelines,
      gpu,
      context.clouds,
      settings,
      context.air.packed,
      context.eye,
      counters.iteration,
    )
  // At a restart nothing is read (the first sample blends with nothing), but the image read must not be the one written: a texture is not sampled and stored to in one dispatch.
  const read = latest ?? 1
  const write: 0 | 1 = latest === undefined ? 0 : latest === 0 ? 1 : 0
  const image = blockImage(context)
  const blocks: PathTracingBlocks = context.blocks
  for (let at = 0; at < tiles.length; at++)
    for (let bounce = 0; bounce < depth + 2; bounce++)
      for (let round = 0; round <= context.passRounds; round++)
        writeBlock(blocks, blockOf(at, depth, bounce, round), image, tiles[at]!, bounce, round)
  device.queue.writeBuffer(
    gpu.blocks,
    0,
    blocks.floats,
    0,
    (tiles.length * (depth + 2) * PT_STEPS * PT_VIEW_STRIDE) / 4,
  )
  if (frame.adaptive && counters.iteration > 0) copyUntraced(context, read, write)
  const input = GROUP_INPUT
  input.device = device
  input.gpu = gpu
  input.pipelines = pipelines
  input.rays = context.rays
  input.variance = gpu.images[read]!.varianceTop
  input.resolve = context.resolve
  input.shade = context.shade
  input.clouds = context.clouds
  const groups = context.groups(input)
  const accumulate = accumulateGroup(context, read)
  for (let at = 0; at < tiles.length; at++) encodeTile(context, at, groups, accumulate)
  return write
}
