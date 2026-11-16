import { clamp } from '../../../../math/src/scalar/reals.ts'
import { DEPTH_COMPARE_OR_EQUAL } from '../../camera/depthConvention.ts'
import { DEPTH_FORMAT } from '../../scene/targetFormats.ts'
import { preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { autoKernel } from '../../gpu/core/computeStages.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { askedKey, ensureSet, heldFor, keyCopy, type HeldSet } from '../../gpu/core/heldTextures.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import type { ResourceAllocator } from '../../gpu/core/resourceAllocator.ts'
import { uniformStride } from '../../session/memory/pools.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import type { HairBoundsGpu } from './boundsPass.ts'
import type { HairNodes } from './compactionPass.ts'
import { hairNodeResources } from './strandBindings.ts'
import {
  deepShadowLayerDepths,
  deepShadowReaches,
  HAIR_DEEP_SHADOW_LIGHT_WORDS,
  HAIR_DEEP_SHADOW_MAX_SLOTS,
  HAIR_DEEP_SHADOW_MIN_NEAR,
  HAIR_DEEP_SHADOW_VIEW_INFO_BYTES,
  type HairDeepShadowLight,
  type HairDeepShadowSettings,
} from './deepShadowMath.ts'
import {
  DEEP_SHADOW_ALLOCATE_WGSL,
  DEEP_SHADOW_MASK_WGSL,
  DEEP_SHADOW_RASTER_WGSL,
  HAIR_DEEP_SHADOW_PARAM_WORDS,
} from './deepShadowWgsl.ts'
import { HAIR_VIEW_WORDS } from './ribbonWgsl.ts'
import { boundGroups } from '../../gpu/bind/boundGroups.ts'
import type { DrawnInstance } from './ribbonBinds.ts'
import type { MacroGroup } from './macroGroups.ts'
import type { HairInstance } from './scene.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'

/** The format of the atlas of the layers: four channels of density. */
const LAYERS_FORMAT: GPUTextureFormat = 'rgba16float'
/** The least bytes between two blocks of a buffer a bind group names at an offset. */
const strideOf = (limits: GPUSupportedLimits) =>
  Math.max(uniformStride(limits), limits.minStorageBufferOffsetAlignment ?? 256)

const shaderModule = oncePerDevice((device) =>
  device.createShaderModule({ code: DEEP_SHADOW_RASTER_WGSL }),
)
const TRIANGLES: GPUPrimitiveState = { topology: 'triangle-list', cullMode: 'none' }

/** The pipeline that writes the nearest depth of the strands into the atlas. */
const frontPipeline = oncePerDevice((device) => {
  const module = shaderModule(device)
  return preparedPipeline(device, {
    label: `${HAIR_STRANDS_PASS_PREFIX}deep shadow front depth`,
    layout: 'auto',
    vertex: { module, entryPoint: 'hairDeepShadowVs' },
    fragment: { module, entryPoint: 'hairDeepShadowFrontFs', targets: [] },
    primitive: TRIANGLES,
    depthStencil: {
      format: DEPTH_FORMAT,
      depthWriteEnabled: true,
      depthCompare: DEPTH_COMPARE_OR_EQUAL,
    },
  })
})

/** The pipeline that adds the strands' coverage to the layers, by the blend unit. */
const layersPipeline = oncePerDevice((device) => {
  const module = shaderModule(device)
  const add: GPUBlendComponent = { operation: 'add', srcFactor: 'one', dstFactor: 'one' }
  return preparedPipeline(device, {
    label: `${HAIR_STRANDS_PASS_PREFIX}deep shadow layers`,
    layout: 'auto',
    vertex: { module, entryPoint: 'hairDeepShadowVs' },
    fragment: {
      module,
      entryPoint: 'hairDeepShadowLayersFs',
      targets: [{ format: LAYERS_FORMAT, blend: { color: add, alpha: add } }],
    },
    primitive: TRIANGLES,
  })
})

const allocateKernel = autoKernel(
  `${HAIR_STRANDS_PASS_PREFIX}deep shadow allocate`,
  DEEP_SHADOW_ALLOCATE_WGSL,
  'hairDeepShadowAllocate',
)
const maskKernel = autoKernel(
  `${HAIR_STRANDS_PASS_PREFIX}deep shadow mask`,
  DEEP_SHADOW_MASK_WGSL,
  'hairDeepShadowMask',
)

/** The pipelines of the deep shadows, none while one compiles; held once all compiled, so an image asks them making nothing. */
export function deepShadowPipelines(device: GPUDevice) {
  const held = compiledPipelines.get(device)
  if (held) return held
  const front = frontPipeline(device).get()
  const layers = layersPipeline(device).get()
  const allocate = allocateKernel(device).get()
  const mask = maskKernel(device).get()
  if (!front || !layers || !allocate || !mask) return undefined
  const made = { front, layers, allocate, mask }
  compiledPipelines.set(device, made)
  return made
}

/** The deep shadows' pipelines of each device once all compiled (`deepShadowPipelines`). */
const compiledPipelines = new WeakMap<
  GPUDevice,
  {
    readonly front: GPURenderPipeline
    readonly layers: GPURenderPipeline
    readonly allocate: GPUComputePipeline
    readonly mask: GPUComputePipeline
  }
>()

/** The atlas of the fronts and of the layers, and the buffers the slots are described in. `stride` is the
 *  bytes between two blocks a bind group names at an offset. */
function allocateDeepShadow(allocator: ResourceAllocator, resolution: number, stride: number) {
  const attached = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
  const slots = HAIR_DEEP_SHADOW_MAX_SLOTS
  const blocks = (label: string, kind: 'uniform' | 'storage', also = 0) =>
    allocator.buffer(label, (stride / 4) * slots, kind, also)
  return {
    frontDepth: allocator.image('front depth', [resolution, resolution], DEPTH_FORMAT, {
      usage: attached,
    }),
    layers: allocator.image('layers', [resolution, resolution], LAYERS_FORMAT, { usage: attached }),
    params: allocator.buffer('parameters', HAIR_DEEP_SHADOW_PARAM_WORDS, 'uniform'),
    lights: allocator.buffer('slot lights', HAIR_DEEP_SHADOW_LIGHT_WORDS * slots, 'storage'),
    viewInfos: allocator.buffer(
      'view infos',
      (HAIR_DEEP_SHADOW_VIEW_INFO_BYTES / 4) * slots,
      'storage',
    ),
    viewBlocks: blocks('view blocks', 'storage', GPUBufferUsage.UNIFORM),
    layerDepths: blocks('layer depths', 'uniform'),
    maskLights: blocks('light blocks', 'uniform'),
    slotMaps: blocks('slot maps', 'storage'),
  }
}

type DeepResources = ReturnType<typeof allocateDeepShadow>
interface DeepExtra {
  readonly resolution: number
  readonly stride: number
  readonly frontView: GPUTextureView
  readonly layersView: GPUTextureView
  /** The allocation's group (`allocateGroups`). */
  readonly allocateGroup: ReturnType<typeof allocateGroups>
  /** Each slot's group of the nearest depth and of the layers, made once. */
  readonly frontGroups: GPUBindGroup[]
  readonly layersGroups: GPUBindGroup[]
  readonly frontPass: GPURenderPassDescriptor & {
    depthStencilAttachment: GPURenderPassDepthStencilAttachment
  }
  readonly layersPass: GPURenderPassDescriptor
  /** What the last image drew of them (`encodeHairDeepShadows`), written in place by each. */
  drawn?: DrawnDeepShadows
}
/** The deep shadows' resources. */
export type HairDeepShadowSet = DeepResources & DeepExtra & HeldSet

/** What a view keeps of its deep shadows. */
export interface HairDeepShadowState {
  set?: HairDeepShadowSet
  dispose(): void
}

/** A view's deep shadows, none made yet. */
export function createHairDeepShadowState(): HairDeepShadowState {
  const state: HairDeepShadowState = {
    dispose() {
      state.set?.dispose()
      state.set = undefined
    },
  }
  return state
}

/** The slots of the atlas an image draws (`deepShadowSlots`), a deep shadow of a light on a macro group each: the light's place
 *  among the image's and the group's rank, the first `count` of each list. */
const slotLight = new Int32Array(HAIR_DEEP_SHADOW_MAX_SLOTS)
const slotMacro = new Int32Array(HAIR_DEEP_SHADOW_MAX_SLOTS)

/** What `encodeHairDeepShadows` reads of the image. */
interface HairDeepShadowFrame {
  readonly settings: HairDeepShadowSettings
  readonly lights: readonly HairDeepShadowLight[]
  readonly macroGroups: readonly MacroGroup<HairInstance>[]
  /** Every instance of each macro group, drawn or only casting, by the group's rank. */
  readonly groupInstances: readonly (readonly DrawnInstance[])[]
  readonly bounds: HairBoundsGpu
  /** The camera's view block (`HAIR_VIEW_WGSL`), which sizes the tiles by what they cover of the screen. */
  readonly viewBuffer: GPUBuffer
  readonly renderSize: readonly [number, number]
  readonly fail: (error: unknown) => void
}

/** The deep shadows an image drew, valid for that image: the next one writes them again. */
export interface HairDeepShadows {
  readonly set: HairDeepShadowSet
  /** One for each light that drew some, in the order of `frame.lights`: its place among them and its bytes into the set's slot
   *  maps and light blocks (`deepShadowOffset`); the image's alone, none of an image before. */
  readonly lights: readonly { readonly light: number; readonly offset: number }[]
  /** The slots of the atlas this image drew. */
  readonly slotCount: number
}

/** The deep shadows a set's images draw, held by the set (`HairDeepShadowSet.drawn`) and written in place: a light draws in a
 *  slot at least, so the lights that drew some are as many as the slots at most. */
interface DrawnDeepShadows extends HairDeepShadows {
  readonly lights: { light: number; offset: number }[]
  /** The records `lights` lists, one a slot, kept past an image with fewer: `lights` is cut to the image's, these never. */
  readonly records: readonly { light: number; offset: number }[]
  slotCount: number
}

/** @internal The deep shadows `set`'s images draw, made at the first. */
export const drawnOf = (set: HairDeepShadowSet): DrawnDeepShadows =>
  (set.drawn ??= {
    set,
    lights: [],
    records: Array.from({ length: HAIR_DEEP_SHADOW_MAX_SLOTS }, () => ({ light: 0, offset: 0 })),
    slotCount: 0,
  })

/** The bytes into the slot maps and light blocks of `shadows` of the light at `light` among the image's (`deepShadowLights`),
 *  none where it drew no deep shadow. */
export function deepShadowOffset(shadows: HairDeepShadows | undefined, light: number) {
  if (!shadows) return undefined
  const { lights } = shadows
  for (let at = 0; at < lights.length; at++) if (lights[at]!.light === light) return lights[at]!.offset
  return undefined
}

const slotWords = new Uint32Array(HAIR_DEEP_SHADOW_LIGHT_WORDS * HAIR_DEEP_SHADOW_MAX_SLOTS)
const slotFloats = new Float32Array(slotWords.buffer)
/** The image's parameters, a light's layers, slot map and mask block, written in place before each is sent. */
const paramWords = wordViews(new ArrayBuffer(HAIR_DEEP_SHADOW_PARAM_WORDS * 4))
const layerBlock = new Float32Array(4)
const slotMap = new Uint32Array(16)
const maskBlock = wordViews(new ArrayBuffer(48))

/** @internal The deep shadows' resources for `resolution`: those held where they are for it and the device's stride — compared in
 *  place, their making not asked (`makeDeepShadow`) —, else made; none where the device's budget refuses them (told to `fail`), the
 *  state then holding none: those it held were given back. */
export function ensureDeepShadow(
  device: GPUDevice,
  state: HairDeepShadowState,
  resolution: number,
  fail: (error: unknown) => void,
) {
  const stride = strideOf(device.limits),
    held = state.set
  const asked = DEEP_KEY
  asked[0] = resolution
  asked[1] = stride
  return heldFor(held, asked)
    ? held
    : makeDeepShadow(device, state, resolution, stride, fail, asked)
}

/** The key the deep shadows' resources are asked for: the resolution, then the device's stride. */
const DEEP_KEY = frameRecord(askedKey(2))

/** The resources `ensureDeepShadow` makes. A function of its own: the closures that make them read the arguments, which would
 *  put them in a context every call made, the call that finds them held too. */
function makeDeepShadow(
  device: GPUDevice,
  state: HairDeepShadowState,
  resolution: number,
  stride: number,
  fail: (error: unknown) => void,
  asked: readonly unknown[],
) {
  const made = ensureSet<DeepResources, DeepExtra>(
    state.set,
    device,
    {
      key: keyCopy(asked),
      what: 'the deep shadows of the hair strands',
      label: `${HAIR_STRANDS_PASS_PREFIX}deep shadows`,
    },
    (allocator) => allocateDeepShadow(allocator, resolution, stride),
    (resources) => {
      const frontView = resources.frontDepth.createView()
      const layersView = resources.layers.createView()
      return {
        resolution,
        stride,
        frontView,
        layersView,
        allocateGroup: allocateGroups(),
        frontGroups: [],
        layersGroups: [],
        frontPass: {
          label: `${HAIR_STRANDS_PASS_PREFIX}deep shadow front depth`,
          colorAttachments: [],
          depthStencilAttachment: {
            view: frontView,
            depthClearValue: 0,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
        },
        layersPass: {
          label: `${HAIR_STRANDS_PASS_PREFIX}deep shadow layers`,
          colorAttachments: [
            {
              view: layersView,
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        },
        drawn: undefined,
      }
    },
  )
  state.set = made.resources
  if (!state.set) fail(new Error(`the hair deep shadows cannot be made: ${made.why ?? 'no room'}`))
  return state.set
}

type DeepSet = NonNullable<ReturnType<typeof ensureDeepShadow>>
type DeepLights = HairDeepShadowFrame['lights']

/** @internal The slots, a light and a macro group that meet each, as many as the atlas holds, written into `slotLight` and
 *  `slotMacro`; their count. */
export function deepShadowSlots(macroGroups: HairDeepShadowFrame['macroGroups'], lights: DeepLights) {
  let count = 0
  for (let macro = 0; macro < macroGroups.length; macro++) {
    const group = macroGroups[macro]!
    if (!group.supportsVoxelization) continue
    for (let index = 0; index < lights.length; index++)
      if (count < HAIR_DEEP_SHADOW_MAX_SLOTS && deepShadowReaches(lights[index]!, group.bounds)) {
        slotLight[count] = index
        slotMacro[count++] = macro
      }
  }
  return count
}

/** Whether the light at `index` among the image's draws in one of the first `slots` slots. */
function drawsSome(index: number, slots: number) {
  for (let slot = 0; slot < slots; slot++) if (slotLight[slot] === index) return true
  return false
}

/** @internal The slot map and mask block of each light that drew some, in their order, written for it; those lights with where
 *  they were put, into `drawn`. */
export function writeDeepLightMaps(
  device: GPUDevice,
  set: DeepSet,
  { settings, lights }: HairDeepShadowFrame,
  slots: number,
  drawn: DrawnDeepShadows,
) {
  const { stride } = set
  const { u, f } = maskBlock
  let count = 0
  for (let index = 0; index < lights.length; index++) {
    if (!drawsSome(index, slots)) continue
    slotMap.fill(0xffffffff)
    for (let slot = 0; slot < slots; slot++)
      if (slotLight[slot] === index) slotMap[slotMacro[slot]!] = slot
    const offset = count * stride
    device.queue.writeBuffer(set.slotMaps, offset, slotMap)
    f.fill(0)
    deepShadowLayerDepths(lights[index]!.layerDistribution, f)
    u[4] = lights[index]!.lightChannels
    u[5] = settings.kernelType
    u[6] = settings.resolution
    f[8] = settings.densityScale
    f[9] = settings.depthBiasScale
    f[10] = settings.kernelAperture
    device.queue.writeBuffer(set.maskLights, offset, u)
    const place = drawn.records[count]!
    place.light = index
    place.offset = offset
    drawn.lights[count++] = place
  }
  drawn.lights.length = count
}

/** The slots' lights, the parameters and the layers of each slot's light. */
function writeDeepSlots(
  device: GPUDevice,
  set: DeepSet,
  frame: HairDeepShadowFrame,
  slots: number,
) {
  const { settings, lights, macroGroups } = frame
  const resolution = settings.resolution
  slotWords.fill(0)
  for (let slot = 0; slot < slots; slot++) {
    const light = lights[slotLight[slot]!]!
    const at = slot * HAIR_DEEP_SHADOW_LIGHT_WORDS
    // The way the light shines (a local light's is found from its place and the group's centre), the other three words 0.
    slotFloats.set(light.vector, light.directional ? at : at + 4)
    slotWords[at + 3] = slotMacro[slot]!
    slotWords[at + 7] = light.directional ? 1 : 0
  }
  device.queue.writeBuffer(set.lights, 0, slotWords)
  const { u, f } = paramWords
  u[0] = resolution
  u[1] = slots
  u[2] = macroGroups.length
  u[3] = Math.floor(Math.log2(clamp(settings.minResolution, 16, resolution)))
  u[4] = resolution
  f[5] = settings.rasterizationScale
  f[6] = settings.aabbScale
  f[7] = settings.maxHalfFov
  f[8] = 1 / resolution
  f[9] = HAIR_DEEP_SHADOW_MIN_NEAR
  device.queue.writeBuffer(set.params, 0, u)
  for (let slot = 0; slot < slots; slot++) {
    deepShadowLayerDepths(lights[slotLight[slot]!]!.layerDistribution, layerBlock)
    device.queue.writeBuffer(set.layerDepths, slot * set.stride, layerBlock)
  }
}

/** A set's allocation group over the camera's view block and the macro groups' boxes: made again
 *  where either is another buffer (`boundGroups`). */
const allocateGroups = () =>
  boundGroups<GPUBuffer, GPUBuffer, DeepResources>(1, (device, pipeline, view, boxes, set) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: sequentialEntries([
        { buffer: set.params },
        { buffer: view },
        { buffer: set.lights },
        { buffer: boxes },
        { buffer: set.viewInfos },
        { buffer: set.viewBlocks },
      ]),
    }),
  )

/** Slot `slot`'s view block in `set`: binding 0 of both phases' group. */
const slotView = (set: DeepSet, slot: number): GPUBindGroupEntry => ({
  binding: 0,
  resource: { buffer: set.viewBlocks, offset: slot * set.stride, size: HAIR_VIEW_WORDS * 4 },
})

/** The pass that allocates the slots' views. */
const ALLOCATE_PASS: GPUComputePassDescriptor = {
  label: `${HAIR_STRANDS_PASS_PREFIX}deep shadow allocate`,
}

/** The views of the slots' lights, allocated in one pass. */
function encodeDeepAllocate(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  set: DeepSet,
  allocatePipeline: GPUComputePipeline,
  frame: HairDeepShadowFrame,
) {
  const { viewBuffer, bounds } = frame
  const allocate = encoder.beginComputePass(ALLOCATE_PASS)
  allocate.setPipeline(allocatePipeline)
  allocate.setBindGroup(
    0,
    set.allocateGroup(device, allocatePipeline, viewBuffer, bounds.macroAabb, set),
  )
  allocate.dispatchWorkgroups(1)
  allocate.end()
}

/** The strands of each slot's macro group drawn into the atlas, the depth of the nearest and then the layers; the first slot
 *  clears the atlas, the others add to what is there. */
function encodeDeepSlotViews(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  set: DeepSet,
  pipelines: NonNullable<ReturnType<typeof deepShadowPipelines>>,
  frame: HairDeepShadowFrame,
  slots: number,
) {
  const { front, layers } = pipelines
  const layersTarget = (set.layersPass.colorAttachments as GPURenderPassColorAttachment[])[0]!
  for (let slot = 0; slot < slots; slot++) {
    const instances = frame.groupInstances[slotMacro[slot]!]
    const load = slot === 0 ? 'clear' : 'load'
    set.frontPass.depthStencilAttachment.depthLoadOp = load
    const frontGroupOf = (set.frontGroups[slot] ??= frontGroup(device, set, front, slot))
    drawSlot(encoder.beginRenderPass(set.frontPass), front, frontGroupOf, instances, frame)
    layersTarget.loadOp = load
    const layersGroupOf = (set.layersGroups[slot] ??= layersGroup(device, set, layers, slot))
    drawSlot(encoder.beginRenderPass(set.layersPass), layers, layersGroupOf, instances, frame)
  }
}

/** The group 1 of slot `slot`'s nearest depth: its view block. */
const frontGroup = (device: GPUDevice, set: DeepSet, pipeline: GPURenderPipeline, slot: number) =>
  device.createBindGroup({ layout: pipeline.getBindGroupLayout(1), entries: [slotView(set, slot)] })

/** The group 1 of slot `slot`'s layers: its view block, the nearest depth and its layers' depths. */
const layersGroup = (device: GPUDevice, set: DeepSet, pipeline: GPURenderPipeline, slot: number) =>
  device.createBindGroup({
    layout: pipeline.getBindGroupLayout(1),
    entries: [
      slotView(set, slot),
      { binding: 1, resource: set.frontView },
      {
        binding: 2,
        resource: { buffer: set.layerDepths, offset: slot * set.stride, size: 16 },
      },
    ],
  })

/** One draw of a slot on `pass`, over the atlas: the `instances` of its macro group (none where it holds none), its group
 *  `group`; the pass ended. */
function drawSlot(
  pass: GPURenderPassEncoder,
  pipeline: GPURenderPipeline,
  group: GPUBindGroup,
  instances: readonly DrawnInstance[] | undefined,
  frame: HairDeepShadowFrame,
) {
  const resolution = frame.settings.resolution
  pass.setViewport(0, 0, resolution, resolution, 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(1, group)
  for (let at = 0; instances && at < instances.length; at++) {
    pass.setBindGroup(0, instances[at]!.group(pipeline))
    pass.draw(instances[at]!.pointCount * 6)
  }
  pass.end()
}

/**
 * Draws the deep shadows of the lights over the macro groups of an image on `encoder`, in the reference's
 * order: a slot for each light and macro group that meet (the lights' reach, at most
 * `HAIR_DEEP_SHADOW_MAX_SLOTS`), the views and tiles of the slots allocated on the GPU, then each slot's
 * strands drawn twice, the nearest depth and then the layers. Returns the atlas and where each light's
 * slots lie, none while a program compiles, no light reaches a group or the resources cannot be made.
 */
export function encodeHairDeepShadows(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: HairDeepShadowState,
  frame: HairDeepShadowFrame,
): HairDeepShadows | undefined {
  const slots = deepShadowSlots(frame.macroGroups, frame.lights)
  if (!slots) return undefined
  const pipelines = deepShadowPipelines(device)
  if (!pipelines) return undefined
  const set = ensureDeepShadow(device, state, frame.settings.resolution, frame.fail)
  if (!set) return undefined
  const drawn = drawnOf(set)
  drawn.slotCount = slots
  writeDeepSlots(device, set, frame, slots)
  writeDeepLightMaps(device, set, frame, slots, drawn)
  encodeDeepAllocate(device, encoder, set, pipelines.allocate, frame)
  encodeDeepSlotViews(device, encoder, set, pipelines, frame, slots)
  return drawn
}

/** What a light's deep shadow transmittance reads and writes, kept by the caller across images. */
export interface DeepShadowMaskTarget {
  readonly mask: GPUBuffer
  /** The window of `mask` the light writes, in bytes (the lights' masks lie one after the other). */
  readonly maskOffset: number
  readonly maskSize: number
  /** The camera's view block (`HAIR_VIEW_WGSL`). */
  readonly viewBuffer: GPUBuffer
  /** The light's bytes into the set's slot maps and light blocks (`HairDeepShadows.lights`). */
  readonly offset: number
}

/** The bind group of a light's deep shadow transmittance, kept while the resources it names stay. */
export const deepShadowMaskBinds = () =>
  boundGroups<HairDeepShadowSet, HairNodes, DeepShadowMaskTarget>(
    8,
    (device, pipeline, set, nodes, target) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: sequentialEntries(
          hairNodeResources(nodes).concat([
            { buffer: target.mask, offset: target.maskOffset, size: target.maskSize },
            { buffer: target.viewBuffer },
            { buffer: set.maskLights, offset: target.offset, size: 48 },
            { buffer: set.slotMaps, offset: target.offset, size: 64 },
            { buffer: set.viewInfos },
            set.frontView,
            set.layersView,
          ]),
        ),
      }),
  )

/** Encodes the transmittance toward one light from its deep shadow over the stored samples of `nodes`. */
export function encodeDeepShadowMask(
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  binds: ReturnType<typeof deepShadowMaskBinds>,
  shadows: HairDeepShadows,
  nodes: HairNodes,
  target: DeepShadowMaskTarget,
) {
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, binds(device, pipeline, shadows.set, nodes, target))
  pass.dispatchWorkgroupsIndirect(nodes.nodeArgs, 0)
}
