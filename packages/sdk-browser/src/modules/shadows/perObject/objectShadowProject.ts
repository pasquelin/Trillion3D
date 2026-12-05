import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import {
  COMPUTE,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
  computeBufferEntry,
} from '../../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { sizedBuffer } from '../../../gpu/core/sizedBuffer.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'
import { sortStable } from '../../../../../math/src/sequence/stableSort.ts'
import { preparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { FULLSCREEN_ENTRY } from '../../../gpu/shader/fullscreenTriangle.ts'
import {
  hizLevelZeroBindEntries,
  hizLevelZeroEntries,
} from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import type { HizDepth } from '../../../visibility/hiz/gpu/types.ts'
import { capsuleDepthTerms } from '../bodyShadows/plan.ts'
import { PAGED_SHADOW_SUN_MASK_FORMAT } from '../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import {
  OBJECT_SHADOW_PARAM_FLOATS,
  OBJECT_SHADOW_PROJECT_BINDINGS as B,
  OBJECT_SHADOW_SUBJECT_FLOATS,
  TILE_SIDE,
  objectShadowLocalShader,
  objectShadowSunShader,
} from './objectShadowProjectWgsl.ts'
import type { ObjectShadowSubject } from './objectShadowSubjects.ts'
import { TRANSLUCENT_SHADOW_TARGETS } from '../../../lighting/shadows/perObject/translucentShadowRules.ts'
import {
  writeShadowTile,
  type TranslucentShadowSlot,
} from '../../../lighting/shadows/perObject/transmissionAtlas.ts'

/**
 * THE PROJECTION PASSES OF THE TRANSLUCENT OBJECT SHADOWS (`objectShadowProjectWgsl.ts`): the subjects of a frame are grouped once by light and written into a storage
 * buffer in that order, each record naming its atlas; a light's one draw names its range in the buffer and reads every atlas, as layers of one array. The projector, its records and its ranges belong to the view's kit and are refilled each image. A local light's draw is a triangle over its
 * rectangle of the per-light mask, blended by the minimum; a sun's is a compute pass over its layer of the suns' mask. A draw takes its own slot of
 * the uniform buffer (one dynamic offset a draw), so the draws of one encoder do not overwrite each other.
 */

const FRAGMENT = 2
const SLOT_BYTES = 256
const MIN_BLEND: GPUBlendState = {
  color: { operation: 'min', srcFactor: 'one', dstFactor: 'one' },
  alpha: { operation: 'min', srcFactor: 'one', dstFactor: 'one' },
}

/** The layout entries of a projection's group, read at `stage`; the sun's adds its mask. */
const entries = (stage: number, sun: boolean): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(B.params, { hasDynamicOffset: true }, stage),
  computeBufferEntry(B.subjects, 'read-only-storage', stage),
  computeTextureEntry(B.coefficients, 'float', '2d-array', stage),
  ...hizLevelZeroEntries(B.depth, stage),
  ...(sun
    ? [
        computeStorageTextureEntry(
          B.sunMask,
          PAGED_SHADOW_SUN_MASK_FORMAT,
          'read-write',
          '2d-array',
        ),
      ]
    : []),
]

const programs = oncePerDevice((device) => {
  const localLayout = device.createBindGroupLayout({
    label: 'Trillion3D translucent object shadow local',
    entries: entries(FRAGMENT, false),
  })
  const sunLayout = device.createBindGroupLayout({
    label: 'Trillion3D translucent object shadow sun',
    entries: entries(COMPUTE, true),
  })
  const module = device.createShaderModule({
    label: 'Trillion3D translucent object shadow local',
    code: objectShadowLocalShader(),
  })
  const locals = new Map<GPUTextureFormat, ReturnType<typeof preparedPipeline>>()
  const local = (format: GPUTextureFormat) => {
    let pipeline = locals.get(format)
    if (!pipeline)
      locals.set(
        format,
        (pipeline = preparedPipeline(device, {
          label: 'Trillion3D translucent object shadow local',
          layout: device.createPipelineLayout({ bindGroupLayouts: [localLayout] }),
          vertex: { module, entryPoint: FULLSCREEN_ENTRY },
          fragment: {
            module,
            entryPoint: 'objectShadowFragment',
            targets: [{ format, blend: MIN_BLEND }],
          },
          primitive: { topology: 'triangle-list' },
        })),
      )
    return pipeline
  }
  const sun = preparedComputeStage(
    device,
    device.createPipelineLayout({ bindGroupLayouts: [sunLayout] }),
    device.createShaderModule({
      label: 'Trillion3D translucent object shadow sun',
      code: objectShadowSunShader(),
    }),
    'objectShadowSun',
    undefined,
    'Trillion3D translucent object shadow sun',
  )
  return { local, sun, localLayout, sunLayout }
})

/** The image the projection reads: the camera and the size drawn. */
export interface ProjectionImage {
  readonly view: readonly [number, number]
  readonly projection: ArrayLike<number>
  readonly world: ArrayLike<number>
  readonly perspective: boolean
  readonly near: number
  readonly far: number
}

/** The range of a light's subjects in the subjects buffer, and the slot of the uniform buffer its draw reads. */
interface ProjectionRange {
  /** The id of the light the range belongs to (`PagedShadowProjectionLight.mapId`). */
  light: number
  first: number
  count: number
  /** The slot of the draw's uniform: its place among the frame's ranges. */
  slot: number
}

/** What a view holds of its projection: the buffers, and the bind groups of its draws. */
export interface ObjectShadowProjector {
  readonly lights: ReadonlyMap<number, ProjectionRange>
  /** A local light's subjects into `layer`, of the given `format`, over `rect` (the first column and row, one past the last). False where nothing was drawn. */
  local(
    encoder: GPUCommandEncoder,
    mapId: number,
    layer: GPUTextureView,
    rect: readonly [number, number, number, number],
    format: GPUTextureFormat,
  ): boolean
  /** A sun's subjects into the layer it was given in the inputs (`suns`) of the suns' mask. False where nothing was drawn. */
  sun(encoder: GPUCommandEncoder, mapId: number, sunMask: GPUTextureView): boolean
}

/** The state the projector writes before its draws. */
export interface ProjectorInputs {
  /** What the view's buffers and groups are held under (`viewKey`). */
  readonly key: object
  readonly device: GPUDevice
  readonly image: ProjectionImage
  readonly depth: HizDepth
  /** Every atlas's coefficient layers, as one array (`ObjectShadowAtlases.array`). */
  readonly array: GPUTextureView
  /** The subjects of the frame and the slot each was given (`slots[k]` for `subjects[k]`, none where it fits no atlas). */
  readonly subjects: readonly ObjectShadowSubject[]
  readonly slots: readonly (TranslucentShadowSlot | null)[]
  /** The suns by their light's id: the rank of each is the layer of the suns' mask it is read into. */
  readonly suns: ReadonlyMap<number, { readonly rank: number }>
  /** The camera's position in centimetres. */
  readonly eye: ArrayLike<number>
  readonly atlasSide: number
}

const f32 = (out: Float32Array, at: number, source: ArrayLike<number>, count: number) => {
  for (let i = 0; i < count; i++) out[at + i] = source[i]!
}

/** @internal Writes the record of a subject placed in `slot` (`OBJECT_SHADOW_SUBJECT_FLOATS` floats) at `at`. */
export function writeSubject(
  out: Float32Array,
  at: number,
  subject: ObjectShadowSubject,
  slot: TranslucentShadowSlot,
  eye: ArrayLike<number>,
  side: number,
) {
  const p = subject.projection
  f32(out, at, p.translatedWorldToClipInner, 16)
  out[at + 16] = eye[0]! + p.preShadowTranslation[0]
  out[at + 17] = eye[1]! + p.preShadowTranslation[1]
  out[at + 18] = eye[2]! + p.preShadowTranslation[2]
  out[at + 19] = slot.atlas * TRANSLUCENT_SHADOW_TARGETS
  writeShadowTile(out, at + 20, at + 28, p, slot, side)
  out[at + 24] = p.invMaxSubjectDepth
  out[at + 25] = subject.fade
  out[at + 26] = p.fadeStart
  out[at + 27] = p.invFadeLength
}

/** The image's depth terms a draw's uniform takes (`capsuleDepthTerms`), written over at each. */
const depthTerms: [number, number, number] = [0, 0, 0]

/**
 * @internal Writes the uniform of a draw (`OBJECT_SHADOW_PARAM_FLOATS` floats) at `at`. The words the program does not read (the camera matrix's position, the viewport's
 * corner, the depth terms' fourth) are not written: zero in a buffer this alone fills, the 1 of the matrix's corner excepted.
 */
export function writeParams(
  out: Float32Array,
  at: number,
  image: ProjectionImage,
  range: Pick<ProjectionRange, 'first' | 'count'>,
  layer: number,
  clipToView: ArrayLike<number>,
) {
  f32(out, at, clipToView, 16)
  // Only the camera's axes: the eye is added in centimetres by the subjects' offsets.
  f32(out, at + 16, image.world, 12)
  out[at + 31] = 1
  out[at + 34] = image.view[0]
  out[at + 35] = image.view[1]
  const terms = capsuleDepthTerms(image, depthTerms)
  out[at + 36] = terms[0]
  out[at + 37] = terms[1]
  out[at + 38] = terms[2]
  out[at + 40] = range.first
  out[at + 41] = range.count
  out[at + 42] = layer
  out[at + 43] = image.perspective ? 1 : 0
}

/** What a view holds across its images: the subjects' buffer and its words, the draws' uniform buffer and its words, the bind groups (made again only where a resource they name moved), the order and ranges of the image, and the projector itself. */
interface ProjectorKit {
  readonly device: GPUDevice
  subjects: GPUBuffer | undefined
  words: Float32Array<ArrayBuffer>
  /** The draws' uniform buffer, grown to the frame's ranges (a slot a range), and its words. */
  params: GPUBuffer | undefined
  paramFloats: Float32Array<ArrayBuffer>
  readonly clipToView: Float64Array
  readonly groups: Map<string, { readonly resources: unknown[]; group: GPUBindGroup }>
  /** The subjects that were given a slot, ordered by light (`byLight`, through `orderScratch`), written in place with a count; the
   *  ranges by light and the records they are. */
  readonly order: number[]
  readonly orderScratch: number[]
  byLight: (a: number, b: number) => number
  /** The local lights' pass, its layer written at each draw and let go after it. */
  readonly localPass: { label: string; colorAttachments: [GPURenderPassColorAttachment] }
  readonly lights: Map<number, ProjectionRange>
  readonly ranges: ProjectionRange[]
  /** The inputs of the image being drawn. */
  inputs: ProjectorInputs | undefined
  projector: ObjectShadowProjector
}
const kits = new WeakMap<object, ProjectorKit>()

/** Lets go of a view's projection buffers (retired: the encoders still open may name them). */
export function releaseObjectShadowProjector(key: object) {
  const kit = kits.get(key)
  if (!kit) return
  if (kit.subjects) retire(kit.device, kit.subjects)
  if (kit.params) retire(kit.device, kit.params)
  kits.delete(key)
}

/** The bind group of a draw kind, kept while every resource it names stands: the subjects, the uniforms, the atlases, the depth
 *  and, for a sun, its mask (`sunMask`). */
function groupOf(
  kit: ProjectorKit,
  kind: string,
  layout: GPUBindGroupLayout,
  sunMask?: GPUTextureView,
) {
  const { device, array, depth } = kit.inputs!
  const held = kit.groups.get(kind)
  const named = held?.resources
  if (
    named &&
    named[0] === kit.subjects &&
    named[1] === kit.params &&
    named[2] === array &&
    named[3] === depth &&
    named[4] === sunMask
  )
    return held!.group
  const made = device.createBindGroup({
    label: 'Trillion3D translucent object shadow',
    layout,
    entries: [
      {
        binding: B.params,
        resource: { buffer: kit.params!, size: OBJECT_SHADOW_PARAM_FLOATS * 4 },
      },
      { binding: B.subjects, resource: { buffer: kit.subjects! } },
      { binding: B.coefficients, resource: array },
      ...hizLevelZeroBindEntries(B.depth, depth),
      ...(sunMask ? [{ binding: B.sunMask, resource: sunMask }] : []),
    ],
  })
  kit.groups.set(kind, {
    resources: [kit.subjects, kit.params, array, depth, sunMask],
    group: made,
  })
  return made
}

/** A draw's slot in its uniforms or its draws' buffer, written at each draw by every pass of the object shadows, the depths'
 *  (`objectShadowDepths.ts`) and the projection's: a pass's bind takes its offsets at the call. */
export const drawOffset = new Uint32Array(1)

/** The suns' pass, the same at every draw. */
const SUN_PASS: GPUComputePassDescriptor = { label: 'Trillion3D translucent object shadow sun' }

/** The projector of a kit: its draws read the ranges and the uniform slots `createObjectShadowProjector` made for the image. */
function projectorOf(kit: ProjectorKit): ObjectShadowProjector {
  return {
    lights: kit.lights,
    local(encoder, mapId, layer, rect, format) {
      const { image, device } = kit.inputs!
      const p = programs(device)
      const range = kit.lights.get(mapId)
      const pipeline = p.local(format).get()
      if (!range || !pipeline) return false
      const { localPass } = kit
      localPass.colorAttachments[0].view = layer
      const pass = encoder.beginRenderPass(localPass)
      pass.setViewport(0, 0, image.view[0], image.view[1], 0, 1)
      pass.setScissorRect(rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1])
      pass.setPipeline(pipeline)
      drawOffset[0] = range.slot * SLOT_BYTES
      pass.setBindGroup(0, groupOf(kit, 'local', p.localLayout), drawOffset)
      pass.draw(3)
      pass.end()
      // The layer is the image's: not named past its pass.
      localPass.colorAttachments[0].view = undefined as never
      return true
    },
    sun(encoder, mapId, sunMask) {
      const { image, device } = kit.inputs!
      const p = programs(device)
      const range = kit.lights.get(mapId)
      const pipeline = p.sun.get()
      if (!range || !pipeline) return false
      const pass = encoder.beginComputePass(SUN_PASS)
      pass.setPipeline(pipeline)
      drawOffset[0] = range.slot * SLOT_BYTES
      pass.setBindGroup(0, groupOf(kit, 'sun', p.sunLayout, sunMask), drawOffset)
      pass.dispatchWorkgroups(ceilDiv(image.view[0], TILE_SIDE), ceilDiv(image.view[1], TILE_SIDE))
      pass.end()
      return true
    },
  }
}

function kitOf(key: object, device: GPUDevice): ProjectorKit {
  let kit = kits.get(key)
  if (kit?.device !== device) {
    releaseObjectShadowProjector(key)
    kit = {
      device,
      subjects: undefined,
      words: new Float32Array(OBJECT_SHADOW_SUBJECT_FLOATS),
      params: undefined,
      paramFloats: new Float32Array(SLOT_BYTES / 4),
      clipToView: new Float64Array(16),
      groups: new Map(),
      order: [],
      orderScratch: [],
      byLight: undefined as never,
      localPass: {
        label: 'Trillion3D translucent object shadow local',
        colorAttachments: [{ view: undefined as never, loadOp: 'load', storeOp: 'store' }],
      },
      lights: new Map(),
      ranges: [],
      inputs: undefined,
      projector: undefined as never,
    }
    const made = kit
    kit.byLight = (a, b) => {
      const { subjects } = made.inputs!
      return subjects[a]!.lightId - subjects[b]!.lightId || a - b
    }
    kit.projector = projectorOf(kit)
    kits.set(key, kit)
  }
  return kit
}

/**
 * The projector of a frame: the subjects that were given a slot grouped once by light, their records uploaded into the view's held buffer, the
 * draws' uniforms (one a light) uploaded in one write, ready to draw.
 */
export function createObjectShadowProjector(inputs: ProjectorInputs): ObjectShadowProjector {
  const kit = kitOf(inputs.key, inputs.device)
  kit.inputs = inputs
  invertMatrix4(kit.clipToView, inputs.image.projection)
  writeDraws(kit, inputs, writeSubjects(kit, inputs))
  return kit.projector
}

/** The records of the subjects that were given a slot, a light's side by side (`byLight`), uploaded into the view's buffer, and the
 *  ranges by light they make; the count of ranges. */
function writeSubjects(kit: ProjectorKit, inputs: ProjectorInputs) {
  const { device, subjects, slots, atlasSide, eye } = inputs
  const { order, lights, ranges } = kit
  let count = 0
  lights.clear()
  for (let k = 0; k < subjects.length; k++) if (slots[k]) order[count++] = k
  // A light's subjects side by side: its draw reads them as one range.
  sortStable(order, count, kit.byLight, kit.orderScratch)
  kit.words = resized(kit.words, Math.max(1, count) * OBJECT_SHADOW_SUBJECT_FLOATS)
  let rangesUsed = 0
  let range: ProjectionRange | undefined
  for (let at = 0; at < count; at++) {
    const k = order[at]!
    const subject = subjects[k]!
    writeSubject(kit.words, at * OBJECT_SHADOW_SUBJECT_FLOATS, subject, slots[k]!, eye, atlasSide)
    if (range?.light !== subject.lightId) {
      if (rangesUsed === ranges.length) ranges.push({ light: 0, first: 0, count: 0, slot: -1 })
      range = ranges[rangesUsed++]!
      range.light = subject.lightId
      range.first = at
      range.count = 0
      range.slot = rangesUsed - 1
      lights.set(subject.lightId, range)
    }
    range.count++
  }
  kit.subjects = sizedBuffer(
    device,
    kit.subjects,
    kit.words.byteLength,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    'Trillion3D translucent object shadow subjects',
  )
  device.queue.writeBuffer(kit.subjects, 0, kit.words, 0, count * OBJECT_SHADOW_SUBJECT_FLOATS)
  return rangesUsed
}

/** The draws' uniforms, one a light of the `used` ranges, all uploaded at once. */
function writeDraws(kit: ProjectorKit, inputs: ProjectorInputs, used: number) {
  const { device, image, suns } = inputs
  const { ranges } = kit
  const slotFloats = SLOT_BYTES / 4
  kit.paramFloats = resized(kit.paramFloats, Math.max(1, used) * slotFloats)
  kit.params = sizedBuffer(
    device,
    kit.params,
    kit.paramFloats.byteLength,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    'Trillion3D translucent object shadow params',
  )
  for (let r = 0; r < used; r++) {
    const held = ranges[r]!
    writeParams(
      kit.paramFloats,
      r * slotFloats,
      image,
      held,
      suns.get(held.light)?.rank ?? 0,
      kit.clipToView,
    )
  }
  if (used)
    device.queue.writeBuffer(
      kit.params,
      0,
      kit.paramFloats,
      0,
      (used - 1) * slotFloats + OBJECT_SHADOW_PARAM_FLOATS,
    )
}
