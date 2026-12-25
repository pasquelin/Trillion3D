import { storageBufferCap } from '../../session/memory/pools.ts'
import { readHairStrandsSetting } from '../../../../sdk-core/src/contracts/hairStrandsOptions.ts'
import { alignUp, ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { ensureSet, type HeldSet } from '../../gpu/core/heldTextures.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import type { HairVelocityInputs } from '../../post/taa/velocity.ts'
import { laidOverWater } from '../../post/taa/frameState.ts'
import type { ResourceAllocator } from '../../gpu/core/resourceAllocator.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import { writeChanged } from '../../gpu/core/writeChanged.ts'
import { noiseViewOn } from '../../gpu/noise/blueNoiseTextures.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { stageSwapped } from '../../lighting/deferred/fullscreen.ts'
import { frameLights } from '../../lighting/shadows/pagedShadow/frame/pagedShadowCastingLights.ts'
import { shadowsCode } from '../shadows/engine.ts'
import { lightingPhase } from '../../lighting/surfaceAtlas/lighting/phase.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import { HAIR_NODE_GROUP_SIZE } from './visibilityMath.ts'
import {
  blankStrandLight,
  drawsDeepShadow,
  strandLightOf,
  type HairDeepShadowLight,
  type StrandLight,
} from './deepShadowMath.ts'
import {
  deepShadowMaskBinds,
  deepShadowMaskPipeline,
  deepShadowOffset,
  encodeDeepShadowMask,
  type DeepShadowMaskTarget,
  type HairDeepShadows,
} from './deepShadowPass.ts'
import {
  HAIR_LIGHT_FORMAT,
  encodeHairLight,
  hairLightGroup,
  hairLightLayout,
  hairTableSampler,
  hairLightPipeline,
  hairLightSide,
  hairSkyPipeline,
} from './hairLightPass.ts'
import { HAIR_LIGHT_NO_SLOT, HAIR_LIGHT_PARAM_WORDS } from './hairLightWgsl.ts'
import { encodeHairSamples, sampledHairLit, type SampledHair } from '../sampledLights/engine.ts'
import {
  encodeHairEnvironment,
  encodeHairStaticLight,
  type HairEnvironment,
} from './environment.ts'
import type { HairNodes } from './compactionPass.ts'
import type { HairFrameInputs } from './inputs.ts'
import type { HairViewGpu } from './viewGpu.ts'
import { HAIR_COMPOSE_IMAGE_WORDS } from './compositionWgsl.ts'
import { encodeHairForwardColor } from './forward/forwardVisibility.ts'
import { encodeHairGbufferOverride } from './gbufferOverridePass.ts'
import { hairGbufferWriteMode } from './gbufferOverrideWgsl.ts'
import {
  encodeHairComposition,
  hairComposeBinds,
  hairComposePipeline,
  type HairComposeSources,
} from './compositionPass.ts'
import {
  encodeVoxelTransmittance,
  voxelTransmittanceBinds,
  voxelTransmittancePipeline,
  writeTransmittanceLight,
  type VoxelTransmittanceTarget,
} from './voxelTransmittancePass.ts'
import { attachmentUsage } from '../../gpu/core/attachmentTexture.ts'

/** The words of a voxel transmittance's light block (`TransmittanceLight`). */
const LIGHT_BLOCK_WORDS = 12
/** The ranks of lights the table of slots has room for, a multiple of this: the masks bound after it start where a storage
 *  binding may (256 bytes). */
const RANK_STEP = 64
/** The slots a batch of lights is made with, a multiple of this. */
const SLOT_STEP = 4

/** The shadow masks of a frame whose strands have none. */
const NO_MASKS = { suns: undefined, locals: undefined }
const velocityRun = new ComputeRun()
/** What the temporal pass's velocity reads of the strands, written in place by each image that composes them. */
const velocityInputs = frameRecord({ type: 'closest', coverageThreshold: 0, threshold: 0 } as {
  -readonly [K in keyof HairVelocityInputs]: HairVelocityInputs[K]
})
const PASS = `${HAIR_STRANDS_PASS_PREFIX}light transmittance`
const PASS_DESCRIPTOR: GPUComputePassDescriptor = { label: PASS }

/** The slot of each light by its rank (`ranks` words) and, after them, the masks of one batch of lights, one after the other
 *  (`stride` words a light) — one buffer, the light's pass having none to spare (`HAIR_LIGHT_GROUP`) —, the
 *  parameters of each batch's pass, a block of each traced light, the image block of the composition and the grid the samples
 *  are lit on. */
function allocateLighting(
  allocator: ResourceAllocator,
  stride: number,
  perBatch: number,
  lights: number,
  batches: number,
  ranks: number,
  side: number,
) {
  const attached = attachmentUsage()
  return {
    masks: allocator.buffer('masks', ranks + stride * perBatch, 'storage'),
    params: Array.from({ length: batches }, (_, k) =>
      allocator.buffer(`parameters ${k}`, HAIR_LIGHT_PARAM_WORDS, 'uniform'),
    ),
    blocks: Array.from({ length: lights }, (_, k) =>
      allocator.buffer(`light block ${k}`, LIGHT_BLOCK_WORDS, 'uniform'),
    ),
    image: allocator.buffer('image', HAIR_COMPOSE_IMAGE_WORDS, 'uniform'),
    grid: allocator.texture('light', [side, side], HAIR_LIGHT_FORMAT, { usage: attached }),
  }
}

/** What a set adds to its buffers, made with it. */
interface LightingExtra {
  readonly stride: number
  /** The lights whose masks one batch holds; a batch is lit by a pass of its own. */
  readonly perBatch: number
  readonly lights: number
  readonly batches: number
  readonly ranks: number
  readonly side: number
  /** The targets and the bind groups of each light's tracing (by its place in the traced lights), made as the passes first need them. */
  readonly voxelTargets: (VoxelTransmittanceTarget | undefined)[]
  readonly voxelBinds: ReturnType<typeof voxelTransmittanceBinds>[]
  readonly deepTargets: (DeepShadowMaskTarget | undefined)[]
  readonly deepBinds: ReturnType<typeof deepShadowMaskBinds>[]
  readonly table: Uint32Array<ArrayBuffer>
  readonly paramWords: ReturnType<typeof wordViews>
  readonly blockWords: ReturnType<typeof wordViews>
  readonly imageWords: ReturnType<typeof wordViews>
  readonly composeBinds: ReturnType<typeof hairComposeBinds>
  /** The group 1 of each batch's light pass, kept while the samples and the table it names stay. */
  groups: (
    | {
        nodes: object
        lut: GPUTextureView
        scene: GPUTextureView
        env: GPUTextureView
        draws: GPUBuffer | undefined
        made: GPUBindGroup
      }
    | undefined
  )[]
  /** What the composition reads, kept while the views it names stay. */
  sources?: HairComposeSources
  /** Whether the image's strands are lit and wait to be laid on the image (`composeHairStrands`). */
  lit: boolean
}

/** The lighting of the strands of a view, kept with it (`HairViewGpu.lighting`) and grown only. */
export type HairLighting = ReturnType<typeof allocateLighting> & LightingExtra & HeldSet

/** A light whose transmittance is traced through the strands, and the deep shadow that gives it, where it draws one. */
interface Tracing {
  readonly rank: number
  readonly light: HairDeepShadowLight
  readonly deepOffset: number | undefined
}

/** The sizes of the light of the strands: what a set is made for (`ensureHairLightingSet`). */
interface LightingSizes {
  readonly stride: number
  readonly perBatch: number
  readonly lights: number
  readonly batches: number
  readonly ranks: number
  readonly side: number
  /** The batch size the device's binding limit allows. */
  readonly room: number
  /** The lights traced. */
  readonly count: number
}

/** Sizes of nothing yet, every field of its kind from its making: what `lightingSizesOf` writes into. */
const blankLightingSizes = (): { -readonly [K in keyof LightingSizes]: number } => ({
  stride: 0,
  perBatch: 0,
  lights: 0,
  batches: 0,
  ranks: 0,
  side: 0,
  room: 0,
  count: 0,
})

/** The sizes an image writes in place (`lightingSizesOf`), read while it is lit: numbers alone. */
const imageSizes = frameRecord(blankLightingSizes())

/** Whether `held` holds the light of `sizes`, compared in place: what a set made for those sizes holds too. */
const lightingFits = (held: HairLighting, sizes: LightingSizes) =>
  held.stride === sizes.stride &&
  held.side === sizes.side &&
  held.ranks >= sizes.ranks &&
  held.lights >= sizes.lights &&
  held.perBatch <= sizes.room &&
  held.batches >= ceilDiv(Math.max(sizes.count, 1), held.perBatch)

/** @internal The view's lighting set for `sizes`: the one it holds where it fits — compared in place, its making not asked
 *  (`makeHairLightingSet`) —, else made; none, said, where the device has no room, the view then holding none: the set it held was
 *  given back. */
export function ensureHairLightingSet(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  view: HairViewGpu,
  sizes: LightingSizes,
) {
  const held = view.lighting
  return held && lightingFits(held, sizes) ? held : makeHairLightingSet(rt, device, view, sizes)
}

/** The set `ensureHairLightingSet` makes. A function of its own: the closures that make it read the arguments, which would put
 *  them in a context every call made, the call that finds its set held too. Its key is the sizes it is made for: a held set of the
 *  same key fits the sizes (`lightingFits`, its batches counted from them), so one the fit refused has another key, and the
 *  making asks no fit again. */
function makeHairLightingSet(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  view: HairViewGpu,
  sizes: LightingSizes,
) {
  const { stride, perBatch, lights, batches, ranks, side } = sizes
  const made = ensureSet<ReturnType<typeof allocateLighting>, LightingExtra>(
    view.lighting,
    device,
    {
      key: [stride, perBatch, lights, batches, ranks, side],
      what: 'the light of the hair strands',
      label: `${HAIR_STRANDS_PASS_PREFIX}light`,
    },
    (allocator) => allocateLighting(allocator, stride, perBatch, lights, batches, ranks, side),
    () => ({
      stride,
      perBatch,
      lights,
      batches,
      ranks,
      side,
      voxelTargets: [],
      voxelBinds: [],
      deepTargets: [],
      deepBinds: [],
      table: new Uint32Array(ranks),
      paramWords: wordViews(new ArrayBuffer(HAIR_LIGHT_PARAM_WORDS * 4)),
      blockWords: wordViews(new ArrayBuffer(LIGHT_BLOCK_WORDS * 4)),
      imageWords: wordViews(new ArrayBuffer(HAIR_COMPOSE_IMAGE_WORDS * 4)),
      composeBinds: hairComposeBinds(),
      groups: [],
      lit: false,
    }),
  )
  view.lighting = made.resources
  if (!view.lighting)
    rt.diag.diagnosticFailure(
      'hair-strands-light-failed',
      new Error(`the light of the hair strands cannot be made: ${made.why ?? 'no room'}`),
    )
  return view.lighting
}

/** What a batch of the strands' light reads: the image's, the traced lights and the pipelines (`encodeHairLighting`). */
interface BatchFrame {
  readonly rt: WebgpuPagesRuntime
  readonly device: GPUDevice
  readonly encoder: GPUCommandEncoder
  readonly view: HairViewGpu
  readonly set: HairLighting
  readonly traced: readonly Tracing[]
  readonly nodes: HairNodes
  readonly stride: number
  readonly side: number
  readonly inputs: HairFrameInputs
  draws: SampledHair | undefined
  readonly environment: HairEnvironment
  readonly scene: GPUTextureView
  readonly lutView: GPUTextureView
  readonly noise: GPUTextureView
  readonly phase: number
  readonly voxelPipeline: ReturnType<typeof voxelTransmittancePipeline>
  readonly deepPipeline: GPUComputePipeline | undefined
  readonly lightGroup: GPUBindGroup
  readonly light: ReturnType<typeof hairLightPipeline>
}

/** The deep shadow's mask of the traced light `at`, into the batch's pass. */
function encodeDeepMask(
  { device, view, set, nodes, stride, deepPipeline }: BatchFrame,
  pass: GPUComputePassEncoder,
  at: number,
  deepOffset: number,
  maskOffset: number,
) {
  if (!deepPipeline) return
  let target = set.deepTargets[at]
  if (
    target?.offset !== deepOffset ||
    target.maskOffset !== maskOffset ||
    target.viewBuffer !== view.viewBlock.buffer
  )
    target = set.deepTargets[at] = {
      mask: set.masks,
      maskOffset,
      maskSize: stride * 4,
      viewBuffer: view.viewBlock.buffer,
      offset: deepOffset,
    }
  encodeDeepShadowMask(
    device,
    pass,
    deepPipeline,
    (set.deepBinds[at] ??= deepShadowMaskBinds()),
    view.deepShadows!,
    nodes,
    target,
  )
}

/** The voxels' mask of the traced light `at`, into the batch's pass. */
function encodeVoxelMask(
  { device, view, set, nodes, stride, inputs, noise, phase, voxelPipeline }: BatchFrame,
  pass: GPUComputePassEncoder,
  at: number,
  source: HairDeepShadowLight,
  maskOffset: number,
) {
  if (!voxelPipeline) return
  let target = set.voxelTargets[at]
  if (
    target?.noise !== noise ||
    target.maskOffset !== maskOffset ||
    target.viewBuffer !== view.viewBlock.buffer
  )
    target = set.voxelTargets[at] = {
      mask: set.masks,
      maskOffset,
      maskSize: stride * 4,
      light: set.blocks[at]!,
      viewBuffer: view.viewBlock.buffer,
      noise,
    }
  writeTransmittanceLight(set.blockWords, inputs.voxel!, source, phase)
  device.queue.writeBuffer(set.blocks[at]!, 0, set.blockWords.u)
  encodeVoxelTransmittance(
    device,
    pass,
    voxelPipeline,
    (set.voxelBinds[at] ??= voxelTransmittanceBinds()),
    view.voxel.encoded!,
    nodes,
    target,
  )
}

/** The transmittance toward the lights of `batch`, a mask a sample: the masks of one batch after the other. */
function encodeBatchMasks(frame: BatchFrame, batch: number) {
  const { encoder, set, traced, stride } = frame
  const first = batch * set.perBatch
  const end = Math.min(traced.length, first + set.perBatch)
  if (end <= first) return
  const pass = encoder.beginComputePass(PASS_DESCRIPTOR)
  for (let at = first; at < end; at++) {
    const { light, deepOffset } = traced[at]!
    const maskOffset = (set.ranks + (at - first) * stride) * 4
    if (deepOffset !== undefined) encodeDeepMask(frame, pass, at, deepOffset, maskOffset)
    else encodeVoxelMask(frame, pass, at, light, maskOffset)
  }
  pass.end()
}

/** The parameters of the light pass of `batch`. */
function writeLightParams(
  { device, set, stride, side, inputs, draws, environment }: BatchFrame,
  batch: number,
) {
  set.paramWords.u[0] = stride
  set.paramWords.u[1] = inputs.components ?? 0
  set.paramWords.u[2] = side
  set.paramWords.u[3] = inputs.scatterSceneLighting ? 1 : 0
  set.paramWords.u[4] = batch
  set.paramWords.u[5] = set.perBatch
  set.paramWords.u[6] = environment.ran ? 1 : environment.staticLit ? 2 : 0
  set.paramWords.u[7] = draws?.word ?? 0
  set.paramWords.u[8] = set.ranks
  writeChanged(device, set.params[batch]!, set.paramWords.u, 0, HAIR_LIGHT_PARAM_WORDS)
}

/** The light of every sample for the lights of `batch`; the lights that have no mask are lit by the first. */
function encodeBatchLight(frame: BatchFrame, batch: number) {
  const { device, encoder, set, nodes, lutView, lightGroup, light, environment, scene, draws } =
    frame
  writeLightParams(frame, batch)
  let held = set.groups[batch]
  if (
    held?.nodes !== nodes ||
    held.lut !== lutView ||
    held.scene !== scene ||
    held.env !== environment.grid ||
    held.draws !== draws?.draws
  )
    held = set.groups[batch] = {
      nodes,
      lut: lutView,
      scene: scene,
      env: environment.grid,
      draws: draws?.draws,
      made: hairLightGroup(device, hairLightLayout(device), {
        nodes,
        masks: set.masks,
        params: set.params[batch]!,
        lut: lutView,
        scene: scene,
        env: environment.grid,
        draws: draws?.draws,
      }),
    }
  encodeHairLight(
    encoder,
    (batch ? light.next : light.first).get()!,
    lightGroup,
    held.made,
    set.grid,
    batch > 0,
  )
}

/** The slot of each traced light by its rank, ahead of the masks: its place in the traced lights, the batch it is lit in and its place in the batch from it. */
function writeSlotTable(device: GPUDevice, set: HairLighting, traced: readonly Tracing[]) {
  set.table.fill(HAIR_LIGHT_NO_SLOT)
  for (let at = 0; at < traced.length; at++) set.table[traced[at]!.rank] = at
  writeChanged(device, set.masks, set.table, 0, set.ranks)
}

/** @internal The sizes of the light of `count` traced lights over `nodes`, written into `into` (the image's record by default) and
 *  handed back: an image makes nothing. None where the device's binding cannot hold one mask, `into` then left as it stood. */
export function lightingSizesOf(
  rt: Pick<WebgpuPagesRuntime, 'lights'>,
  device: Pick<GPUDevice, 'limits'>,
  nodes: Pick<HairNodes, 'capacity'>,
  count: number,
  into = imageSizes,
): LightingSizes | undefined {
  const stride = alignUp(nodes.capacity, HAIR_NODE_GROUP_SIZE)
  const ranks = alignUp(Math.max(rt.lights.store.count, 1), RANK_STEP)
  const room = Math.floor((storageBufferCap(device.limits) / 4 - ranks) / stride)
  if (room < 1) return undefined
  const lights = alignUp(Math.max(count, 1), SLOT_STEP)
  const perBatch = Math.min(lights, room)
  into.stride = stride
  into.perBatch = perBatch
  into.lights = lights
  into.batches = ceilDiv(Math.max(count, 1), perBatch)
  into.ranks = ranks
  into.side = hairLightSide(nodes.capacity)
  into.room = room
  into.count = count
  return into
}

/** What the light of the strands needs this image: its view and the resources and pipelines of the lighting; none (the light of the image marked not lit) while one is missing or a pipeline compiles. */
function hairLightingReady(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { gpu } = rt
  const view = gpu.hair
  const record = view?.record
  const program = gpu.deferred?.litProgram
  const fog = gpu.deferred?.fogBinding()
  if (view?.lighting) view.lighting.lit = false
  if (
    !view?.visible ||
    !view.lut ||
    !view.environment ||
    !record ||
    !program ||
    !fog ||
    !gpu.hdrView
  )
    return undefined
  const lit = program.hair
  // The lights of the strands' samples drawn by the sampled lighting (`sampledLightsHairStrands`), where its passes are compiled.
  const sampled = sampledHairLit(
    rt,
    device,
    view.voxel.encoded && view.inputs.voxel ? view.inputs.voxel : undefined,
  )
  const light = hairLightPipeline(device, lit.layout, lit.key, lit.label, sampled)
  const sky = hairSkyPipeline(device, lit.skyLayout, lit.cubed, lit.label)
  const compose = hairComposePipeline(device, fog.layout, fog.fogSphere)
  // Every program asked, whatever the others answer (`stageSwapped`).
  const { gate } = rt.run
  let swapped = stageSwapped(device, light.first, gate)
  swapped = stageSwapped(device, light.next, gate) && swapped
  swapped = stageSwapped(device, sky, gate) && swapped
  if (!(stageSwapped(device, compose, gate) && swapped)) return undefined
  const ready = readyRecord
  ready.view = view
  ready.program = program
  ready.light = light
  ready.sky = sky
  ready.nodes = record.nodes
  ready.sampled = sampled
  ready.scene = gpu.hdrView
  ready.environment = view.environment
  ready.lut = view.lut
  return ready
}

/** What the light of the strands needs, written in place by each image that lights them (`hairLightingReady`). */
interface LightingReady {
  view: HairViewGpu
  program: NonNullable<NonNullable<WebgpuPagesRuntime['gpu']['deferred']>['litProgram']>
  light: ReturnType<typeof hairLightPipeline>
  sky: ReturnType<typeof hairSkyPipeline>
  nodes: HairNodes
  sampled: boolean
  scene: GPUTextureView
  environment: HairEnvironment
  lut: NonNullable<HairViewGpu['lut']>
}
const readyRecord = frameRecord({ sampled: false } as LightingReady)

/** The batches' record, written in place by each image that lights the strands (`batchFrameOf`). */
const batchRecord = frameRecord({ draws: undefined } as {
  -readonly [K in keyof BatchFrame]: BatchFrame[K]
})

/** What the batches of the strands' light share: the pipelines of the masks, the light's group and the image's resources; none while the light's group is not made. The sampled lights' draws are set after the environment is encoded. */
function batchFrameOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  ready: LightingReady,
  set: HairLighting,
  traced: readonly Tracing[],
  { stride, side }: LightingSizes,
  voxelized: boolean,
): BatchFrame | undefined {
  const { view, program } = ready
  const { inputs } = view
  const pagedShadowMasks =
    rt.lights.pagedShadow && shadowsCode()?.pagedShadowHairMasks(rt.lights.pagedShadow.res)
  const lightGroup = program.hairGroup(pagedShadowMasks ?? NO_MASKS)
  if (!lightGroup) return undefined
  const frame = batchRecord
  frame.rt = rt
  frame.device = device
  frame.encoder = encoder
  frame.view = view
  frame.set = set
  frame.traced = traced
  frame.nodes = ready.nodes
  frame.stride = stride
  frame.side = side
  frame.inputs = inputs
  frame.draws = undefined
  frame.lutView = ready.lut.view
  frame.noise = noiseViewOn(device)
  frame.phase = lightingPhase(rt)
  frame.voxelPipeline = voxelized ? voxelTransmittancePipeline(device, inputs.voxel!) : undefined
  frame.deepPipeline = view.deepShadows ? deepShadowMaskPipeline(device) : undefined
  frame.lightGroup = lightGroup
  frame.light = ready.light
  frame.environment = ready.environment
  frame.scene = ready.scene
  return frame
}

/** The volume and the table the sampled lighting reads the strands' samples by, written in place by each image
 *  (`encodeSampledDraws`). */
type SampledHairArgs = Parameters<typeof encodeHairSamples>
const sampledVolume = frameRecord({} as NonNullable<SampledHairArgs[5]>)
const sampledTable = frameRecord({ components: 0 } as SampledHairArgs[6])

/** The lights of the strands' samples drawn by the sampled lighting, where its passes are compiled. */
function encodeSampledDraws(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  { view, inputs, lutView }: BatchFrame,
  sampled: boolean,
  voxelized: boolean,
) {
  if (!sampled) return undefined
  if (voxelized) {
    sampledVolume.set = view.voxel.encoded!
    sampledVolume.settings = inputs.voxel!
  }
  sampledTable.lut = lutView
  sampledTable.sampler = hairTableSampler(device)
  sampledTable.components = inputs.components ?? 0
  return encodeHairSamples(
    rt,
    device,
    encoder,
    view,
    cam.eye,
    voxelized ? sampledVolume : undefined,
    sampledTable,
  )
}

/**
 * THE STRANDS LIT, once the surfaces are: the transmittance toward each light that casts a shadow through the strands (the deep
 * shadow of a light that draws one, else the voxels), a mask a sample; then the light of every compacted sample on a square grid,
 * the lights of its cell and then the sky's. The masks of a batch of lights, as many as one buffer binding holds, are lit by a
 * pass, the next batch by the next, added to it. The strands are laid on the image later (`composeHairStrands`). Nothing is drawn
 * while the image holds no strands, the table of the fibre is not made or a pipeline compiles (the frames wait for it).
 */
export function encodeHairLighting(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  // The curve raster's image goes on the lit surfaces whatever the strands do.
  if (rt.gpu.hdrView) rt.gpu.hair?.curveDrawing.compose(encoder, rt.gpu.hdrView)
  const ready = hairLightingReady(rt, device)
  if (!ready) return
  const { view, program, sky, nodes, sampled } = ready
  const skyGroup = program.hairSkyGroup()
  const { inputs } = view

  const voxelized = !!(view.voxel.encoded && inputs.voxel)
  const traced = tracedLights(rt, cam, view.deepShadows, voxelized, sampled)
  const sizes = lightingSizesOf(rt, device, nodes, traced.length)
  if (!sizes) return
  const set = ensureHairLightingSet(rt, device, view, sizes)
  if (!set) return

  writeSlotTable(device, set, traced)

  const frame = batchFrameOf(rt, device, encoder, ready, set, traced, sizes, voxelized)
  if (!frame || !skyGroup) return
  // Where no probe lit the strands from the cache, the integrations that trace the voxels gather the sky light.
  encodeHairEnvironment(rt, device, encoder, view)
  encodeHairStaticLight(rt, device, encoder, view)
  frame.draws = encodeSampledDraws(rt, device, encoder, cam, frame, sampled, voxelized)
  const batchCount = ceilDiv(Math.max(traced.length, 1), set.perBatch)
  for (let batch = 0; batch < batchCount; batch++) {
    encodeBatchMasks(frame, batch)
    encodeBatchLight(frame, batch)
  }
  // The sky's light, added to the lights': it reads the parameters of the first batch alone.
  encodeHairLight(encoder, sky.get()!, skyGroup, set.groups[0]!.made, set.grid, true)
  set.lit = true
}

/** Where the strands are laid on the image (`hairStrandsComposition`): before the transparents are drawn, or — the default
 *  and the other two of its choices, which our separate translucency, composed after the depth of field, makes one —
 *  after the standard ones. */
type HairCompositionPlace = 'beforeTranslucent' | 'afterTranslucent'

const PLACES: Record<string, HairCompositionPlace> = {
  beforeTranslucent: 'beforeTranslucent',
  afterTranslucent: 'afterTranslucent',
  afterSeparateTranslucent: 'afterTranslucent',
  afterTranslucentBeforeDepthOfField: 'afterTranslucent',
}

/** The strands' velocity, where the image measures one: the camera's alone at the depth of the samples the setting takes it from. The forward
 *  raster keeps no list of samples a pixel for it to take its pick from: the strands keep the surfaces' velocity there. */
function writeStrandsVelocity(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  { nodes, targets }: NonNullable<NonNullable<WebgpuPagesRuntime['gpu']['hair']>['record']>,
) {
  const { velocity } = rt.gpu
  if (!velocity?.measured) return
  const steps = velocityRun.begin(encoder)
  const strands = velocityInputs
  strands.type = readHairStrandsSetting(rt, 'hairVelocityType')
  strands.coverageThreshold = readHairStrandsSetting(
    rt,
    'hairVisibilityWriteVelocityCoverageThreshold',
  )
  strands.threshold = readHairStrandsSetting(rt, 'hairVelocityThreshold')
  strands.depth = targets.hairOnlyDepthView
  strands.coverageMap = targets.coverageView
  strands.nodeIndex = targets.nodeIndexView
  strands.nodes = nodes.nodeData
  velocity.encodeHair(steps, strands)
  steps.end()
}

/** What the composition reads of the strands (`LightingExtra.sources`), made again where a view it names moved. */
function followSources(
  set: Pick<LightingExtra, 'sources'> & { readonly image: GPUBuffer },
  targets: {
    readonly nodeIndexView: GPUTextureView
    readonly coverageView: GPUTextureView
    readonly hairOnlyDepthView: GPUTextureView
  },
  light: GPUTextureView,
) {
  const { sources } = set
  if (
    sources?.nodeIndexView === targets.nodeIndexView &&
    sources.coverageView === targets.coverageView &&
    sources.nearestDepth === targets.hairOnlyDepthView &&
    sources.light === light
  )
    return sources
  return (set.sources = {
    image: set.image,
    nodeIndexView: targets.nodeIndexView,
    coverageView: targets.coverageView,
    nearestDepth: targets.hairOnlyDepthView,
    light,
  })
}

/**
 * Lays the lit strands on `gpu.hdrView` where the setting `hairStrandsComposition` puts them, when `at` is that place, the fog
 * along the way to the strands taken in (the fog pass's own code) and the strands' velocity written where the temporal
 * pass will read it, and the strands written into the surfaces (`hairWriteGBufferData`). Nothing where the image's strands were not lit (`encodeHairLighting`) or the place is another.
 */
export function composeHairStrands(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  at: HairCompositionPlace,
) {
  const { gpu } = rt
  const view = gpu.hair
  const set = view?.lighting
  const record = view?.record
  if (!set?.lit || !record || !gpu.hdrView) return
  const forward = !!view.inputs.forwardRaster
  if (PLACES[readHairStrandsSetting(rt, 'hairStrandsComposition')] !== at) return
  const fog = gpu.deferred?.fogBinding()
  const pipeline = fog && hairComposePipeline(device, fog.layout, fog.fogSphere, forward).get()
  if (!fog || !pipeline) return
  const { nodes, targets } = record
  if (!forward) writeStrandsVelocity(rt, encoder, record)
  const size = view.inputs.size
  set.imageWords.u[0] = size[0]
  set.imageWords.u[1] = size[1]
  set.imageWords.u[2] = record.buffers.tiles.capacity
  writeChanged(device, set.image, set.imageWords.u, 0, HAIR_COMPOSE_IMAGE_WORDS)
  // The light the composition reads: the grid of the points' light, or the colour the forward raster shaded from it.
  const light = forward ? encodeHairForwardColor(device, encoder, view, set.grid) : set.grid
  // Lit only once the light is there: a forward raster still compiling leaves the strands to the next call.
  if (!light) return
  set.lit = false
  const sources = followSources(set, targets, light)
  encodeHairComposition(
    device,
    encoder,
    pipeline,
    fog.group,
    set.composeBinds,
    record.buffers.tiles,
    nodes,
    sources,
    gpu.hdrView,
    size,
  )
  laidOverWater(rt)
  // The strands written into the surfaces, for the passes that read them next.
  encodeHairGbufferOverride(
    device,
    encoder,
    view,
    hairGbufferWriteMode(readHairStrandsSetting(rt, 'hairWriteGBufferData'), rt.run.diagnostic),
    gpu.depthView,
  )
}

/** The lights whose transmittance is traced, the frame's lights in the order the deep shadows took them (`deepShadowLights`): a
 *  light that drew a deep shadow takes its mask from it, another from the voxels where there are some; the lights that cast a
 *  shadow alone. */
function tracedLights(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  shadows: HairDeepShadows | undefined,
  voxelized: boolean,
  sampled: boolean,
): readonly Tracing[] {
  const entries = frameLights(rt, 'plan', cam)
  let count = 0
  // The place of a light among those that draw a deep shadow, counted along (`deepShadowLights`'s order).
  let deepIndex = 0
  for (let at = 0; at < entries.length; at++) {
    const source = entries[at]!.light
    const record = (tracedRecords[count] ??= {
      rank: 0,
      light: blankStrandLight(),
      deepOffset: undefined,
    })
    const light = strandLightOf(source, cam.eye, record.light)
    const index = drawsDeepShadow(source) ? deepIndex++ : undefined
    if (!light || !source.castsShadow) continue
    // The local lights the sampled lighting draws are traced per draw, not per sample and light.
    if (sampled && !light.directional) continue
    const deepOffset = index === undefined ? undefined : deepShadowOffset(shadows, index)
    if (deepOffset === undefined && !voxelized) continue
    record.rank = rt.lights.store.slotOf(source.id)
    record.deepOffset = deepOffset
    traced[count++] = record
  }
  traced.length = count
  return traced
}

/** A light an image traces, written in place (`tracedLights`). */
interface TracingRecord {
  rank: number
  readonly light: StrandLight
  deepOffset: number | undefined
}
/** The records of the traced lights, made only where their count grows, and the list of an image's (`tracedLights`). */
const tracedRecords: TracingRecord[] = frameRecord([])
const traced: TracingRecord[] = frameRecord([])
