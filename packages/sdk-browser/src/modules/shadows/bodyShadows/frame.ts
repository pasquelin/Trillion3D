import { KEEP_ALPHA } from '../../../materials/surface/materialBlending.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import {
  capsuleDirectOn,
  capsuleIndirectOn,
  type BodyShadowSettings,
} from '../../../../../sdk-core/src/contracts/bodyShadowOptions.ts'
import { skyLightDiffuseBindEntries } from '../../sky/read/engine.ts'
import type { SkyLightReadSet } from '../../sky/read/engine.ts'
import { namedEntries, wholeBuffer } from '../../../gpu/core/computeBindings.ts'
import { hizLevelZeroBindEntries } from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import type { HizDepth } from '../../../visibility/hiz/gpu/types.ts'
import type { MeshFieldScene } from '../../../lighting/distanceField/meshFieldScene.ts'
import type { BakedLightVolumeGpu } from '../../bakedLight/engine.ts'
import {
  CAPSULE_BINDINGS as B,
  LIGHT_DIRECTION_BINDINGS as L,
  LIGHT_DIRECTION_SKY,
  LIGHT_DIRECTION_PARAM_FLOATS,
  UPSAMPLE_BINDINGS as U,
  UPSAMPLE_PARAM_FLOATS,
} from './layout.ts'
import {
  capsuleClipToView,
  capsuleDepthTerms,
  capsuleDownsample,
  capsuleGrid,
  createCapsuleParams,
  lightDirectionGroups,
  skyLightMode,
  writeCapsuleParams,
  writeLightDirectionParams,
  writeUpsampleParams,
  type CapsuleGrid,
  type CapsuleLight,
  type CapsulePass,
  type CapsuleUpsample,
} from './plan.ts'
import {
  CAPSULE_KEY_COUNT,
  CAPSULE_KEYS,
  capsulePrograms,
  type CapsuleProgramKey,
} from './pipelines.ts'
import {
  compiledOrSwapped,
  firstImageShown,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import {
  CAPSULE_SHAPE_FLOATS,
  LIGHT_DIRECTION_WORDS,
} from '../../../lighting/bodyShadows/shapes.ts'
import {
  BLOCK_BYTES,
  CAPSULE_SLOTS,
  capsuleRoom,
  ensureCapsuleView,
  keptAt,
  slotOffsets,
  windowOf,
  type CapsuleShape,
  type CapsuleView,
  type Kept,
  type SlotOffsets,
} from './view.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

const LABEL = 'Trillion3D body shadows'
const SHADOW_PASS: GPUComputePassDescriptor = { label: `${LABEL} shadow` }
const COMPOSE_PASS: GPUComputePassDescriptor = { label: `${LABEL} compose` }
const DIRECTIONS_PASS: GPUComputePassDescriptor = { label: `${LABEL} light directions` }

/**
 * THE BLENDS OF THE UPSAMPLE'S TARGETS: a light's shadow takes the minimum of what the mask holds and the capsules' (`min` on each of the colour
 * and the alpha, the target's write mask the channel the light holds); the indirect shadow multiplies the scene's colour (`dst` times the source on
 * the colour channels) and, in a second target with the same blend, the ambient occlusion (a write mask of the red channel).
 */
export const CAPSULE_BLENDS = {
  attenuation: {
    color: { operation: 'min', srcFactor: 'one', dstFactor: 'one' },
    alpha: { operation: 'min', srcFactor: 'one', dstFactor: 'one' },
  },
  modulate: {
    color: { operation: 'add', srcFactor: 'dst', dstFactor: 'zero' },
    alpha: KEEP_ALPHA,
  },
} as const satisfies Record<string, GPUBlendState>

/** What the host holds of a view's body shadows between images. */
export interface CapsuleState {
  view: CapsuleView | undefined
  /** Why the shadows were not drawn, where the budget refused them. */
  why: string | undefined
  /** The next free slot of the image (`beginCapsuleImage`). */
  slot: number
}

export const createCapsuleState = (): CapsuleState => ({ view: undefined, why: undefined, slot: 0 })

/** Starts an image: the passes take their slots from the first. */
export const beginCapsuleImage = (state: CapsuleState) => void (state.slot = 0)

/** What the passes read of the frame. */
export interface CapsuleSources {
  readonly depth: HizDepth
  /** The surfaces' flags (`texture_2d<u32>`), per pixel. */
  readonly flags: GPUTextureView
  /** The meshes' distance fields, for the casters of the indirect shadow. */
  readonly objects?: Pick<MeshFieldScene, 'bindEntries' | 'generation' | 'count'>
  /** The baked light volume, where the session has one: the light directions are derived from it on the GPU. */
  readonly lightmap?: BakedLightVolumeGpu
  /** The sky light's harmonics: the light directions are derived from them on the GPU where the lightmap gives none. */
  readonly sky?: SkyLightReadSet
  /** The frame's gate, told once the light directions' program the passes asked lands (`compiledOrSwapped`): a pass
   *  draws no body shadow until one is compiled, the lightmap's swapped in for the sky light's at its landing, no
   *  frame held after the first image. */
  readonly gate: LandingGate
}

/** The image the shadows are drawn for. */
export interface CapsuleImage {
  /** The size drawn and the size of the buffers, in pixels. */
  readonly view: readonly [number, number]
  readonly extent: readonly [number, number]
  readonly projection: ArrayLike<number>
  /** The camera's world matrix. */
  readonly world: ArrayLike<number>
  readonly perspective: boolean
  readonly near: number
  readonly far: number
  /** The translation the shapes were written with (`writeShadowShapes`). */
  readonly preViewTranslation: readonly [number, number, number]
}

/** The data of a pass: the shapes, and for the indirect kinds the light records. */
export interface CapsuleData {
  /** `count` shapes of `CAPSULE_SHAPE_FLOATS` floats. */
  readonly shapes: Float32Array
  readonly count: number
  /** For the indirect kinds, a record a shape, then a record a distance-field caster (`LIGHT_DIRECTION_WORDS` words each). */
  readonly records?: Uint32Array
  /** The distance fields' objects that cast, for the indirect shadow. */
  readonly casters?: Uint32Array
  /** The records hold positions the GPU turns into directions (`lightDirectionWgsl.ts`): the sky light's kind, which says which source gives them. */
  readonly derive?: {
    readonly sky: { wantsStaticShadowing: boolean; realTimeCapture: boolean } | undefined
  }
}

/** The targets of the upsample: what it draws into and how it blends. A caller holds each, so the
 *  draw finds its pipeline by the list itself (`capsulePrograms`'s `upsample`). */
interface CapsuleOutput {
  readonly targets: readonly GPUColorTargetState[]
  readonly attachments: readonly GPURenderPassColorAttachment[]
}

const paramFloats = createCapsuleParams()
const upsampleFloats = new Float32Array(UPSAMPLE_PARAM_FLOATS)
const directionFloats = new Float32Array(LIGHT_DIRECTION_PARAM_FLOATS)

/** What a pass's group is asked over, written in place before `keptGroup` reads it, emptied after:
 *  nothing of a session named past the ask. */
const asked: unknown[] = frameRecord([])

/** `held`'s group where it was made over the first `count` values of `asked`, which are let go;
 *  none where one moved — they become what it holds, its group made again by the caller. */
function keptGroup(held: Kept, count: number) {
  const was = held.over
  let same = was.length === count
  for (let k = 0; same && k < count; k++) same = was[k] === asked[k]
  if (!same) {
    for (let k = 0; k < count; k++) was[k] = asked[k]
    if (was.length !== count) was.length = count
    held.group = undefined
  }
  for (let k = 0; k < count; k++) asked[k] = undefined
  return held.group
}

/**
 * @internal The light directions' group over the baked light volume where the image reads one, else over none: the view's one group
 * of the lightmap, so the lightmap the baked light module's stop retired — its record holding the file's bytes — is let go by the next
 * image that derives the directions, never kept beside the group of none.
 */
export function lightmapGroupOf(
  view: CapsuleView,
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  programs: Pick<ReturnType<typeof capsulePrograms>, 'noLightmapLayout'>,
  lightmap: BakedLightVolumeGpu | undefined,
) {
  const held = view.groups.lightmap
  held.used = true
  asked[0] = lightmap
  return (
    keptGroup(held, 1) ??
    (held.group = device.createBindGroup(
      lightmap
        ? { label: `${LABEL} lightmap`, layout, entries: lightmap.entries(0) }
        : { label: `${LABEL} no lightmap`, layout: programs.noLightmapLayout, entries: [] },
    ))
  )
}

/** Everything one pass shares, worked out once: one record, written over for each pass (`viewPass`). */
interface Pass {
  device: GPUDevice
  encoder: GPUCommandEncoder
  view: CapsuleView
  slot: number
  key: CapsuleProgramKey
  image: CapsuleImage
  sources: CapsuleSources
  data: CapsuleData
  settings: BodyShadowSettings
  /** The byte offsets of the slot's windows. */
  readonly at: SlotOffsets
}
const none = undefined as never
const pass: Pass = frameRecord({
  device: none,
  encoder: none,
  view: none,
  slot: 0,
  key: none,
  image: none,
  sources: none,
  data: none,
  settings: none,
  at: slotOffsets({ window: { shapes: 0, lights: 0, casters: 0 } }, 0),
})

/** The groups over other modules' resources — the baked light's lightmap, the sky light's harmonics —
 *  that no pass of the image bound, let go with what they name, at the image's end (`endCapsuleImage`):
 *  a module stopped holds nothing through a view's groups past the first image after its stop, where
 *  they stayed until an image derived the directions again. */
export function letGoUnusedReads(view: CapsuleView) {
  letGoUnused(view.groups.lightmap)
  letGoUnused(view.groups.sky)
}

function letGoUnused(held: Kept) {
  if (!held.used) {
    held.over.length = 0
    held.group = undefined
  }
  held.used = false
}

/** No attachment: the upsample's pass between two images. */
const NO_ATTACHMENTS: readonly GPURenderPassColorAttachment[] = []

/** What the last pass of an image named let go — the device, the encoder, the view, the image, the
 *  sources (the sky light's read, the lightmap), the data, the light, the targets —: nothing of a
 *  session, nor of a module it read, held between two images (`endCapsuleImage`). */
export function letGoCapsulePass() {
  pass.device = pass.encoder = pass.view = pass.key = undefined as never
  pass.image = pass.sources = pass.data = pass.settings = undefined as never
  cameraWords.viewToWorld =
    cameraWords.preViewTranslation =
    cameraWords.scissor =
      undefined as never
  cameraWords.light = undefined
  upsampleWords.scissor = upsampleWords.viewport = upsampleWords.extent = undefined as never
  upsampleWords.grid = undefined as never
  UPSAMPLE_PASS.colorAttachments = NO_ATTACHMENTS
  shapeAsked.extent = NO_EXTENT
  shapeAsked.bent = undefined
}
/** No extent: the shape asked between two images. */
const NO_EXTENT: readonly [number, number] = [0, 0]

/** The pass of `job` over a view with room for its data (see `ensureView`), in the next slot of the image's passes; none where the pass
 *  cannot be drawn. */
function viewPass(
  state: CapsuleState,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  job: Pick<Pass, 'image' | 'sources' | 'data' | 'settings'>,
  key: CapsuleProgramKey,
  downsample: number,
  bent: readonly [number, number] | undefined,
) {
  const view = ensureView(state, device, job.image, job.data, downsample, bent)
  if (!view) return undefined
  pass.device = device
  pass.encoder = encoder
  pass.view = view
  pass.slot = state.slot
  pass.key = key
  pass.image = job.image
  pass.sources = job.sources
  pass.data = job.data
  pass.settings = job.settings
  slotOffsets(view, state.slot, pass.at)
  return pass
}

/** The view for a pass of `data`, with room for it (the room only grows); none, and the state says why, where the pass cannot be drawn. */
function ensureView(
  state: CapsuleState,
  device: GPUDevice,
  image: CapsuleImage,
  data: CapsuleData,
  downsample: number,
  bent: readonly [number, number] | undefined,
) {
  if (state.slot >= CAPSULE_SLOTS) {
    state.why = `more than ${CAPSULE_SLOTS} body shadow passes in an image`
    return undefined
  }
  const held = state.view?.shape
  const records = data.records ? data.records.length / LIGHT_DIRECTION_WORDS : 0
  shapeAsked.extent = image.extent
  shapeAsked.downsample = downsample
  shapeAsked.shapes = Math.max(held?.shapes ?? 0, capsuleRoom(data.count))
  shapeAsked.records = Math.max(held?.records ?? 0, capsuleRoom(records))
  shapeAsked.casters = Math.max(held?.casters ?? 0, capsuleRoom(data.casters?.length ?? 0))
  shapeAsked.bent = bent ?? held?.bent
  return ensureCapsuleView(state, device, shapeAsked)
}

/** The shape a pass asks, written in place (`ensureView`): a frame record, the extent of a closed
 *  session's image let go (`frameRecord`). */
const shapeAsked: CapsuleShape = frameRecord({
  extent: [0, 0],
  downsample: 1,
  shapes: 0,
  records: 0,
  casters: 0,
  bent: undefined,
})

/** Writes the pass's data into its windows of the view's buffers. */
function upload({ device, view, at, data }: Pass) {
  device.queue.writeBuffer(
    view.shapes,
    at.shapes,
    data.shapes.buffer,
    data.shapes.byteOffset,
    data.count * CAPSULE_SHAPE_FLOATS * 4,
  )
  if (data.records)
    device.queue.writeBuffer(
      view.lights,
      at.lights,
      data.records.buffer,
      data.records.byteOffset,
      data.records.byteLength,
    )
  if (data.casters)
    device.queue.writeBuffer(
      view.casters,
      at.casters,
      data.casters.buffer,
      data.casters.byteOffset,
      data.casters.byteLength,
    )
}

/** The group of the light directions' pass over the windows of `pass`'s slot, made at its first. */
function directionsGroup({ device, view, slot, at }: Pass, layout: GPUBindGroupLayout) {
  const held = keptAt(view.groups.directions, slot)
  return (held.group ??= device.createBindGroup({
    label: `${LABEL} light directions`,
    layout,
    entries: [
      {
        binding: L.params,
        resource: windowOf(
          view.directionParams,
          at.directionParams,
          LIGHT_DIRECTION_PARAM_FLOATS * 4,
        ),
      },
      { binding: L.input, resource: windowOf(view.lights, at.lights, view.window.lights) },
      {
        binding: L.output,
        resource: windowOf(view.derivedLights, at.lights, view.window.lights),
      },
    ],
  }))
}

/** The group of the sky light's harmonics `sky`, kept while they are the same. */
function skyGroup(
  view: CapsuleView,
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  sky: SkyLightReadSet,
) {
  const held = view.groups.sky
  held.used = true
  asked[0] = sky.harmonics
  asked[1] = sky.params
  return (
    keptGroup(held, 2) ??
    (held.group = device.createBindGroup({
      label: `${LABEL} sky`,
      layout,
      entries: skyLightDiffuseBindEntries(LIGHT_DIRECTION_SKY, sky),
    }))
  )
}

/** The light directions, derived on the GPU into the pass's window of the derived records, which the shadow pass then reads: from the baked light volume where the session has one, else from the sky light's harmonics. */
function deriveDirections(pass: Pass, programs: ReturnType<typeof capsulePrograms>) {
  const { device, encoder, view, at, data, sources, settings } = pass
  const { derive, records } = data
  const { sky } = sources
  if (!derive || !records || !sky) return false
  const lightmap = directionsLightmap(programs, sources)
  const stage = programs.directions(!!lightmap).get()
  if (!stage) return false
  const count = records.length / LIGHT_DIRECTION_WORDS
  writeLightDirectionParams(directionFloats, count, skyLightMode(derive.sky), settings)
  device.queue.writeBuffer(view.directionParams, at.directionParams, directionFloats)
  const layouts = programs.directionLayouts
  const compute = encoder.beginComputePass(DIRECTIONS_PASS)
  compute.setPipeline(stage)
  compute.setBindGroup(0, directionsGroup(pass, layouts[0]))
  compute.setBindGroup(1, lightmapGroupOf(view, device, layouts[1], programs, lightmap))
  compute.setBindGroup(2, skyGroup(view, device, layouts[2], sky))
  compute.dispatchWorkgroups(lightDirectionGroups(count))
  compute.end()
  return true
}

/** The shadow pass's group 0 over the pass's windows, kept by slot and program while the depth, the flags, where the directions were
 *  derived and the receiver are the same. */
function shadowGroup(
  pass: Pass,
  layout: GPUBindGroupLayout,
  derived: boolean,
  receiver: GPUTextureView | undefined,
) {
  const { view, slot, key, sources } = pass
  const held = keptAt(view.groups.shadow, slot * CAPSULE_KEY_COUNT + key.index)
  asked[0] = sources.depth
  asked[1] = sources.flags
  asked[2] = derived
  asked[3] = receiver
  return keptGroup(held, 4) ?? (held.group = makeShadowGroup(pass, layout, derived, receiver))
}

/** Makes the shadow pass's group 0 (`shadowGroup`). */
function makeShadowGroup(
  { device, view, at, key, sources, data }: Pass,
  layout: GPUBindGroupLayout,
  derived: boolean,
  receiver: GPUTextureView | undefined,
) {
  const bent = key.mode === 'skylight'
  const resources: Partial<Record<keyof typeof B, GPUBindingResource>> = {
    params: windowOf(view.params, at.params, BLOCK_BYTES.params),
    shapes: windowOf(view.shapes, at.shapes, view.window.shapes),
    flags: sources.flags,
  }
  if (data.records && (key.mode === 'indirect' || bent))
    resources.lightData = windowOf(
      derived ? view.derivedLights : view.lights,
      at.lights,
      view.window.lights,
    )
  if (key.casters) resources.casterIndices = windowOf(view.casters, at.casters, view.window.casters)
  if (bent) {
    resources.receiverBentNormal = receiver
    resources.bentNormal = view.bent?.view
  } else {
    resources.tileCounts = wholeBuffer(view.tileCounts)
    resources.factors = view.factors.view
  }
  return device.createBindGroup({
    label: `${LABEL} shadow`,
    layout,
    entries: [...namedEntries(B, resources), ...hizLevelZeroBindEntries(B.depth, sources.depth)],
  })
}

/** The fields' scene group of a pass that traces the casters, kept while the scene's resources are the same; none for a pass that traces none. */
function sceneGroup({ device, view, key, sources }: Pass, layout: GPUBindGroupLayout | undefined) {
  const objects = sources.objects
  if (!key.casters || !objects || !layout) return undefined
  const held = view.groups.scene
  asked[0] = objects.generation
  return (
    keptGroup(held, 1) ??
    (held.group = device.createBindGroup({
      label: `${LABEL} scene`,
      layout,
      entries: objects.bindEntries(0),
    }))
  )
}

/** A layer of the suns' mask (`r32float`, the visibility itself): the body shadow is taken into it by a composition, the minimum of what it holds
 *  and the shadow. */
export interface CapsuleSunOutput {
  readonly sunMask: GPUTextureView
  readonly layer: number
}

const isSunOutput = (output: CapsuleOutput | CapsuleSunOutput): output is CapsuleSunOutput =>
  'sunMask' in output

/** The upsample's words, written over for each pass (`writeUpsample`). */
const upsampleWords: { -readonly [K in keyof CapsuleUpsample]: CapsuleUpsample[K] } = frameRecord({
  scissor: [0, 0, 0, 0],
  viewport: [0, 0, 0, 0],
  extent: [0, 0],
  downsample: 1,
  grid: { width: 0, height: 0, tilesAcross: 0, tilesDown: 0 },
  attenuation: false,
  selfShadowIntensity: 0,
  layer: undefined,
  depth: [0, 0, 0],
})

/** The upsample parameters of a pass written to its slot of the view, over `scissor` drawn into `viewport` (`layer` the sun mask's, where
 *  one is composed into). */
function writeUpsample(
  { device, view, at, image, settings }: Pass,
  grid: CapsuleGrid,
  scissor: readonly [number, number, number, number],
  viewport: readonly [number, number, number, number],
  attenuation: boolean,
  layer?: number,
) {
  const u = upsampleWords
  u.scissor = scissor
  u.viewport = viewport
  u.extent = image.extent
  u.downsample = view.shape.downsample
  u.grid = grid
  u.attenuation = attenuation
  u.selfShadowIntensity = settings.capsuleIndirectSelfShadowingIntensity
  u.layer = layer
  capsuleDepthTerms(image, u.depth as [number, number, number])
  writeUpsampleParams(upsampleFloats, u)
  device.queue.writeBuffer(view.upsampleParams, at.upsampleParams, upsampleFloats)
}

/** The bindings the upsample and the composition share: the pass's slot of the parameters, the tiles' counts, the factors, the depth and the
 *  flags; made with a group alone. */
function upsampleEntries({ view, at, sources }: Pass): GPUBindGroupEntry[] {
  return [
    {
      binding: U.params,
      resource: windowOf(view.upsampleParams, at.upsampleParams, BLOCK_BYTES.upsampleParams),
    },
    { binding: U.tileCounts, resource: wholeBuffer(view.tileCounts) },
    { binding: U.factors, resource: view.factors.view },
    ...hizLevelZeroBindEntries(U.depth, sources.depth),
    { binding: U.flags, resource: sources.flags },
  ]
}

/** The composition of a pass into a layer of a sun's mask, over the pixels of the tiles that met a shape; its group kept by slot while the
 *  depth, the flags and the mask are the same. */
function compose(
  pass: Pass,
  programs: ReturnType<typeof capsulePrograms>,
  output: CapsuleSunOutput,
  grid: CapsuleGrid,
  scissor: readonly [number, number, number, number],
) {
  const { device, encoder, view, slot, image, sources } = pass
  const stage = programs.composeSun.get()
  if (!stage) return
  writeUpsample(pass, grid, scissor, viewOf(image), false, output.layer)
  const held = keptAt(view.groups.compose, slot)
  asked[0] = sources.depth
  asked[1] = sources.flags
  asked[2] = output.sunMask
  const group =
    keptGroup(held, 3) ??
    (held.group = device.createBindGroup({
      label: `${LABEL} compose`,
      layout: programs.composeLayout,
      entries: [...upsampleEntries(pass), { binding: U.sunMask, resource: output.sunMask }],
    }))
  const compute = encoder.beginComputePass(COMPOSE_PASS)
  compute.setPipeline(stage)
  compute.setBindGroup(0, group)
  compute.dispatchWorkgroups(ceilDiv(scissor[2], 8), ceilDiv(scissor[3], 8))
  compute.end()
}

/** The upsample's render pass, its attachments the output's (`upsample`). */
const UPSAMPLE_PASS: GPURenderPassDescriptor = frameRecord({
  label: `${LABEL} upsample`,
  colorAttachments: [] as readonly GPURenderPassColorAttachment[],
})

/** The upsample draw of a pass over the tiles that met a shape, over `scissor` drawn into `viewport`; its group kept by slot while the depth
 *  and the flags are the same. */
function upsample(
  pass: Pass,
  programs: ReturnType<typeof capsulePrograms>,
  output: CapsuleOutput,
  grid: CapsuleGrid,
  scissor: readonly [number, number, number, number],
  viewport: readonly [number, number, number, number],
  attenuation: boolean,
) {
  const { device, encoder, view, slot, sources } = pass
  const stage = programs.upsample(output.targets).get()
  if (!stage) return
  writeUpsample(pass, grid, scissor, viewport, attenuation)
  const held = keptAt(view.groups.upsample, slot)
  asked[0] = sources.depth
  asked[1] = sources.flags
  const group =
    keptGroup(held, 2) ??
    (held.group = device.createBindGroup({
      label: `${LABEL} upsample`,
      layout: programs.upsampleLayout,
      entries: upsampleEntries(pass),
    }))
  UPSAMPLE_PASS.colorAttachments = output.attachments
  const draw = encoder.beginRenderPass(UPSAMPLE_PASS)
  draw.setViewport(viewport[0], viewport[1], viewport[2], viewport[3], 0, 1)
  draw.setScissorRect(scissor[0], scissor[1], scissor[2], scissor[3])
  draw.setPipeline(stage)
  draw.setBindGroup(0, group)
  draw.draw(6, grid.tilesAcross * grid.tilesDown)
  draw.end()
}

/** The programs a pass needs, asked at once; whether all are compiled. */
function programsReady(
  programs: Pick<ReturnType<typeof capsulePrograms>, 'shadow' | 'upsample' | 'composeSun'>,
  key: CapsuleProgramKey,
  output: CapsuleOutput | CapsuleSunOutput | undefined,
) {
  const shadow = programs.shadow(key).stage.ask().ready
  if (!output) return shadow
  const drawn = isSunOutput(output)
    ? programs.composeSun.ask().ready
    : programs.upsample(output.targets).ask().ready
  return shadow && drawn
}

/** The programs of the light directions: one over the baked light volume, one over the sky light's harmonics alone. */
type DirectionPrograms = Pick<ReturnType<typeof capsulePrograms>, 'directions'>

/** @internal The baked light volume the light directions are derived from: the session's once the program over it is
 *  compiled, else none — the sky light's harmonics give them meanwhile (`directionsReady`). */
export const directionsLightmap = (programs: DirectionPrograms, sources: CapsuleSources) =>
  sources.lightmap && programs.directions(true).ready ? sources.lightmap : undefined

/** Whether a program derives the light directions over `sources`: the lightmap's where the session has one and it is
 *  compiled, else the sky light's. The lightmap's is asked while the session has not shown its first image, which waits
 *  for it — the sky light's not asked beside it —, started after it, no frame held, the view drawn again once it lands
 *  (`compiledOrSwapped`): a lightmap that arrives after the first image swaps in at that landing, told once, the
 *  directions derived from the sky light until then — the shadows never left undrawn while it compiles. The sky light's
 *  is asked the same way. */
function directionsReady(device: GPUDevice, programs: DirectionPrograms, sources: CapsuleSources) {
  const { gate } = sources
  if (sources.lightmap) {
    if (compiledOrSwapped(device, programs.directions(true), gate, CAUSE.programLanded)) return true
    if (!firstImageShown(device)) return false
  }
  return compiledOrSwapped(device, programs.directions(false), gate, CAUSE.programLanded)
}

/** @internal Whether the programs of an indirect pass are compiled: its own (`programsReady`) and, where its data derives
 *  the light directions, theirs (`directionsReady`), all asked in the same image — no compile waits for another's
 *  landing before it is asked. */
export function indirectProgramsReady(
  device: GPUDevice,
  programs: Pick<
    ReturnType<typeof capsulePrograms>,
    'shadow' | 'upsample' | 'composeSun' | 'directions'
  >,
  key: CapsuleProgramKey,
  output: CapsuleOutput | undefined,
  job: { readonly data: Pick<CapsuleData, 'derive'>; readonly sources: CapsuleSources },
) {
  const directions = !job.data.derive || directionsReady(device, programs, job.sources)
  return programsReady(programs, key, output) && directions
}

/** The pass's uniform, written over for each pass (`runCamera`). */
const cameraWords: { -readonly [K in keyof CapsulePass]: CapsulePass[K] } = frameRecord({
  clipToView: new Float64Array(16),
  viewToWorld: none,
  preViewTranslation: none,
  perspective: true,
  viewport: [0, 0, 0, 0],
  scissor: none,
  downsample: 1,
  maxOcclusionDistance: 0,
  shapeCount: 0,
  tilesAcross: 0,
  tilesDown: 0,
  fadeAngle: 0,
  casterCount: 0,
  depth: [0, 0, 0],
  selfShadowIntensity: 0,
  light: undefined,
})

/** The image's whole view, `[0, 0, width, height]`, written over (`viewOf`). */
const wholeView: [number, number, number, number] = [0, 0, 0, 0]
const viewOf = (image: CapsuleImage) => {
  wholeView[2] = image.view[0]
  wholeView[3] = image.view[1]
  return wholeView
}

function runCamera(
  pass: Pass,
  scissor: readonly [number, number, number, number],
  light: CapsuleLight | undefined,
  distance: number,
  downsample: number,
  tiles: CapsuleGrid,
) {
  const { image, settings, view, at, device, data } = pass
  const c = cameraWords
  capsuleClipToView(c.clipToView as Float64Array, image)
  c.viewToWorld = image.world
  c.preViewTranslation = image.preViewTranslation
  c.perspective = image.perspective
  const viewport = c.viewport as [number, number, number, number]
  viewport[2] = image.view[0]
  viewport[3] = image.view[1]
  c.scissor = scissor
  c.downsample = downsample
  c.maxOcclusionDistance = distance
  c.shapeCount = data.count
  c.tilesAcross = tiles.tilesAcross
  c.tilesDown = tiles.tilesDown
  c.fadeAngle = settings.bodyShadowFadeAngleFromVertical
  c.casterCount = data.casters?.length ?? 0
  capsuleDepthTerms(image, c.depth as [number, number, number])
  c.selfShadowIntensity = settings.capsuleIndirectSelfShadowingIntensity
  c.light = light
  writeCapsuleParams(paramFloats, c)
  device.queue.writeBuffer(view.params, at.params, paramFloats)
}

function dispatchShadow(
  pass: Pass,
  stage: GPUComputePipeline,
  group0: GPUBindGroup,
  group1: GPUBindGroup | undefined,
  grid: CapsuleGrid,
  clear: boolean,
) {
  const { encoder, view } = pass
  if (clear) encoder.clearBuffer(view.tileCounts)
  const compute = encoder.beginComputePass(SHADOW_PASS)
  compute.setPipeline(stage)
  compute.setBindGroup(0, group0)
  if (group1) compute.setBindGroup(1, group1)
  compute.dispatchWorkgroups(grid.tilesAcross, grid.tilesDown)
  compute.end()
}

/** The tiles of a pass, written over for each (`capsuleGrid`). */
const grid: CapsuleGrid = { width: 0, height: 0, tilesAcross: 0, tilesDown: 0 }
/** A pass's rectangle's size, written over for each. */
const sized: [number, number] = [0, 0]
const gridOf = (
  scissor: readonly [number, number, number, number],
  downsample: number,
  atLeastOne: boolean,
) => {
  sized[0] = scissor[2]
  sized[1] = scissor[3]
  return capsuleGrid(sized, downsample, atLeastOne, grid)
}

/**
 * ONE LIGHT'S BODY SHADOW (`encodeBodyDirectShadows`), after the light's shadow mask is drawn and before it is read: the shapes of the objects that
 * cast it, culled by tile and traced toward the light at a fraction of the image, then upsampled into `output` by the minimum
 * (`CAPSULE_BLENDS.attenuation`). Returns whether it was drawn; false where the settings are off, there is no shape, the programs are still
 * compiling or the budget refused the view. Nothing made once the view's groups stand.
 */
export function encodeBodyDirectShadows(
  state: CapsuleState,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  job: {
    image: CapsuleImage
    settings: BodyShadowSettings
    sources: CapsuleSources
    light: CapsuleLight
    data: CapsuleData
    output: CapsuleOutput | CapsuleSunOutput
    /** The light's rectangle in the image, first pixel and size; the whole view by default. */
    scissor?: readonly [number, number, number, number]
  },
) {
  const { image, settings, light, data, output } = job
  if (!capsuleDirectOn(settings) || data.count === 0) return false
  const programs = capsulePrograms(device)
  const key = light.directional ? CAPSULE_KEYS.directional : CAPSULE_KEYS.point
  if (!programsReady(programs, key, output)) return false
  const downsample = capsuleDownsample(settings.bodyShadowsFullResolution)
  const pass = viewPass(state, device, encoder, job, key, downsample, undefined)
  if (!pass) return false
  const scissor = job.scissor ?? viewOf(image)
  const tiles = gridOf(scissor, downsample, true)
  const program = programs.shadow(key)
  const stage = program.stage.get()
  if (!stage) return false
  state.slot++
  upload(pass)
  runCamera(pass, scissor, light, settings.bodyMaxDirectOcclusionDistance, downsample, tiles)
  dispatchShadow(
    pass,
    stage,
    shadowGroup(pass, program.layouts[0], false, undefined),
    undefined,
    tiles,
    true,
  )
  if (isSunOutput(output)) compose(pass, programs, output, tiles, scissor)
  else upsample(pass, programs, output, tiles, scissor, viewOf(image), true)
  return true
}

/** The indirect trace of a pass: its data uploaded, the directions derived where the data asks, the camera's terms run and the shapes traced
 *  (into `receiver`'s bent normal where one is given, the tile counts cleared before otherwise); false where the directions cannot be derived. */
function traceIndirect(
  pass: Pass,
  programs: ReturnType<typeof capsulePrograms>,
  layouts: readonly GPUBindGroupLayout[],
  stage: GPUComputePipeline,
  scissor: readonly [number, number, number, number],
  tiles: CapsuleGrid,
  downsample: number,
  receiver: GPUTextureView | undefined,
) {
  upload(pass)
  const derived = deriveDirections(pass, programs)
  if (pass.data.derive && !derived) return false
  runCamera(
    pass,
    scissor,
    undefined,
    pass.settings.bodyMaxIndirectOcclusionDistance,
    downsample,
    tiles,
  )
  dispatchShadow(
    pass,
    stage,
    shadowGroup(pass, layouts[0], derived, receiver),
    sceneGroup(pass, layouts[1]),
    tiles,
    !receiver,
  )
  return true
}

/**
 * THE INDIRECT BODY SHADOW (`encodeBodyIndirectShadows`): the shapes (and, over `sources.objects`, the meshes with a distance field)
 * of the objects that cast it, traced toward the direction of the place's light each carries, then multiplied into the scene's colour
 * and the ambient occlusion by `output` (`CAPSULE_BLENDS.modulate`). Where `data.derive` is set the directions are derived on the GPU first.
 */
export function encodeBodyIndirectShadows(
  state: CapsuleState,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  job: {
    image: CapsuleImage
    settings: BodyShadowSettings
    sources: CapsuleSources
    data: CapsuleData
    output: CapsuleOutput
  },
) {
  const { image, settings, sources, data, output } = job
  const casters = !!data.casters?.length && !!sources.objects && sources.objects.count > 0
  if (!capsuleIndirectOn(settings) || (data.count === 0 && !casters) || !data.records) return false
  if (data.derive && !sources.sky) return false
  const programs = capsulePrograms(device)
  const key = casters ? CAPSULE_KEYS.indirectCasters : CAPSULE_KEYS.indirect
  if (!indirectProgramsReady(device, programs, key, output, job)) return false
  const downsample = capsuleDownsample(settings.bodyShadowsFullResolution)
  const pass = viewPass(state, device, encoder, job, key, downsample, undefined)
  if (!pass) return false
  const program = programs.shadow(key)
  const stage = program.stage.get()
  if (!stage) return false
  const scissor = viewOf(image)
  const tiles = gridOf(scissor, downsample, false)
  if (tiles.tilesAcross === 0 || tiles.tilesDown === 0) return false
  state.slot++
  if (!traceIndirect(pass, programs, program.layouts, stage, scissor, tiles, downsample, undefined))
    return false
  upsample(pass, programs, output, tiles, scissor, scissor, false)
  return true
}

/**
 * THE BODY SHADOW OF THE MOVABLE SKY LIGHT (`encodeCapsuleSkyShadows`), applied to the bent normal the ambient occlusion computed: the shapes
 * darken `receiver` (a `rgba16float` texture of `size` pixels, `downsample` times smaller than the image) and the result is written to a texture
 * the view holds, returned for the occlusion's pipeline to continue with. None where nothing was drawn: the pipeline keeps `receiver`.
 */
export function encodeCapsuleSkyShadows(
  state: CapsuleState,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  job: {
    image: CapsuleImage
    settings: BodyShadowSettings
    sources: CapsuleSources
    data: CapsuleData
    receiver: GPUTextureView
    size: readonly [number, number]
    downsample: number
  },
) {
  const { image, settings, sources, data, receiver, size, downsample } = job
  if (!capsuleIndirectOn(settings) || data.count === 0 || !data.records) return undefined
  if (data.derive && !sources.sky) return undefined
  const programs = capsulePrograms(device)
  const key = CAPSULE_KEYS.skylight
  if (!indirectProgramsReady(device, programs, key, undefined, job)) return undefined
  const pass = viewPass(
    state,
    device,
    encoder,
    job,
    key,
    capsuleDownsample(settings.bodyShadowsFullResolution),
    size,
  )
  if (!pass?.view.bent) return undefined
  const program = programs.shadow(key)
  const stage = program.stage.get()
  if (!stage) return undefined
  const scissor = viewOf(image)
  const tiles = gridOf(scissor, downsample, false)
  state.slot++
  if (!traceIndirect(pass, programs, program.layouts, stage, scissor, tiles, downsample, receiver))
    return undefined
  return pass.view.bent.view
}
