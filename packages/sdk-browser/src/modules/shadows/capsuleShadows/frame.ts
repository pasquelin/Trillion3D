import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import {
  capsuleDirectOn,
  capsuleIndirectOn,
  type CapsuleShadowSettings,
} from '../../../../../sdk-core/src/contracts/capsuleShadowOptions.ts'
import { skyLightDiffuseBindEntries } from '../../sky/read/engine.ts'
import type { SkyLightReadSet } from '../../sky/read/engine.ts'
import { namedEntries, wholeBuffer } from '../../../gpu/core/computeBindings.ts'
import { hizLevelZeroBindEntries } from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import type { HizDepth } from '../../../visibility/hiz/gpu/types.ts'
import type { MeshFieldScene } from '../../../lighting/distanceField/meshFieldScene.ts'
import type { VolumetricLightmapGpu } from '../../bakedLight/engine.ts'
import {
  CAPSULE_BINDINGS as B,
  LIGHT_DIRECTION_BINDINGS as L,
  LIGHT_DIRECTION_SKY,
  LIGHT_DIRECTION_PARAM_FLOATS,
  UPSAMPLE_BINDINGS as U,
  UPSAMPLE_PARAM_FLOATS,
} from './layout.ts'
import {
  capsuleCamera,
  capsuleDepthTerms,
  capsuleDownsample,
  capsuleGrid,
  createCapsuleParams,
  lightDirectionGroups,
  skyLightMode,
  writeCapsuleParams,
  writeLightDirectionParams,
  writeUpsampleParams,
  type CapsuleLight,
} from './plan.ts'
import { capsulePrograms, type CapsuleProgramKey } from './pipelines.ts'
import {
  compiledOrSwapped,
  firstImageShown,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import {
  CAPSULE_SHAPE_FLOATS,
  LIGHT_DIRECTION_WORDS,
} from '../../../lighting/capsuleShadows/shapes.ts'
import {
  BLOCK_BYTES,
  CAPSULE_SLOTS,
  capsuleRoom,
  ensureCapsuleView,
  slotOffsets,
  windowOf,
  type CapsuleShape,
  type CapsuleView,
} from './view.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

const LABEL = 'Trillion3D capsule shadows'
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
    alpha: { operation: 'add', srcFactor: 'zero', dstFactor: 'one' },
  },
} as const satisfies Record<string, GPUBlendState>

/** What the host holds of a view's capsule shadows between images. */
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
  /** The volumetric lightmap, where the session has one: the light directions are derived from it on the GPU. */
  readonly lightmap?: VolumetricLightmapGpu
  /** The sky light's harmonics: the light directions are derived from them on the GPU where the lightmap gives none. */
  readonly sky?: SkyLightReadSet
  /** The frame's gate, told once the light directions' program the passes asked lands (`compiledOrSwapped`): a pass
   *  draws no capsule shadow until one is compiled, the lightmap's swapped in for the sky light's at its landing, no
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

/** The targets of the upsample: what it draws into and how it blends. */
interface CapsuleOutput {
  readonly targets: readonly GPUColorTargetState[]
  readonly attachments: readonly GPURenderPassColorAttachment[]
}

const paramFloats = createCapsuleParams()
const upsampleFloats = new Float32Array(UPSAMPLE_PARAM_FLOATS)
const directionFloats = new Float32Array(LIGHT_DIRECTION_PARAM_FLOATS)

/** A bind group kept on the view while what it names is the same. */
interface Kept {
  over: unknown[]
  group: GPUBindGroup
}

function kept(view: CapsuleView, key: string, over: unknown[], make: () => GPUBindGroup) {
  const held = view.groups.get(key) as Kept | undefined
  if (held && sameValues(held.over, over)) return held.group
  const group = make()
  view.groups.set(key, { over, group } satisfies Kept)
  return group
}

/**
 * @internal The light directions' group over the volumetric lightmap where the image reads one, else over none: one entry of the
 * view's groups, so the lightmap the baked light module's stop retired — its record holding the file's bytes — is let go by the next
 * image that derives the directions, never kept beside the group of none.
 */
export function lightmapGroupOf(
  view: CapsuleView,
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  programs: Pick<ReturnType<typeof capsulePrograms>, 'noLightmapLayout'>,
  lightmap: VolumetricLightmapGpu | undefined,
) {
  return kept(view, 'lightmap', lightmap ? [lightmap] : [], () =>
    device.createBindGroup(
      lightmap
        ? { label: `${LABEL} lightmap`, layout, entries: lightmap.entries(0) }
        : { label: `${LABEL} no lightmap`, layout: programs.noLightmapLayout, entries: [] },
    ),
  )
}

/** Everything one pass shares, worked out once. */
interface Pass {
  readonly device: GPUDevice
  readonly encoder: GPUCommandEncoder
  readonly view: CapsuleView
  readonly slot: number
  readonly key: CapsuleProgramKey
  readonly image: CapsuleImage
  readonly sources: CapsuleSources
  readonly data: CapsuleData
  readonly settings: CapsuleShadowSettings
}

/** The pass `job` draws into `view`, in the next slot of the image's passes. */
function passOf(
  state: CapsuleState,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  view: CapsuleView,
  key: CapsuleProgramKey,
  { image, sources, data, settings }: Pick<Pass, 'image' | 'sources' | 'data' | 'settings'>,
): Pass {
  return { device, encoder, view, slot: state.slot, key, image, sources, data, settings }
}

/** The pass of `job` over a view with room for its data (see `ensureView`); none where the pass cannot be drawn. */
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
  return view && passOf(state, device, encoder, view, key, job)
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
    state.why = `more than ${CAPSULE_SLOTS} capsule shadow passes in an image`
    return undefined
  }
  const held = state.view?.shape
  const records = data.records ? data.records.length / LIGHT_DIRECTION_WORDS : 0
  asked.extent = image.extent
  asked.downsample = downsample
  asked.shapes = Math.max(held?.shapes ?? 0, capsuleRoom(data.count))
  asked.records = Math.max(held?.records ?? 0, capsuleRoom(records))
  asked.casters = Math.max(held?.casters ?? 0, capsuleRoom(data.casters?.length ?? 0))
  asked.bent = bent ?? held?.bent
  return ensureCapsuleView(state, device, asked)
}

/** The shape a pass asks, written in place (`ensureView`): a frame record, the extent of a closed
 *  session's image let go (`frameRecord`). */
const asked: CapsuleShape = frameRecord({
  extent: [0, 0],
  downsample: 1,
  shapes: 0,
  records: 0,
  casters: 0,
  bent: undefined,
})

/** Writes the pass's data into its windows of the view's buffers. */
function upload(pass: Pass) {
  const { device, view, slot, data } = pass
  const at = slotOffsets(view, slot)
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

/** The light directions, derived on the GPU into the pass's window of the derived records, which the shadow pass then reads: from the volumetric
 *  lightmap where the session has one, else from the sky light's harmonics. */
function deriveDirections(pass: Pass, programs: ReturnType<typeof capsulePrograms>) {
  const { device, encoder, view, slot, data, sources, settings } = pass
  const { derive, records } = data
  const { sky } = sources
  if (!derive || !records || !sky) return false
  const lightmap = directionsLightmap(programs, sources)
  const stage = programs.directions(!!lightmap).get()
  if (!stage) return false
  const at = slotOffsets(view, slot)
  const count = records.length / LIGHT_DIRECTION_WORDS
  writeLightDirectionParams(directionFloats, count, skyLightMode(derive.sky), settings)
  device.queue.writeBuffer(view.directionParams, at.directionParams, directionFloats)
  const [paramsLayout, lightmapLayout, skyLayout] = programs.directionLayouts
  const group = kept(view, `directions ${slot}`, [], () =>
    device.createBindGroup({
      label: `${LABEL} light directions`,
      layout: paramsLayout,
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
    }),
  )
  const lightmapGroup = lightmapGroupOf(view, device, lightmapLayout, programs, lightmap)
  const skyGroup = kept(view, 'sky', [sky.harmonics, sky.params], () =>
    device.createBindGroup({
      label: `${LABEL} sky`,
      layout: skyLayout,
      entries: skyLightDiffuseBindEntries(LIGHT_DIRECTION_SKY, sky),
    }),
  )
  const compute = encoder.beginComputePass(DIRECTIONS_PASS)
  compute.setPipeline(stage)
  compute.setBindGroup(0, group)
  compute.setBindGroup(1, lightmapGroup)
  compute.setBindGroup(2, skyGroup)
  compute.dispatchWorkgroups(lightDirectionGroups(count))
  compute.end()
  return true
}

/** The bind groups of the shadow pass: group 0 over the pass's windows, and the fields' scene as group 1 where the casters are traced. */
function shadowGroups(
  pass: Pass,
  layouts: readonly GPUBindGroupLayout[],
  derived: boolean,
  receiver: GPUTextureView | undefined,
) {
  const { device, view, slot, key, sources, data } = pass
  const at = slotOffsets(view, slot)
  const bent = key.mode === 'skylight'
  const over = [sources.depth, sources.flags, derived, receiver, view]
  const group0 = kept(view, `shadow ${key.mode} ${key.casters} ${slot}`, over, () => {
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
    if (key.casters)
      resources.casterIndices = windowOf(view.casters, at.casters, view.window.casters)
    if (bent) {
      resources.receiverBentNormal = receiver
      resources.bentNormal = view.bent?.view
    } else {
      resources.tileCounts = wholeBuffer(view.tileCounts)
      resources.factors = view.factors.view
    }
    return device.createBindGroup({
      label: `${LABEL} shadow`,
      layout: layouts[0],
      entries: [...namedEntries(B, resources), ...hizLevelZeroBindEntries(B.depth, sources.depth)],
    })
  })
  if (!key.casters || !sources.objects) return [group0] as const
  const objects = sources.objects
  const group1 = kept(view, 'scene', [objects.generation], () =>
    device.createBindGroup({
      label: `${LABEL} scene`,
      layout: layouts[1],
      entries: objects.bindEntries(0),
    }),
  )
  return [group0, group1] as const
}

/** A layer of the suns' mask (`r32float`, the visibility itself): the capsule shadow is taken into it by a composition, the minimum of what it holds
 *  and the shadow. */
export interface CapsuleSunOutput {
  readonly sunMask: GPUTextureView
  readonly layer: number
}

const isSunOutput = (output: CapsuleOutput | CapsuleSunOutput): output is CapsuleSunOutput =>
  'sunMask' in output

/** The upsample parameters of a pass written to its slot of the view (`layer` the sun mask's, where one is composed into); the slot's offsets. */
function writeUpsample(
  pass: Pass,
  grid: ReturnType<typeof capsuleGrid>,
  rect: {
    scissor: readonly [number, number, number, number]
    viewport: readonly [number, number, number, number]
  },
  attenuation: boolean,
  layer?: number,
) {
  const { device, view, slot, image, settings } = pass
  const at = slotOffsets(view, slot)
  writeUpsampleParams(upsampleFloats, {
    ...rect,
    extent: image.extent,
    downsample: view.shape.downsample,
    grid,
    attenuation,
    selfShadowIntensity: settings.capsuleIndirectSelfShadowingIntensity,
    layer,
    depth: capsuleDepthTerms(image),
  })
  device.queue.writeBuffer(view.upsampleParams, at.upsampleParams, upsampleFloats)
  return at
}

/** The bindings the upsample and the composition share: the pass's slot of the parameters, the tiles' counts, the factors, the depth and the flags. */
function upsampleEntries(
  view: CapsuleView,
  at: ReturnType<typeof slotOffsets>,
  sources: CapsuleSources,
): GPUBindGroupEntry[] {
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

/** The composition of a pass into a layer of a sun's mask, over the pixels of the tiles that met a shape. */
function compose(
  pass: Pass,
  programs: ReturnType<typeof capsulePrograms>,
  output: CapsuleSunOutput,
  grid: ReturnType<typeof capsuleGrid>,
  scissor: readonly [number, number, number, number],
) {
  const { device, encoder, view, image, sources } = pass
  const stage = programs.composeSun.get()
  if (!stage) return
  const at = writeUpsample(
    pass,
    grid,
    { scissor, viewport: [0, 0, image.view[0], image.view[1]] },
    false,
    output.layer,
  )
  const group = device.createBindGroup({
    label: `${LABEL} compose`,
    layout: programs.composeLayout,
    entries: [
      ...upsampleEntries(view, at, sources),
      { binding: U.sunMask, resource: output.sunMask },
    ],
  })
  const compute = encoder.beginComputePass(COMPOSE_PASS)
  compute.setPipeline(stage)
  compute.setBindGroup(0, group)
  compute.dispatchWorkgroups(ceilDiv(scissor[2], 8), ceilDiv(scissor[3], 8))
  compute.end()
}

/** The upsample draw of a pass over the tiles that met a shape. */
function upsample(
  pass: Pass,
  programs: ReturnType<typeof capsulePrograms>,
  output: CapsuleOutput,
  grid: ReturnType<typeof capsuleGrid>,
  rect: {
    scissor: readonly [number, number, number, number]
    viewport: readonly [number, number, number, number]
  },
  attenuation: boolean,
) {
  const { device, encoder, view, slot, sources } = pass
  const stage = programs.upsample({ targets: output.targets }).get()
  if (!stage) return
  const at = writeUpsample(pass, grid, rect, attenuation)
  const group = kept(view, `upsample ${slot}`, [sources.depth, sources.flags, view], () =>
    device.createBindGroup({
      label: `${LABEL} upsample`,
      layout: programs.upsampleLayout,
      entries: upsampleEntries(view, at, sources),
    }),
  )
  const draw = encoder.beginRenderPass({
    label: `${LABEL} upsample`,
    colorAttachments: [...output.attachments],
  })
  const [x, y, width, height] = rect.viewport
  draw.setViewport(x, y, width, height, 0, 1)
  draw.setScissorRect(...rect.scissor)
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
  const drawn = !output
    ? []
    : isSunOutput(output)
      ? [programs.composeSun.ask()]
      : [programs.upsample({ targets: output.targets }).ask()]
  const wanted = [programs.shadow(key).stage.ask(), ...drawn]
  return wanted.every((pipeline) => pipeline.ready)
}

/** The programs of the light directions: one over the volumetric lightmap, one over the sky light's harmonics alone. */
type DirectionPrograms = Pick<ReturnType<typeof capsulePrograms>, 'directions'>

/** @internal The volumetric lightmap the light directions are derived from: the session's once the program over it is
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

function runCamera(
  pass: Pass,
  scissor: readonly [number, number, number, number],
  light: CapsuleLight | undefined,
  distance: number,
  downsample: number,
  tiles: { tilesAcross: number; tilesDown: number },
) {
  const { image, settings, view, slot, device, data } = pass
  const { clipToView, viewToWorld } = capsuleCamera(image)
  writeCapsuleParams(paramFloats, {
    clipToView,
    viewToWorld,
    preViewTranslation: image.preViewTranslation,
    perspective: image.perspective,
    viewport: [0, 0, image.view[0], image.view[1]],
    scissor,
    downsample,
    maxOcclusionDistance: distance,
    shapeCount: data.count,
    tilesAcross: tiles.tilesAcross,
    tilesDown: tiles.tilesDown,
    fadeAngle: settings.capsuleShadowFadeAngleFromVertical,
    casterCount: data.casters?.length ?? 0,
    depth: capsuleDepthTerms(image),
    selfShadowIntensity: settings.capsuleIndirectSelfShadowingIntensity,
    ...(light && { light }),
  })
  device.queue.writeBuffer(view.params, slotOffsets(view, slot).params, paramFloats)
}

function dispatchShadow(
  pass: Pass,
  stage: GPUComputePipeline,
  groups: readonly GPUBindGroup[],
  grid: { tilesAcross: number; tilesDown: number },
  clear: boolean,
) {
  const { encoder, view } = pass
  if (clear) encoder.clearBuffer(view.tileCounts)
  const compute = encoder.beginComputePass(SHADOW_PASS)
  compute.setPipeline(stage)
  groups.forEach((group, at) => compute.setBindGroup(at, group))
  compute.dispatchWorkgroups(grid.tilesAcross, grid.tilesDown)
  compute.end()
}

/**
 * ONE LIGHT'S CAPSULE SHADOW (`encodeCapsuleDirectShadows`), after the light's shadow mask is drawn and before it is read: the shapes of the objects that
 * cast it, culled by tile and traced toward the light at a fraction of the image, then upsampled into `output` by the minimum
 * (`CAPSULE_BLENDS.attenuation`). Returns whether it was drawn; false where the settings are off, there is no shape, the programs are still
 * compiling or the budget refused the view.
 */
export function encodeCapsuleDirectShadows(
  state: CapsuleState,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  job: {
    image: CapsuleImage
    settings: CapsuleShadowSettings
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
  const key: CapsuleProgramKey = {
    mode: light.directional ? 'directional' : 'point',
    casters: false,
  }
  if (!programsReady(programs, key, output)) return false
  const downsample = capsuleDownsample(settings.capsuleShadowsFullResolution)
  const pass = viewPass(state, device, encoder, job, key, downsample, undefined)
  if (!pass) return false
  const scissor = job.scissor ?? [0, 0, image.view[0], image.view[1]]
  const grid = capsuleGrid([scissor[2], scissor[3]], downsample, true)
  const program = programs.shadow(key)
  const stage = program.stage.get()
  if (!stage) return false
  state.slot++
  upload(pass)
  runCamera(pass, scissor, light, settings.capsuleMaxDirectOcclusionDistance, downsample, grid)
  dispatchShadow(pass, stage, shadowGroups(pass, program.layouts, false, undefined), grid, true)
  if (isSunOutput(output)) compose(pass, programs, output, grid, scissor)
  else
    upsample(
      pass,
      programs,
      output,
      grid,
      { scissor, viewport: [0, 0, image.view[0], image.view[1]] },
      true,
    )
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
  grid: ReturnType<typeof capsuleGrid>,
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
    pass.settings.capsuleMaxIndirectOcclusionDistance,
    downsample,
    grid,
  )
  dispatchShadow(pass, stage, shadowGroups(pass, layouts, derived, receiver), grid, !receiver)
  return true
}

/**
 * THE INDIRECT CAPSULE SHADOW (`encodeCapsuleIndirectShadows`): the shapes (and, over `sources.objects`, the meshes with a distance field)
 * of the objects that cast it, traced toward the direction of the place's light each carries, then multiplied into the scene's colour
 * and the ambient occlusion by `output` (`CAPSULE_BLENDS.modulate`). Where `data.derive` is set the directions are derived on the GPU first.
 */
export function encodeCapsuleIndirectShadows(
  state: CapsuleState,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  job: {
    image: CapsuleImage
    settings: CapsuleShadowSettings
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
  const key: CapsuleProgramKey = { mode: 'indirect', casters }
  if (!indirectProgramsReady(device, programs, key, output, job)) return false
  const downsample = capsuleDownsample(settings.capsuleShadowsFullResolution)
  const pass = viewPass(state, device, encoder, job, key, downsample, undefined)
  if (!pass) return false
  const program = programs.shadow(key)
  const stage = program.stage.get()
  if (!stage) return false
  const scissor = [0, 0, image.view[0], image.view[1]] as const
  const grid = capsuleGrid([scissor[2], scissor[3]], downsample, false)
  if (grid.tilesAcross === 0 || grid.tilesDown === 0) return false
  state.slot++
  if (!traceIndirect(pass, programs, program.layouts, stage, scissor, grid, downsample, undefined))
    return false
  upsample(pass, programs, output, grid, { scissor, viewport: scissor }, false)
  return true
}

/**
 * THE CAPSULE SHADOW OF THE MOVABLE SKY LIGHT (`encodeCapsuleSkyShadows`), applied to the bent normal the ambient occlusion computed: the shapes
 * darken `receiver` (a `rgba16float` texture of `size` pixels, `downsample` times smaller than the image) and the result is written to a texture
 * the view holds, returned for the occlusion's pipeline to continue with. None where nothing was drawn: the pipeline keeps `receiver`.
 */
export function encodeCapsuleSkyShadows(
  state: CapsuleState,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  job: {
    image: CapsuleImage
    settings: CapsuleShadowSettings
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
  const key: CapsuleProgramKey = { mode: 'skylight', casters: false }
  if (!indirectProgramsReady(device, programs, key, undefined, job)) return undefined
  const pass = viewPass(
    state,
    device,
    encoder,
    job,
    key,
    capsuleDownsample(settings.capsuleShadowsFullResolution),
    size,
  )
  if (!pass?.view.bent) return undefined
  const program = programs.shadow(key)
  const stage = program.stage.get()
  if (!stage) return undefined
  const scissor = [0, 0, image.view[0], image.view[1]] as const
  const grid = capsuleGrid([scissor[2], scissor[3]], downsample, false)
  state.slot++
  if (!traceIndirect(pass, programs, program.layouts, stage, scissor, grid, downsample, receiver))
    return undefined
  return pass.view.bent.view
}
