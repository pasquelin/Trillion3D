import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { RAD2DEG } from '../../../../../math/src/constants.ts'
import {
  capsuleIndirectOn,
  type CapsuleShadowSettings,
} from '../../../../../sdk-core/src/contracts/capsuleShadowOptions.ts'
import { rootSource } from '../../../placement/hidden.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { describeImage } from '../../../frame/backend/helpers.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { VsmProjectionLight } from '../vsm/projection/projectionPass.ts'
import { PER_LIGHT_MASK_FORMAT } from '../../../lighting/shadows/vsm/projection/maskFormat.ts'
import { alignUp } from '../../../../../math/src/scalar/integers.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import {
  CAPSULE_BLENDS,
  beginCapsuleImage,
  createCapsuleState,
  encodeCapsuleDirectShadows,
  encodeCapsuleIndirectShadows,
  encodeCapsuleSkyShadows,
  type CapsuleData,
  type CapsuleImage,
  type CapsuleSources,
  type CapsuleState,
  type CapsuleSunOutput,
  letGoCapsulePass,
  letGoUnusedReads,
} from './frame.ts'
import type { CapsuleLight } from './plan.ts'
import { writeObjectShapes, type CapsuleObject } from '../../../lighting/capsuleShadows/gather.ts'
import { capsuleDirectOn } from '../../../../../sdk-core/src/contracts/capsuleShadowOptions.ts'
import {
  CAPSULE_SHAPE_FLOATS,
  LIGHT_DIRECTION_WORDS,
  writeLightDirection,
} from '../../../lighting/capsuleShadows/shapes.ts'
import { arrayView, eachLayerView } from '../../../gpu/core/textureViews.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { drawn } from '../../../lighting/capsuleShadows/indirectRead.ts'
import {
  capsuleCasts,
  forgetCapsuleSources,
  capsuleIndirectPlanned,
  capsuleObjectsOf,
  capsuleSettingsOf,
  capsuleSourcesOf,
  capsuleSourcesPlanned,
} from '../../../lighting/capsuleShadows/planned.ts'

/**
 * THE CAPSULE SHADOWS OF A SESSION'S FRAME: the objects whose nodes cast them (`capsuleObjectsOf`, read from the cut's roots once for as long as
 * the roots and the nodes' switches stand, `lighting/capsuleShadows/planned.ts`), the settings, the image and the frame's sources, and the movable sky light's pass over the bent
 * normals the occlusion computed (`capsuleSkyShadows`). A scene with no such object costs a compare and holds nothing.
 */

/** A record a pass is handed, written over in place. */
type Writable<T> = { -readonly [K in keyof T]: T[K] }
type Point = [number, number, number]
type Rect = [number, number, number, number]
/** The sky light's kind, which says which source gives the light directions (`CapsuleData.derive`). */
type SkyKind = NonNullable<NonNullable<CapsuleData['derive']>['sky']>
/** A light the direct passes trace toward, written over for each. */
type HeldLight = Writable<CapsuleLight> & { position: Point; direction: Point }
/** A distance-field caster of the indirect shadow: its placement's index and the object it stands for. */
interface FieldCaster {
  index: number
  owner: CapsuleObject
}

/** What a light's pass is given: the frame's objects that cast a direct shadow, read once for the
 *  image, and what they are traced over. */
interface DirectFrame {
  readonly objects: CapsuleObject[]
  options: CapsuleShadowSettings
  sources: CapsuleSources
  device: GPUDevice
  image: CapsuleImage
}

/** A session's capsule shadows: the state of its passes, the buffers its shapes and records are
 *  written into, and the lists, records and jobs its passes are handed, written over in place at
 *  each image — a frame that draws capsule shadows makes nothing once they hold as many. */
interface Held {
  state: CapsuleState
  /** The frame the state's slots were last counted from the first of (`beginImage`). */
  frame: number
  shapes: Float32Array
  records: Uint32Array
  casterIndices: Uint32Array
  recordFloats: Float32Array
  /** The layers of the local lights' capsule shadow the one-pass projection reads (`capsuleLocalLayers`). */
  layers:
    | {
        texture: GPUTexture
        array: GPUTextureView
        each: GPUTextureView[]
        width: number
        height: number
      }
    | undefined
  /** The frame of the direct passes (`directFrame`). */
  readonly direct: DirectFrame
  /** The objects within a light's reach (`shapesWithin`), those that cast an indirect shadow from
   *  capsules (`indirectData`), and each one's first and past-the-last shape. */
  readonly near: CapsuleObject[]
  readonly owners: CapsuleObject[]
  readonly ranges: number[]
  /** The distance-field casters of the image (`fieldCasters`): the first `fieldCount` stand, their
   *  owners found by node in `ownerOf`. */
  readonly fields: FieldCaster[]
  fieldCount: number
  readonly ownerOf: Map<object, CapsuleObject>
  /** The cut's objects `ownerOf` was found from. */
  ownersOf: readonly CapsuleObject[] | undefined
  /** The indirect passes' data: its records' and casters' windows made again only where their
   *  length or buffer moved. */
  readonly data: Writable<CapsuleData> & { derive: { sky: SkyKind | undefined } }
  /** The sources of the indirect factors: the frame's, with the meshes' fields where they cast. */
  readonly indirectSources: Writable<CapsuleSources>
  /** The jobs the passes are handed and the lights the direct ones trace toward. */
  readonly directJob: Writable<Omit<Parameters<typeof encodeCapsuleDirectShadows>[3], 'data'>> & {
    readonly data: Writable<CapsuleData>
  }
  readonly indirectJob: Writable<Parameters<typeof encodeCapsuleIndirectShadows>[3]>
  readonly skyJob: Writable<Parameters<typeof encodeCapsuleSkyShadows>[3]>
  readonly local: HeldLight
  readonly sun: HeldLight
  readonly sunOutput: Writable<CapsuleSunOutput>
  /** A light's rectangle of the mask, then the whole view's, as the passes read them. */
  readonly rect: Rect
  readonly whole: Rect
  /** The light mask's pass and the sky's, made once (`capsuleLightMask`, `capsuleSkyShadows`). */
  readonly lightMask: (
    encoder: GPUCommandEncoder,
    light: VsmProjectionLight,
    layer: GPUTextureView,
    rect: readonly [number, number, number, number],
  ) => void
  readonly skyPass: (
    encoder: GPUCommandEncoder,
    bent: GPUTextureView,
    size: readonly [number, number],
  ) => GPUTextureView | undefined
}

const held = new WeakMap<object, Held>()
const image: Writable<CapsuleImage> = {
  view: [0, 0],
  extent: [0, 0],
  projection: [],
  world: [],
  perspective: true,
  near: 0,
  far: 0,
  preViewTranslation: [0, 0, 0],
}
/** The translation the host's shapes are written with: none. */
const ORIGIN: readonly [number, number, number] = [0, 0, 0]

/** Counts the slots of the image from the first: once a frame, whichever pass asks first (the passes of one image take different slots). */
function beginImage(rt: WebgpuPagesRuntime, h: Held) {
  if (h.frame === rt.run.frame) return
  h.frame = rt.run.frame
  beginCapsuleImage(h.state)
}

/** A light record of the direct passes. */
const heldLight = (directional: boolean): HeldLight => ({
  directional,
  position: [0, 0, 0],
  direction: [0, 0, 1],
  invRadius: 0,
  sourceRadius: 0,
  sourceAngle: 0,
})

/** What the session `rt` holds of the capsule shadows, made at its first image that draws one. */
function makeHeld(rt: WebgpuPagesRuntime): Held {
  const none = undefined as never
  const h: Held = {
    state: createCapsuleState(),
    frame: -1,
    shapes: new Float32Array(0),
    records: new Uint32Array(0),
    casterIndices: new Uint32Array(0),
    recordFloats: new Float32Array(0),
    layers: undefined,
    direct: { objects: [], options: none, sources: none, device: none, image },
    near: [],
    owners: [],
    ranges: [],
    fields: [],
    fieldCount: 0,
    ownerOf: new Map(),
    ownersOf: undefined,
    data: { shapes: none, count: 0, records: undefined, casters: undefined, derive: { sky: none } },
    indirectSources: { depth: none, flags: none, gate: none },
    directJob: {
      image,
      settings: none,
      sources: none,
      light: none,
      data: { shapes: none, count: 0 },
      output: none,
      scissor: undefined,
    },
    indirectJob: { image, settings: none, sources: none, data: none, output: factorsOutput },
    skyJob: {
      image,
      settings: none,
      sources: none,
      data: none,
      receiver: none,
      size: none,
      downsample: 1,
    },
    local: heldLight(false),
    sun: heldLight(true),
    sunOutput: { sunMask: none, layer: 0 },
    rect: [0, 0, 0, 0],
    whole: [0, 0, 0, 0],
    lightMask: (encoder, light, layer, rect) => drawLightMask(h, encoder, light, layer, rect),
    skyPass: (encoder, bent, size) => drawSkyPass(rt, h, encoder, bent, size),
  }
  return h
}

function heldOf(rt: WebgpuPagesRuntime): Held {
  let h = held.get(rt)
  if (!h) held.set(rt, (h = makeHeld(rt)))
  return h
}

function describe(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  describeImage(image, rt, cam)
  return image
}

/** The sky light's kinds, a record each. */
const STATIONARY_SKY: SkyKind = { wantsStaticShadowing: true, realTimeCapture: false }
const MOVABLE_SKY: SkyKind = { wantsStaticShadowing: false, realTimeCapture: true }
const STATIC_SKY: SkyKind = { wantsStaticShadowing: false, realTimeCapture: false }

/** What the sky light is, for the light directions (`skyLightMode`): a movable one captures the scene as it is drawn, a stationary one has static shadowing. */
function skyKindOf(rt: WebgpuPagesRuntime) {
  const mobility = rt.distanceFields?.skyLight?.light.mobility
  if (!mobility) return undefined
  if (mobility === 'stationary') return STATIONARY_SKY
  return mobility === 'movable' ? MOVABLE_SKY : STATIC_SKY
}

/** `into` written over with the objects of `objects` that cast a shadow of `kind` from capsules of
 *  their own; how many. Indexed, in place. */
function castingInto(
  into: CapsuleObject[],
  objects: readonly CapsuleObject[],
  kind: 'direct' | 'indirect',
) {
  let count = 0
  for (let at = 0; at < objects.length; at++) {
    const o = objects[at]
    if ((kind === 'direct' ? o.direct : o.indirect) && o.bodies.length) into[count++] = o
  }
  if (into.length !== count) into.length = count
  return count
}

/** The first `length` words of `words`, as `before` hands them while it is that window, else a new one. */
const windowOf = (before: Uint32Array | undefined, words: Uint32Array, length: number) =>
  before && before.buffer === words.buffer && before.length === length
    ? before
    : words.subarray(0, length)

/** The position a light record is written from (`writeRecord`). */
const recordPosition: Point = [0, 0, 0]

/** The record at `at` of the object `owner`: its position, which the GPU turns into the direction and the angle (`lightDirectionWgsl.ts`). */
function writeRecord(h: Held, at: number, owner: CapsuleObject) {
  const position = recordPosition
  position[0] = owner.world[12]
  position[1] = owner.world[13]
  position[2] = owner.world[14]
  // The angle 0, the bits of its half 0: the GPU derives it.
  writeLightDirection(
    h.recordFloats,
    h.records,
    at * LIGHT_DIRECTION_WORDS,
    position,
    0,
    owner.minVisibilityHalf,
  )
}

/** The indirect data of the objects that cast it: their shapes, and for each a light record, the object's position, from which the GPU
 *  derives the direction, then those of the first `fieldCount` distance-field casters of `h.fields`; none where nothing casts. */
function indirectData(
  h: Held,
  objects: readonly CapsuleObject[],
  skyKind: SkyKind | undefined,
  fieldCount: number,
): CapsuleData | undefined {
  const owners = h.owners
  castingInto(owners, objects, 'indirect')
  let room = 0
  for (let at = 0; at < owners.length; at++) room += owners[at].bodies.length
  if (!room && !fieldCount) return undefined
  if (h.shapes.length < room * CAPSULE_SHAPE_FLOATS)
    h.shapes = new Float32Array(room * CAPSULE_SHAPE_FLOATS)
  const records = room + fieldCount
  if (h.records.length < records * LIGHT_DIRECTION_WORDS) {
    h.records = new Uint32Array(records * LIGHT_DIRECTION_WORDS)
    h.recordFloats = new Float32Array(h.records.buffer)
  }
  const ranges = h.ranges
  const count = writeObjectShapes(h.shapes, owners, ORIGIN, ranges)
  for (let k = 0, at = 0; k < ranges.length; k += 2)
    for (let shape = ranges[k]; shape < ranges[k + 1]; shape++, at++)
      writeRecord(h, at, owners[k / 2])
  // The light records of the distance-field casters follow those of the capsules (the pass reads them there).
  if (h.casterIndices.length < fieldCount) h.casterIndices = new Uint32Array(fieldCount)
  for (let k = 0; k < fieldCount; k++) {
    writeRecord(h, count + k, h.fields[k].owner)
    h.casterIndices[k] = h.fields[k].index
  }
  const data = h.data
  data.shapes = h.shapes
  data.count = count
  data.records = windowOf(data.records, h.records, records * LIGHT_DIRECTION_WORDS)
  data.casters = fieldCount ? windowOf(data.casters, h.casterIndices, fieldCount) : undefined
  data.derive.sky = skyKind
  return data
}

/**
 * THE MOVABLE SKY LIGHT'S CAPSULE SHADOW, as the callback the occlusion takes (`DfaoInputs.skyShadows`): the bent normals it computed are darkened
 * by the shapes of the objects that cast an indirect shadow, the result the lit pass reads. None where the settings are off or no object casts.
 * The callback is the session's, made once (`Held.skyPass`), the image's job written into its record: nothing made an image.
 */
export function capsuleSkyShadows(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  const objects = capsuleObjectsOf(rt)
  if (!objects.length) return undefined
  const options = capsuleSettingsOf(rt)
  const sources = capsuleSourcesOf(rt)
  if (!capsuleIndirectOn(options) || !sources) return undefined
  const h = heldOf(rt)
  const data = indirectData(h, objects, skyKindOf(rt), 0)
  if (!data) return undefined
  const job = h.skyJob
  job.image = describe(rt, cam)
  job.settings = options
  job.sources = sources
  job.data = data
  return h.skyPass
}

/** The sky light's capsule shadow over `bent`, `size` pixels, with the job the image wrote (`capsuleSkyShadows`). */
function drawSkyPass(
  rt: WebgpuPagesRuntime,
  h: Held,
  encoder: GPUCommandEncoder,
  bent: GPUTextureView,
  size: readonly [number, number],
) {
  beginImage(rt, h)
  const job = h.skyJob
  job.receiver = bent
  job.size = size
  job.downsample = Math.max(1, Math.round(job.image.extent[0] / size[0]))
  return encodeCapsuleSkyShadows(h.state, rt.gpu.device!, encoder, job)
}

const layerTarget: GPURenderPassColorAttachment = frameRecord({
  view: undefined as never,
  loadOp: 'load',
  storeOp: 'store',
})
const maskTargets: GPUColorTargetState[] = [
  { format: PER_LIGHT_MASK_FORMAT, blend: CAPSULE_BLENDS.attenuation },
]
const maskOutput = { targets: maskTargets, attachments: [layerTarget] }

/** The frame of the direct passes, written into the session's record (`Held.direct`), or none where the settings are off or no object
 *  casts a direct shadow: then no pass and no resource. */
function directFrame(rt: WebgpuPagesRuntime, cam: EngineCamera): DirectFrame | undefined {
  if (!capsuleCasts(rt, 'direct')) return undefined
  const options = capsuleSettingsOf(rt)
  const sources = capsuleSourcesOf(rt)
  if (!capsuleDirectOn(options) || !sources) return undefined
  const h = heldOf(rt)
  beginImage(rt, h)
  const frame = h.direct
  castingInto(frame.objects, capsuleObjectsOf(rt), 'direct')
  frame.options = options
  frame.sources = sources
  frame.device = rt.gpu.device!
  frame.image = describe(rt, cam)
  return frame
}

/** The shapes of the direct casters within `reach` metres of `at` (all of them for a reach of infinity) in the session's shape buffer; how
 *  many. The casters within it listed in place (`Held.near`). */
function shapesWithin(h: Held, at: ArrayLike<number> | undefined, reach: number) {
  const { objects } = h.direct
  const near = h.near
  let count = 0,
    room = 0
  for (let k = 0; k < objects.length; k++) {
    const o = objects[k]
    if (at) {
      // Compared squared, no root nor call: a call handed the numbers boxed them at every caster.
      const x = o.world[12] - at[0],
        y = o.world[13] - at[1],
        z = o.world[14] - at[2]
      if (!(x * x + y * y + z * z < reach * reach)) continue
    }
    near[count++] = o
    room += o.bodies.length
  }
  if (near.length !== count) near.length = count
  if (h.shapes.length < room * CAPSULE_SHAPE_FLOATS)
    h.shapes = new Float32Array(room * CAPSULE_SHAPE_FLOATS)
  return count ? writeObjectShapes(h.shapes, near, ORIGIN, h.ranges) : 0
}

/**
 * THE CAPSULE SHADOWS OF THE LOCAL LIGHTS on the per-light path, as the callback the light's projection takes (`PerLightInputs.afterMask`): once a
 * light's layer of the mask is projected, the shapes of the objects that cast a direct shadow within its reach are traced toward it and the
 * result is taken into the layer by the minimum over the pixels the light reaches. None where the settings are off or no object casts one.
 * The callback is the session's, made once (`Held.lightMask`).
 */
export function capsuleLightMask(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  return directFrame(rt, cam) && heldOf(rt).lightMask
}

/** A local light's capsule shadow into its `layer` of the mask, over its rectangle `rect` (first and past-the-last pixels). */
function drawLightMask(
  h: Held,
  encoder: GPUCommandEncoder,
  light: VsmProjectionLight,
  layer: GPUTextureView,
  rect: readonly [number, number, number, number],
) {
  if (light.type === 'directional') return
  layerTarget.view = layer
  const scissor = h.rect
  scissor[0] = rect[0]
  scissor[1] = rect[1]
  scissor[2] = rect[2] - rect[0]
  scissor[3] = rect[3] - rect[1]
  encodeLocalShadow(h, encoder, light, maskOutput, scissor)
}

/** The direct capsule shadow of a local light over `scissor` of the image, once an object within its reach casts one, into `output`. */
function encodeLocalShadow(
  h: Held,
  encoder: GPUCommandEncoder,
  light: Exclude<VsmProjectionLight, { type: 'directional' }>,
  output: Parameters<typeof encodeCapsuleDirectShadows>[3]['output'],
  scissor: Rect,
) {
  const frame = h.direct
  const count = shapesWithin(
    h,
    light.position,
    light.radius + frame.options.capsuleMaxDirectOcclusionDistance,
  )
  if (!count) return
  const job = directJob(h, count, localLight(h.local, light), output)
  job.scissor = scissor
  encodeCapsuleDirectShadows(h.state, frame.device, encoder, job)
}

/** The direct job of the image's frame (`Held.direct`) over `count` shapes, toward `light`, into `output`. */
function directJob(
  h: Held,
  count: number,
  light: CapsuleLight,
  output: Parameters<typeof encodeCapsuleDirectShadows>[3]['output'],
) {
  const frame = h.direct
  const job = h.directJob
  job.image = frame.image
  job.settings = frame.options
  job.sources = frame.sources
  job.light = light
  job.data.shapes = h.shapes
  job.data.count = count
  job.output = output
  job.scissor = undefined
  return job
}

/** A local light as the capsule pass reads it, written into `into`: its source radius is the light's own (0 where it has none: a point
 *  source takes the pass's default). */
function localLight(into: HeldLight, light: Exclude<VsmProjectionLight, { type: 'directional' }>) {
  into.position[0] = light.position[0]
  into.position[1] = light.position[1]
  into.position[2] = light.position[2]
  into.invRadius = 1 / light.radius
  into.sourceRadius = light.sourceRadius ?? 0
  return into
}

/**
 * THE CAPSULE SHADOWS OF THE SUNS, taken into the layers of the suns' mask once their projection is encoded: for each sun, every shape that casts a
 * direct shadow traced toward it, and the minimum of the layer's visibility and the shadow written back (`CapsuleSunOutput`). A sun's `sourceRadius`
 * is the sine of its angular radius; the pass reads the angle subtended, in degrees. Nothing is encoded where the settings are off or no object casts.
 */
export function encodeCapsuleSunMasks(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  encoder: GPUCommandEncoder,
  lights: readonly VsmProjectionLight[],
  suns: number,
  sunMask: GPUTextureView,
) {
  const frame = directFrame(rt, cam)
  if (!frame) return
  const h = heldOf(rt)
  const count = shapesWithin(h, undefined, Infinity)
  if (!count) return
  for (let layer = 0; layer < suns; layer++) {
    const sun = lights[layer]
    const light = h.sun
    light.direction[0] = -sun.direction[0]
    light.direction[1] = -sun.direction[1]
    light.direction[2] = -sun.direction[2]
    light.sourceAngle = 2 * Math.asin(clamp(sun.sourceRadius ?? 0, 0, 1)) * RAD2DEG
    const output = h.sunOutput
    output.sunMask = sunMask
    output.layer = layer
    encodeCapsuleDirectShadows(h.state, frame.device, encoder, directJob(h, count, light, output))
  }
}

/** Whether any object casts a direct capsule shadow this image: the suns' mask and the lights' cannot then be held from the last projection. */
export const capsuleCastsDirect = (rt: WebgpuPagesRuntime) =>
  capsuleDirectOn(capsuleSettingsOf(rt)) && capsuleCasts(rt, 'direct') && capsuleSourcesPlanned(rt)

const LAYER_FORMAT: GPUTextureFormat = 'r8unorm'
const clearLayer: GPURenderPassColorAttachment = frameRecord({
  view: undefined as never,
  loadOp: 'clear',
  storeOp: 'store',
  clearValue: [1, 1, 1, 1],
})
const CLEAR_LAYER: GPURenderPassDescriptor = {
  label: 'Trillion3D capsule shadows local layers',
  colorAttachments: [clearLayer],
}
const localTargets: GPUColorTargetState[] = [
  { format: LAYER_FORMAT, blend: CAPSULE_BLENDS.attenuation },
]
const localOutput = { targets: localTargets, attachments: [layerTarget] }

/** The layers texture for `count` layers at the buffers' size, made again when either changes (the old one retired after the frames in flight). */
function layersFor(h: Held, device: GPUDevice, extent: readonly [number, number], count: number) {
  const kept = h.layers
  if (kept?.width === extent[0] && kept.height === extent[1] && kept.each.length === count)
    return kept
  if (h.layers) retire(device, h.layers.texture)
  const texture = device.createTexture({
    label: 'Trillion3D capsule shadows local layers',
    size: [extent[0], extent[1], count],
    format: LAYER_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  return (h.layers = {
    texture,
    width: extent[0],
    height: extent[1],
    array: arrayView(texture),
    each: eachLayerView(texture, count),
  })
}

/**
 * THE CAPSULE SHADOWS OF THE LOCAL LIGHTS for the one-pass projection: a layer a light of the frame, cleared to a share of 1 and, for each local light the
 * shapes of the objects that cast a direct shadow reach, traced toward it and taken into its layer (the square root of the share, as the per-light mask
 * keeps it); the projection reads the layer where it packs the light's share (`VsmProjectionTarget.capsule`). None, and no pass or resource, where the
 * settings are off or no object casts, unless `forced`: another shadow (the first-person self shadow) takes the layers into its own, which then
 * stand cleared and drawn by it alone. Returns the layers, as one array view and a view each.
 */
export function capsuleLocalLayers(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  encoder: GPUCommandEncoder,
  lights: readonly VsmProjectionLight[],
  suns: number,
  forced = false,
) {
  const frame = directFrame(rt, cam)
  if ((!frame && !forced) || lights.length <= suns) return undefined
  const device = frame?.device ?? rt.gpu.device!
  const h = heldOf(rt)
  // A light past the layers the device allows reads a share of 1 (the projection checks the layer count).
  const layers = layersFor(
    h,
    device,
    frame?.image.extent ?? rt.gpu.allocatedSize,
    Math.min(lights.length, device.limits.maxTextureArrayLayers),
  )
  for (let k = 0; k < layers.each.length; k++) {
    clearLayer.view = layers.each[k]
    encoder.beginRenderPass(CLEAR_LAYER).end()
  }
  if (!frame) return layers
  const scissor = h.whole
  scissor[2] = frame.image.view[0]
  scissor[3] = frame.image.view[1]
  for (let k = suns; k < layers.each.length; k++) {
    const light = lights[k]
    if (light.type === 'directional') continue
    layerTarget.view = layers.each[k]
    encodeLocalShadow(h, encoder, light, localOutput, scissor)
  }
  return layers
}

const FACTORS_FORMAT: GPUTextureFormat = 'r8unorm'
/** Where the pixels of the factors buffer begin: a row's bytes in the first word, the pixels from here (`capsuleIndirectAt`). */
const FACTORS_OFFSET = 256
const factorsClear: GPURenderPassColorAttachment = frameRecord({
  view: undefined as never,
  loadOp: 'clear',
  storeOp: 'store',
  clearValue: [1, 1, 1, 1],
})
const FACTORS_CLEAR: GPURenderPassDescriptor = {
  label: 'Trillion3D indirect capsule shadows clear',
  colorAttachments: [factorsClear],
}
const factorsTarget: GPURenderPassColorAttachment = frameRecord({
  view: undefined as never,
  loadOp: 'load',
  storeOp: 'store',
})
const factorsOutput = {
  targets: [{ format: FACTORS_FORMAT }] as GPUColorTargetState[],
  attachments: [factorsTarget],
}

/** The indirect factors of an image's size: the texture drawn, the buffer it is copied into, the
 *  copy's records and the record of the factors drawn (`drawn`), made with them. */
interface IndirectFactors {
  texture: GPUTexture
  view: GPUTextureView
  buffer: GPUBuffer
  width: number
  height: number
  readonly from: GPUTexelCopyTextureInfo
  readonly to: GPUTexelCopyBufferInfo
  readonly size: readonly [number, number]
  readonly drawn: { frame: number; buffer: GPUBuffer }
}
const factors = new WeakMap<object, IndirectFactors>()

/** The factors' texture and buffer for an image of `extent` pixels, made again when it changes (the old ones retired after the frames in flight). */
function factorsFor(rt: WebgpuPagesRuntime, device: GPUDevice, extent: readonly [number, number]) {
  const before = factors.get(rt)
  if (before?.width === extent[0] && before.height === extent[1]) return before
  if (before) {
    retire(device, before.texture)
    retire(device, before.buffer)
  }
  const rowBytes = alignUp(extent[0], 256)
  const texture = device.createTexture({
    label: 'Trillion3D indirect capsule shadows',
    size: [extent[0], extent[1]],
    format: FACTORS_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  })
  const buffer = device.createBuffer({
    label: 'Trillion3D indirect capsule shadows',
    size: FACTORS_OFFSET + rowBytes * extent[1],
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(buffer, 0, new Uint32Array([rowBytes]))
  const made: IndirectFactors = {
    texture,
    view: texture.createView(),
    buffer,
    width: extent[0],
    height: extent[1],
    from: { texture },
    to: { buffer, offset: FACTORS_OFFSET, bytesPerRow: rowBytes },
    size: [extent[0], extent[1]],
    drawn: { frame: -1, buffer },
  }
  factors.set(rt, made)
  return made
}

/** The objects with a distance field that cast an indirect shadow: the placements of the mesh fields whose nodes ask, with the capsule object
 *  each stands for. Written into `h.fields`, its first `h.fieldCount` standing; how many. The owners by node are
 *  found again only where the cut's objects were read again (`capsuleObjectsOf` answers another
 *  list), a record made only past those held: nothing made an image otherwise. */
function fieldCasters(rt: WebgpuPagesRuntime, h: Held, objects: readonly CapsuleObject[]) {
  h.fieldCount = 0
  const meshes = rt.distanceFields?.scene?.meshes
  if (!meshes || meshes.count === 0) return 0
  if (h.ownersOf !== objects) {
    h.ownersOf = objects
    h.ownerOf.clear()
    for (let at = 0; at < objects.length; at++) {
      const o = objects[at]
      if (o.indirect && o.node) h.ownerOf.set(o.node, o)
    }
  }
  // The index of a placement is its place in the table: the records are written there (`objectBuffers.ts`, `write`); its `rank` is the cut root's.
  const placements = meshes.placements
  for (let index = 0; index < placements.length; index++) {
    const node = rootSource(
      placements[index].root as unknown as Parameters<typeof rootSource>[0],
    )
    const owner = node && h.ownerOf.get(node)
    if (!owner) continue
    const field = h.fields[h.fieldCount]
    if (field) {
      field.index = index
      field.owner = owner
    } else h.fields[h.fieldCount] = { index, owner }
    h.fieldCount++
  }
  return h.fieldCount
}

/**
 * THE INDIRECT CAPSULE SHADOWS OF THE IMAGE, before the lighting reads them (`DirectLightResources.capsuleIndirect`): the shapes of the objects that cast them and the
 * meshes with a distance field among them, traced toward the direction of the place's light each carries, drawn at the image's resolution into a byte a pixel and
 * copied into the buffer the indirect pass reads. R multiplies the colour of the scene that holds the indirect light by this
 * factor, after the diffuse indirect and the occlusion and before the direct lights; the lit pass multiplies the indirect light it adds, the direct lights'
 * not. None, and no pass or resource, where nothing is planned.
 */
export function encodeCapsuleIndirectFactors(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  drawn.delete(rt)
  if (!capsuleIndirectPlanned(rt)) return
  const objects = capsuleObjectsOf(rt)
  const options = capsuleSettingsOf(rt)
  const sources = capsuleSourcesOf(rt)!
  const h = heldOf(rt)
  const device = rt.gpu.device!
  const fields = fieldCasters(rt, h, objects)
  const data = indirectData(h, objects, skyKindOf(rt), fields)
  if (!data) return
  beginImage(rt, h)
  const frame = describe(rt, cam)
  const made = factorsFor(rt, device, frame.extent)
  factorsClear.view = made.view
  encoder.beginRenderPass(FACTORS_CLEAR).end()
  factorsTarget.view = made.view
  const withFields = h.indirectSources
  withFields.depth = sources.depth
  withFields.flags = sources.flags
  withFields.sky = sources.sky
  withFields.lightmap = sources.lightmap
  withFields.gate = sources.gate
  withFields.objects = fields ? rt.distanceFields!.scene!.meshes : undefined
  const job = h.indirectJob
  job.image = frame
  job.settings = options
  job.sources = withFields
  job.data = data
  if (!encodeCapsuleIndirectShadows(h.state, device, encoder, job)) return
  encoder.copyTextureToBuffer(made.from, made.to, made.size)
  made.drawn.frame = rt.run.frame
  drawn.set(rt, made.drawn)
}

/** The entries of `list` named no more, its length and room kept: the next image writes them over
 *  (`castingInto`, `shapesWithin`) and grows nothing, where a length of zero gave its room back. */
function unname(list: unknown[]) {
  for (let at = 0; at < list.length; at++) list[at] = undefined
}

/** What `h`'s records named of the image let go: the frame's sources — the image's targets, the sky
 *  light's read, the lightmap, the meshes' fields —, the settings, the image, the data handed, the
 *  targets drawn into and the image's casters — their nodes and skeletons, so an object taken out
 *  of the scene is held by none of them. */
function letGoImage(h: Held) {
  const none = undefined as never
  const { direct, indirectSources: fields, directJob, indirectJob, skyJob, sunOutput } = h
  unname(direct.objects)
  unname(h.near)
  unname(h.owners)
  for (let k = 0; k < h.fields.length; k++) h.fields[k].owner = none
  h.fieldCount = 0
  direct.sources = direct.options = direct.device = none
  fields.depth = fields.flags = fields.gate = none
  fields.sky = fields.lightmap = fields.objects = undefined
  directJob.sources = directJob.settings = directJob.light = directJob.output = none
  directJob.scissor = undefined
  indirectJob.sources = indirectJob.settings = indirectJob.data = none
  skyJob.sources = skyJob.settings = skyJob.data = skyJob.receiver = skyJob.size = none
  sunOutput.sunMask = none
}

/**
 * THE END OF A SESSION'S IMAGE FOR ITS CAPSULE SHADOWS, once every pass of it is encoded (`finishVsmFrame`, the shadows' frame end): what
 * the records the passes were handed named of the image let go — the frame's sources (`forgetCapsuleSources`), the session's jobs
 * (`letGoImage`), the last pass's (`letGoCapsulePass`), the targets drawn into and the view's groups over the lightmap and the sky
 * light no pass of the image bound (`letGoUnusedReads`) —, so a module stopped between two images (the baked light's lightmap, the sky's
 * read) is named by none of them past the next image; the next image writes them again before it reads them.
 */
export function endCapsuleImage(rt: Pick<WebgpuPagesRuntime, 'layout'>) {
  forgetCapsuleSources(rt)
  const h = held.get(rt)
  if (h) {
    letGoImage(h)
    // The owners by node are kept while the cut's objects stay the same list; once it is another
    // (an object taken out, a switch turned off), they would hold the old objects' nodes.
    if (h.ownersOf && h.ownersOf !== capsuleObjectsOf(rt)) {
      h.ownersOf = undefined
      h.ownerOf.clear()
    }
  }
  if (h?.state.view) letGoUnusedReads(h.state.view)
  letGoCapsulePass()
  layerTarget.view = clearLayer.view = factorsClear.view = factorsTarget.view = undefined as never
}

/**
 * All the session `rt` holds of the capsule shadows given back on its handle of the device `device`, retired where an image may still name
 * it — the view the passes draw through (`CapsuleView`), the local lights' layers the one-pass projection reads, the indirect factors' texture
 * and buffer —, and the factors this image drew forgotten: the shadows module's stop (`releaseShadows`). Only the shadows' code makes them and
 * only a shadowed image reads them; the next image that draws a capsule shadow makes them anew.
 */
export function releaseCapsuleShadows(rt: object, device: GPUDevice) {
  drawn.delete(rt)
  const h = held.get(rt)
  if (h) letGoImage(h)
  forgetCapsuleSources(rt)
  letGoCapsulePass()
  held.delete(rt)
  h?.state.view?.dispose()
  if (h?.layers) retire(device, h.layers.texture)
  const made = factors.get(rt)
  factors.delete(rt)
  if (made) {
    retire(device, made.texture)
    retire(device, made.buffer)
  }
}
