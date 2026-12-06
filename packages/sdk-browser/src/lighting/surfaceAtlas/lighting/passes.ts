import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { dispatchRows, WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import {
  DAG_READ_TABLE_COUNT,
  dagReadGroupEntries,
  dagReadResourcesAt,
  type DagReadTables,
} from '../../../geometry/dag/shader/bindings.ts'
import { skyLightReadBindEntries } from '../../../modules/sky/read/engine.ts'
import { cloudShadowBindEntries } from '../../atmosphere/cloudShadowRead.ts'
import type { SceneTrace } from '../../rays/sceneTrace/sceneTraceResources.ts'
import {
  sceneTraceGroupEntries,
  sceneTraceGroupResources,
} from '../../rays/sceneTrace/sceneTraceGroup.ts'
import type { SurfaceHitResources } from '../hitWgsl.ts'
import type { SurfaceAtlases } from '../atlases.ts'
import { COMBINE_BINDINGS } from './combineWgsl.ts'
import { CONTEXT_PAGE_ARGS_BINDING, CONTEXT_TRACES_BINDING } from './contextWgsl.ts'
import { CONTEXT_FEEDBACK_BINDING } from './pagePriorityWgsl.ts'
import { SPLICE_CONTEXT_BINDING } from './spliceWgsl.ts'
import { CULL_BINDINGS, CULL_ENTRY } from './cullWgsl.ts'
import { DIRECT_BINDINGS, DIRECT_ENTRY } from './directWgsl.ts'
import { FIELD_SHADOW_FIRST, FIELD_SHADOW_MESH_ENTRY } from './fieldShadowWgsl.ts'
import type {
  fieldShadowKernels,
  fieldShadowMeshKernel,
  fixedKernels,
  ShapedKernels,
  tracedRadiosityKernels,
  tracedShadowKernels,
} from './kernels.ts'
import type { Kernel } from '../kernel.ts'
import type { MeshShadow } from './meshShadow.ts'
import { listsBindGroup } from './meshShadowStore.ts'
import type { StandalonePrepared } from './standaloneMask.ts'
import { STANDALONE_MASK_GIVEN_BINDING } from './standaloneMaskWgsl.ts'
import { LIGHTING_CONTEXTS } from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import {
  BATCHABLE_LIGHT_TYPES,
  CONTEXT_ARGS,
  CONTEXT_AT,
  LIGHT_TILE_ARGS,
  LIGHT_TILE_ARGS_WORDS,
  PAGE_ARGS_SLOT_WORDS,
} from './layout.ts'
import {
  LIGHT_TILE_COMPACT_BINDINGS,
  LIGHT_TILE_COMPACT_ENTRY,
  LIGHT_TILE_COUNTS_BINDINGS,
} from './lightTilesWgsl.ts'
import { lightProfileBindEntries } from '../../lightProfile/profileBindings.ts'
import type { LightingInputs } from './surfaceLighting.ts'
import { RADIOSITY_BUILD_BINDINGS } from './radiosityBuildWgsl.ts'
import { RADIOSITY_FILTER_BINDINGS } from './radiosityFilterWgsl.ts'
import {
  RADIOSITY_INTEGRATE_BINDINGS,
  RADIOSITY_INTEGRATE_ENTRY,
} from './radiosityIntegrateWgsl.ts'
import {
  RADIOSITY_TRACE_BINDINGS,
  RADIOSITY_TRACE_ENTRY,
  RADIOSITY_TRACED_BINDINGS,
  RADIOSITY_TRACED_SCENE,
} from './radiosityTraceWgsl.ts'
import {
  SHADOW_MASK_BINDINGS,
  SHADOW_MASK_CLOUD_SHADOW,
  SHADOW_MASK_LIGHT_PROFILE,
  SHADOW_MASK_STANDALONE_ENTRY,
  SHADOW_MASK_TYPE_SLOTS,
} from './shadowMaskWgsl.ts'
import {
  SHADOW_ARGS_BINDINGS,
  SHADOW_ARGS_ENTRY,
  SHADOW_TRACE_BINDINGS,
  SHADOW_TRACE_ENTRY,
  SHADOW_TRACE_SCENE,
} from './shadowTraceWgsl.ts'
import {
  STOCHASTIC_COMPACT_BINDINGS,
  STOCHASTIC_COMPACT_ENTRY,
  STOCHASTIC_GENERATE_BINDINGS,
  STOCHASTIC_GENERATE_ENTRY,
  STOCHASTIC_GENERATE_LIGHT_PROFILE,
  STOCHASTIC_SHADE_BINDINGS,
  STOCHASTIC_SHADE_ENTRY,
  STOCHASTIC_TEMPORAL_BINDINGS,
  STOCHASTIC_TEMPORAL_ENTRY,
} from './stochasticWgsl.ts'
import type { stochasticKernels } from './kernels.ts'
import type {
  LightingResources,
  LightSlots,
  StochasticBuffers,
  TracedShadowBuffers,
} from './resources.ts'
import { TILE_DEPTH_RANGE_BINDINGS, TILE_DEPTH_RANGE_ENTRY } from './tileDepthRangeWgsl.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/**
 * THE DISPATCHES OF AN IMAGE'S LIGHTING, each with the bind group of its program over what the image holds (`Encoding`): the
 * update context, the direct light (the light tiles of its tiles, made and compacted by slot; its shadows traced, where the image
 * has the scene trace: the masks, the arguments and the trace come between its lights and its light) and the radiosity, in the
 * order `surfaceLighting.ts` says. A program's group is made again
 * only where a resource it names moved (`Kernel.group`); the dispatches that follow a list the GPU made read their sizes
 * from its header (`CONTEXT_ARGS`) or, those over the light tiles, from the arguments of the light slots (`LIGHT_TILE_ARGS`).
 * What each group names is a list the module holds, written in place at each image (`named`), and its entries a function
 * made once, which reads the image's encoding (`encoding`) where the kernel makes the group again: an image that moves none
 * allocates nothing.
 */

/** What rays are cast through the scene's triangles with in an image: the programs, the scene trace (its resources, which the
 *  image wrote the parameters of) and the cut's tables it is cast through. */
export interface TracedScene<K = ReturnType<typeof tracedRadiosityKernels>> {
  readonly kernels: K
  readonly sceneTrace: SceneTrace
  readonly views: DagReadTables
}

/** What the direct light's shadows are traced with in an image: their programs over the scene, and the buffers of their
 *  masks and traces. */
export interface TracedShadows extends TracedScene<ReturnType<typeof tracedShadowKernels>> {
  readonly buffers: TracedShadowBuffers
}

/** What the direct light's shadows are traced with in an image whose scene is not traced through its triangles: the masks' programs and the pass through the
 *  world field, the buffers of the masks and traces, and, where the meshes' fields are listed for the suns, the pass through those and their lists. */
export interface FieldShadows {
  readonly kernels: ReturnType<typeof fieldShadowKernels>
  /** The masks, and the buffer the masks' program lists no trace in (a stand-in: the distance fields' pass walks the light tiles). */
  readonly buffers: { readonly masks: GPUBuffer; readonly traces: GPUBuffer }
  readonly mesh?: {
    readonly lists: MeshShadow
    readonly kernel: ReturnType<typeof fieldShadowMeshKernel>
  }
}

/** Everything the passes of one image read. */
export interface Encoding {
  readonly pass: GPUComputePassEncoder
  readonly resources: LightingResources
  /** The counters of the light tiles each slot holds, the arguments of the dispatches over them, and the slots they are made for. */
  readonly lightSlots: LightSlots
  readonly slots: number
  readonly atlases: SurfaceAtlases
  readonly tables: GPUBuffer
  readonly inputs: LightingInputs
  readonly hit: SurfaceHitResources
  readonly noise: GPUTextureView
  readonly fixed: ReturnType<typeof fixedKernels>
  readonly shaped: ShapedKernels
  /** The workgroups a dispatch in rows is cut at, the pages of the cache and the capacity of the indirect list in tiles. */
  readonly width: number
  readonly pages: number
  readonly indirectTiles: number
  /** Whether the radiosity's rays are filtered. */
  readonly filtered: boolean
  /** Whether the lights of a tile are culled to its depth range (`surfaceAtlasDirectLightingCullToTileDepthRange`). */
  readonly cullToTileDepthRange: boolean
  /** The traced shadows of the direct light, their rays cast through the scene's triangles. */
  readonly traced?: TracedShadows
  /** The shadows of the direct light traced through the distance fields; none where `traced` is. */
  readonly field?: FieldShadows
  /** The stochastic direct light (`stochasticWgsl.ts`), where it is asked for and the shadows are traced: its programs, its memory and the half of its history this image reads. */
  readonly stochastic?: {
    readonly kernels: ReturnType<typeof stochasticKernels>
    readonly buffers: StochasticBuffers
    readonly read: 0 | 1
    /** Whether the light is blended over the images (`surfaceAtlasDirectLightingStochasticTemporal`). */
    readonly temporal: boolean
  }
  /** The scene the radiosity's rays are cast through; none, they are marched through the world field. */
  readonly scene?: TracedScene
  /** The light patterns the atlas holds no slot of: the dispatches of the masks of their lights and the bits the cull marks their lights by. */
  readonly standalone: StandalonePrepared
}

/** The buffers of the masks and traces of the image's shadows, whatever they are traced through. */
const shadowBuffers = (e: Encoding) => (e.traced ?? e.field)?.buffers

const buffer = (binding: number, resource: GPUBuffer) => ({
  binding,
  resource: { buffer: resource },
})
const view = (binding: number, resource: GPUTextureView) => ({ binding, resource })

/** The encoding of the passes being encoded, written as an image's passes begin (`contextPasses`, `directPasses`,
 *  `shadowPasses`, `radiosityPasses`): what a group's entries are made of where its kernel finds a resource it names moved
 *  (`Kernel.group`). Each group's entries are a function made once that reads it, where each image made a closure over its
 *  own, and a context for it. Let go once the image's passes are encoded (`endLightingPasses`). */
const encoding = frameRecord({ e: undefined as Encoding | undefined })

/** The image's passes encoded: the encoding they read is let go — the whole image's, its scene trace and the trace's
 *  file through it, its light patterns apart, its resources —, which the module kept past a trace released, a light
 *  pattern removed or the lighting disposed while the session ran, until the next image lit. */
export function endLightingPasses() {
  encoding.e = undefined
}

/** The encoding the passes being encoded read (`encoding`). */
const encoded = () => encoding.e!

/** The list of what a group names, `length` long, written in place at each image: its kernel copies it as it is asked. */
const slots = (length: number): unknown[] => Array.from({ length }, () => undefined)

/** The traces' buffer the context binds: the image's shadows', the stand-in where they have none. */
const tracesOf = (e: Encoding) => shadowBuffers(e)?.traces ?? e.resources.standIn

/** The rays' feedback the context binds, the stand-in where the image writes none. */
const feedbackOf = (e: Encoding) => e.inputs.feedback ?? e.resources.feedbackStandIn

function dispatch(e: Encoding, pipeline: GPUComputePipeline, group: GPUBindGroup, threads: number) {
  e.pass.setPipeline(pipeline)
  e.pass.setBindGroup(0, group)
  dispatchRows(e.pass, Math.max(1, ceilDiv(threads, WORKGROUP_THREADS)), 1, e.width)
}

/** A dispatch of one workgroup. */
function single(e: Encoding, pipeline: GPUComputePipeline, group: GPUBindGroup) {
  e.pass.setPipeline(pipeline)
  e.pass.setBindGroup(0, group)
  e.pass.dispatchWorkgroups(1)
}

/** Binds `pipeline`, `group` first, then `later` in group 1 where given. No offsets are no argument: the browser's optimised
 *  call takes an absent sequence badly once the function is hot. */
function bindAll(
  e: Encoding,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  later: GPUBindGroup | undefined,
) {
  e.pass.setPipeline(pipeline)
  e.pass.setBindGroup(0, group)
  if (later) e.pass.setBindGroup(1, later)
}

/** A dispatch whose groups the context's header names in `slot`; `later` is the bind group after the first. */
function fromContext(
  e: Encoding,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  slot: number,
  later?: GPUBindGroup,
) {
  bindAll(e, pipeline, group, later)
  e.pass.dispatchWorkgroupsIndirect(e.resources.context, (CONTEXT_AT.args + 4 * slot) * 4)
}

/** A dispatch whose groups the light tiles' arguments name at `entry` (`LIGHT_TILE_ARGS`); `later` is the bind group after the first. */
function fromLightTiles(
  e: Encoding,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  entry: number,
  later?: GPUBindGroup,
) {
  bindAll(e, pipeline, group, later)
  e.pass.dispatchWorkgroupsIndirect(e.lightSlots.args, entry * LIGHT_TILE_ARGS_WORDS * 4)
}

/** The names of the scene trace's resources: the kernel copies them as it is asked, so one list serves every group. */
const sceneNames: unknown[] = frameRecord([])

/** The scene trace a group of it is asked for and the binding its entries begin at, written as it is asked and the
 *  trace let go once it is answered (`sceneGroup`). */
const sceneAsked = frameRecord({ trace: undefined as SceneTrace | undefined, first: 0 })

const sceneEntries = () => sceneTraceGroupEntries(sceneAsked.trace!, sceneAsked.first)

/** The bind group of the scene trace's resources, in the group `where` of `kernel`. */
function sceneGroup(
  kernel: Pick<Kernel<string>, 'group'>,
  sceneTrace: SceneTrace,
  where: { readonly group: number; readonly first: number },
) {
  sceneAsked.trace = sceneTrace
  sceneAsked.first = where.first
  const group = kernel.group(
    sceneTraceGroupResources(sceneTrace, sceneNames),
    sceneEntries,
    where.group,
  )
  // The entries are read as the group is made, within the call: the trace and its file are not the module's to keep.
  sceneAsked.trace = undefined
  return group
}

/** The splices of the context's pages into the tiles of each update, by the arguments of each. */
const SPLICES = [
  { entry: 'spliceDirect', update: LIGHTING_CONTEXTS.direct },
  { entry: 'spliceIndirect', update: LIGHTING_CONTEXTS.indirect },
] as const

const CONTEXT_NAMES = frameRecord(slots(6))
const contextEntries = () => {
  const e = encoded()
  const { params, context, pageArgs } = e.resources
  return [
    buffer(0, params),
    buffer(1, e.tables),
    buffer(2, context),
    buffer(CONTEXT_TRACES_BINDING, tracesOf(e)),
    buffer(CONTEXT_FEEDBACK_BINDING, feedbackOf(e)),
    buffer(CONTEXT_PAGE_ARGS_BINDING, pageArgs),
  ]
}

const SPLICE_NAMES = frameRecord(slots(3))
const spliceEntries = () => {
  const e = encoded()
  const { params, context } = e.resources
  return [buffer(0, params), buffer(1, e.tables), buffer(SPLICE_CONTEXT_BINDING, context)]
}

/** The tiles of the updates this image lights, chosen. */
export function contextPasses(e: Encoding) {
  encoding.e = e
  const { params, context, pageArgs } = e.resources
  const kernel = e.fixed.context
  const names = CONTEXT_NAMES
  names[0] = params
  names[1] = e.tables
  names[2] = context
  names[3] = tracesOf(e)
  names[4] = feedbackOf(e)
  names[5] = pageArgs
  const group = kernel.group(names, contextEntries)
  const splice = e.fixed.splice
  const spliced = SPLICE_NAMES
  spliced[0] = params
  spliced[1] = e.tables
  spliced[2] = context
  const splicing = splice.group(spliced, spliceEntries)
  single(e, kernel.pipeline('contextClear'), group)
  dispatch(e, kernel.pipeline('contextHistogram'), group, e.pages)
  single(e, kernel.pipeline('contextSelect'), group)
  // The cut among the pages of the bucket the budget ends in, by index (`contextCut`).
  single(e, kernel.pipeline('contextCut'), group)
  dispatch(e, kernel.pipeline('contextList'), group, e.pages)
  single(e, kernel.pipeline('contextPageArgs'), group)
  for (let k = 0; k < SPLICES.length; k++) {
    const { entry, update } = SPLICES[k]
    e.pass.setPipeline(splice.pipeline(entry))
    e.pass.setBindGroup(0, splicing)
    e.pass.dispatchWorkgroupsIndirect(pageArgs, update * PAGE_ARGS_SLOT_WORDS * 4)
  }
  single(e, kernel.pipeline('contextArgs'), group)
}

/** The masks' buffer, the stand-in where the image's shadows have none. */
const masksOf = (e: Encoding) => shadowBuffers(e)?.masks ?? e.resources.standIn

/** The dispatches over the light tiles that make the masks and, in the same order and by the same arguments, settle them through the distance fields: the lights together, then each batchable type. */
const MASK_DISPATCHES = [
  { mask: 'shadowMaskLights', field: 'fieldShadowLights', args: LIGHT_TILE_ARGS.lights },
  {
    mask: 'shadowMaskPoint',
    field: 'fieldShadowPoint',
    args: LIGHT_TILE_ARGS.slots + SHADOW_MASK_TYPE_SLOTS.shadowMaskPoint,
  },
  {
    mask: 'shadowMaskSpot',
    field: 'fieldShadowSpot',
    args: LIGHT_TILE_ARGS.slots + SHADOW_MASK_TYPE_SLOTS.shadowMaskSpot,
  },
  {
    mask: 'shadowMaskRect',
    field: 'fieldShadowRect',
    args: LIGHT_TILE_ARGS.slots + SHADOW_MASK_TYPE_SLOTS.shadowMaskRect,
  },
] as const

/** What the masks and the traces' arguments are made with, whatever the traces are answered through: the programs of the masks and of the arguments, and the buffers. */
interface ShadowSet {
  readonly kernels: Pick<ReturnType<typeof tracedShadowKernels>, 'shadowMask'>
  readonly buffers: { readonly masks: GPUBuffer; readonly traces: GPUBuffer }
}

/** A light apart from the atlas whose mask is being made (`standaloneMaskPasses`): what its block's entries read, let
 *  go once its group is answered. */
const standaloneAsked = frameRecord({
  pass: undefined as StandalonePrepared['passes'][number] | undefined,
})

/** What the group 1 of a light apart from the atlas names: the block of the lights, then its maps' resources. */
const GIVEN_NAMES: unknown[] = frameRecord([undefined])

const givenEntries = () => {
  const { bytes, maps } = standaloneAsked.pass!
  return [
    {
      binding: STANDALONE_MASK_GIVEN_BINDING,
      resource: { buffer: encoded().standalone.given!, size: bytes },
    },
    ...maps,
  ]
}

/** The dynamic offset of a light's block, written in place: the pass copies it as it is given it. */
const givenOffsets = [0]

/** The masks of the lights whose function the atlas holds no slot of, made by the program of each light's material over the tiles of the light's slot: the
 *  mask's bindings of the image in group 0 (`names`, `entries`), the light's block and the maps, at the light's offset, in group 1. */
function standaloneMaskPasses(
  e: Encoding,
  names: readonly unknown[],
  entries: () => GPUBindGroupEntry[],
) {
  const { passes, given } = e.standalone
  for (let k = 0; k < passes.length; k++) {
    const pass = passes[k]
    const { kernel, slot, offset, maps } = pass
    const masking = kernel.group(names, entries)
    standaloneAsked.pass = pass
    const block = GIVEN_NAMES
    block.length = maps.length + 1
    block[0] = given
    for (let m = 0; m < maps.length; m++) {
      const { resource } = maps[m]
      block[m + 1] = 'buffer' in resource ? resource.buffer : resource
    }
    const lightGroup = kernel.group(block, givenEntries, 1)
    standaloneAsked.pass = undefined
    givenOffsets[0] = offset
    e.pass.setPipeline(kernel.pipeline(SHADOW_MASK_STANDALONE_ENTRY))
    e.pass.setBindGroup(0, masking)
    e.pass.setBindGroup(1, lightGroup, givenOffsets)
    e.pass.dispatchWorkgroupsIndirect(
      e.lightSlots.args,
      (LIGHT_TILE_ARGS.slots + BATCHABLE_LIGHT_TYPES + slot) * LIGHT_TILE_ARGS_WORDS * 4,
    )
  }
}

const MASK_NAMES = frameRecord(slots(18))
const maskEntries = () => {
  const e = encoded()
  const { params, compactedLightTiles } = e.resources
  const { counts } = e.lightSlots
  const { physical, factors } = e.atlases
  const { masks, traces } = shadowBuffers(e)!
  const { cloudShadow, lights, lightPattern, lightProfile } = e.inputs
  const M = SHADOW_MASK_BINDINGS
  return [
    buffer(0, params),
    buffer(M.tables, e.tables),
    buffer(M.counts, counts),
    view(M.depth, physical.depth),
    view(M.normal, physical.normal),
    buffer(M.lightTiles, compactedLightTiles),
    buffer(M.masks, masks),
    buffer(M.lights, lights),
    view(M.lightPattern, lightPattern),
    ...cloudShadowBindEntries(SHADOW_MASK_CLOUD_SHADOW, cloudShadow),
    buffer(M.factors, factors),
    buffer(M.traces, traces),
    ...lightProfileBindEntries(SHADOW_MASK_LIGHT_PROFILE, lightProfile),
  ]
}

/** The shadow masks of the light tiles, which list the traces they need: those of the slots of the lights together, then of the point lights', the spots'
 *  and the rectangles' slots, each by the arguments of its own, after the masks of the lights whose function the atlas holds no slot of, made by the program of their
 *  material and listing their traces the same way. */
function shadowMaskPass(e: Encoding, { kernels, buffers }: ShadowSet) {
  const { params, compactedLightTiles } = e.resources
  const { physical, factors } = e.atlases
  const { cloudShadow, lightProfile } = e.inputs
  const names = MASK_NAMES
  names[0] = params
  names[1] = e.tables
  names[2] = e.lightSlots.counts
  names[3] = physical.depth
  names[4] = physical.normal
  names[5] = compactedLightTiles
  names[6] = buffers.masks
  names[7] = e.inputs.lights
  names[8] = e.inputs.lightPattern
  names[9] = cloudShadow.block
  names[10] = cloudShadow.maps[0]
  names[11] = cloudShadow.maps[1]
  names[12] = cloudShadow.sampler
  names[13] = factors
  names[14] = buffers.traces
  names[15] = lightProfile.view
  names[16] = lightProfile.sampler
  names[17] = lightProfile.rectView
  const masking = kernels.shadowMask.group(names, maskEntries)
  // The lights whose function the atlas holds no slot of come first.
  standaloneMaskPasses(e, names, maskEntries)
  for (let k = 0; k < MASK_DISPATCHES.length; k++) {
    const { mask, args } = MASK_DISPATCHES[k]
    fromLightTiles(e, kernels.shadowMask.pipeline(mask), masking, args)
  }
}

const ARGS_NAMES = frameRecord(slots(4))
const argsEntries = () => {
  const e = encoded()
  const { params, context } = e.resources
  const A = SHADOW_ARGS_BINDINGS
  return [
    buffer(0, params),
    buffer(A.tables, e.tables),
    buffer(A.context, context),
    buffer(A.traces, e.traced!.buffers.traces),
  ]
}

/** The arguments of the traces the masks listed. */
function shadowArgsPass(e: Encoding, { kernels, buffers }: TracedShadows) {
  const names = ARGS_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = buffers.traces
  const args = kernels.shadowArgs.group(names, argsEntries)
  single(e, kernels.shadowArgs.pipeline(SHADOW_ARGS_ENTRY), args)
}

/** The names of the shadow trace's own resources, the cut's tables after them. */
const TRACE_OWN = 8
const TRACE_NAMES = frameRecord(slots(TRACE_OWN + DAG_READ_TABLE_COUNT))
const traceEntries = () => {
  const e = encoded()
  const { buffers, views } = e.traced!
  const { params, compactedLightTiles } = e.resources
  const { depth, normal } = e.atlases.physical
  const T = SHADOW_TRACE_BINDINGS
  return [
    buffer(0, params),
    buffer(T.tables, e.tables),
    buffer(T.traces, buffers.traces),
    view(T.depth, depth),
    view(T.normal, normal),
    buffer(T.masks, buffers.masks),
    buffer(T.lights, e.inputs.lights),
    buffer(T.lightTiles, compactedLightTiles),
    ...dagReadGroupEntries(views),
  ]
}

/** The traces the masks listed, cast through the scene and the cut's tables. */
function shadowTracePass(e: Encoding, { kernels, buffers, sceneTrace, views }: TracedShadows) {
  const { depth, normal } = e.atlases.physical
  const names = TRACE_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = buffers.traces
  names[3] = depth
  names[4] = normal
  names[5] = buffers.masks
  names[6] = e.inputs.lights
  names[7] = e.resources.compactedLightTiles
  dagReadResourcesAt(views, names, TRACE_OWN)
  const tracing = kernels.shadowTrace.group(names, traceEntries)
  const scene = sceneGroup(kernels.shadowTrace, sceneTrace, SHADOW_TRACE_SCENE)
  fromContext(
    e,
    kernels.shadowTrace.pipeline(SHADOW_TRACE_ENTRY),
    tracing,
    CONTEXT_ARGS.shadowTraces,
    scene,
  )
}

/** What the passes through the distance fields name of the light tiles first, the masks `masks` among them. */
function nameFieldTiles(names: unknown[], e: Encoding, masks: GPUBuffer) {
  const { depth, normal } = e.atlases.physical
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.lightSlots.counts
  names[3] = depth
  names[4] = normal
  names[5] = e.resources.compactedLightTiles
  names[6] = masks
  names[7] = e.inputs.lights
}

const FIELD_TILE_NAMES = frameRecord(slots(8))
const fieldTileEntries = () => {
  const e = encoded()
  const { params, compactedLightTiles } = e.resources
  const { depth, normal } = e.atlases.physical
  const M = SHADOW_MASK_BINDINGS
  return [
    buffer(0, params),
    buffer(M.tables, e.tables),
    buffer(M.counts, e.lightSlots.counts),
    view(M.depth, depth),
    view(M.normal, normal),
    buffer(M.lightTiles, compactedLightTiles),
    buffer(M.masks, e.field!.buffers.masks),
    buffer(M.lights, e.inputs.lights),
  ]
}

const FIELD_MARCH_NAMES = frameRecord(slots(9))
const fieldMarchEntries = () => [
  ...fieldTileEntries(),
  ...encoded().inputs.field.readEntries(FIELD_SHADOW_FIRST),
]

/** The masks of the light tiles settled through the distance fields, over the same light tiles and dispatch arguments as the masks: first the suns' whose meshes' fields are listed, through those meshes, then the rest through the global field. */
function fieldShadowPasses(e: Encoding, { kernels, buffers, mesh }: FieldShadows) {
  if (mesh) {
    nameFieldTiles(FIELD_TILE_NAMES, e, buffers.masks)
    fromLightTiles(
      e,
      mesh.kernel.pipeline(FIELD_SHADOW_MESH_ENTRY),
      mesh.kernel.group(FIELD_TILE_NAMES, fieldTileEntries),
      LIGHT_TILE_ARGS.lights,
      listsBindGroup(mesh.kernel, mesh.lists),
    )
  }
  const names = FIELD_MARCH_NAMES
  nameFieldTiles(names, e, buffers.masks)
  names[8] = e.inputs.field.readGeneration
  const marching = kernels.fieldShadow.group(names, fieldMarchEntries)
  for (let k = 0; k < MASK_DISPATCHES.length; k++) {
    const { field: entry, args } = MASK_DISPATCHES[k]
    fromLightTiles(e, kernels.fieldShadow.pipeline(entry), marching, args)
  }
}

/** The stochastic light of the image where it is asked for and its shadows are traced. */
const stochasticOf = (e: Encoding) => (e.traced ? e.stochastic : undefined)

const GENERATE_NAMES = frameRecord(slots(16))
const generateEntries = () => {
  const e = encoded()
  const { params, context, culledLightTiles, imprintTileOffsets } = e.resources
  const { physical } = e.atlases
  const { lights, lightPattern, lightProfile } = e.inputs
  const G = STOCHASTIC_GENERATE_BINDINGS
  return [
    buffer(0, params),
    buffer(G.tables, e.tables),
    buffer(G.context, context),
    buffer(G.counts, e.lightSlots.counts),
    view(G.depth, physical.depth),
    view(G.normal, physical.normal),
    buffer(G.culled, culledLightTiles),
    buffer(G.imprintTileOffsets, imprintTileOffsets),
    buffer(G.lights, lights),
    buffer(G.standalone, e.standalone.flags),
    buffer(G.samples, e.stochastic!.buffers.samples),
    view(G.lightPattern, lightPattern),
    ...lightProfileBindEntries(STOCHASTIC_GENERATE_LIGHT_PROFILE, lightProfile),
    view(G.noise, e.noise),
  ]
}

/** The lights of each tile of the direct list as the stochastic light picks them (`stochasticGenerate`): the lights that reach the tile, the lights each texel picks among
 *  them, and the lights picked appended to the list of light tiles, as the cull appends the lights it keeps. */
function stochasticGeneratePass(
  e: Encoding,
  { kernels, buffers }: NonNullable<Encoding['stochastic']>,
) {
  const { physical } = e.atlases
  const { lightProfile } = e.inputs
  const names = GENERATE_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = e.lightSlots.counts
  names[4] = physical.depth
  names[5] = physical.normal
  names[6] = e.resources.culledLightTiles
  names[7] = e.resources.imprintTileOffsets
  names[8] = e.inputs.lights
  names[9] = e.standalone.flags
  names[10] = buffers.samples
  names[11] = e.inputs.lightPattern
  names[12] = lightProfile.view
  names[13] = lightProfile.sampler
  names[14] = lightProfile.rectView
  names[15] = e.noise
  const generating = kernels.generate.group(names, generateEntries)
  fromContext(
    e,
    kernels.generate.pipeline(STOCHASTIC_GENERATE_ENTRY),
    generating,
    CONTEXT_ARGS.directTiles,
  )
}

const COMPACT_NAMES = frameRecord(slots(10))
const compactEntries = () => {
  const e = encoded()
  const { params, context, imprintTileLights, imprintTileOffsets } = e.resources
  const { physical } = e.atlases
  const { masks, traces } = e.traced!.buffers
  const C = STOCHASTIC_COMPACT_BINDINGS
  return [
    buffer(0, params),
    buffer(C.tables, e.tables),
    buffer(C.context, context),
    buffer(C.imprintTileLights, imprintTileLights),
    buffer(C.imprintTileOffsets, imprintTileOffsets),
    buffer(C.samples, e.stochastic!.buffers.samples),
    buffer(C.masks, masks),
    buffer(C.traces, traces),
    view(C.depth, physical.depth),
    view(C.normal, physical.normal),
  ]
}

/** The traces of the lights picked (`stochasticCompact`), in the shadow traces' list the masks left empty. */
function stochasticCompactPass(
  e: Encoding,
  kernels: NonNullable<Encoding['stochastic']>['kernels'],
  samples: GPUBuffer,
  traced: TracedShadows,
) {
  const { physical } = e.atlases
  const names = COMPACT_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = e.resources.imprintTileLights
  names[4] = e.resources.imprintTileOffsets
  names[5] = samples
  names[6] = traced.buffers.masks
  names[7] = traced.buffers.traces
  names[8] = physical.depth
  names[9] = physical.normal
  const compacting = kernels.compact.group(names, compactEntries)
  fromContext(
    e,
    kernels.compact.pipeline(STOCHASTIC_COMPACT_ENTRY),
    compacting,
    CONTEXT_ARGS.directTiles,
  )
}

/** The half of the stochastic light's history `read` names, and the other, which the blend writes. */
const lastOf = (history: StochasticBuffers['history'], read: number) => history[read]
const nextOf = (history: StochasticBuffers['history'], read: number) => history[read === 0 ? 1 : 0]

const TEMPORAL_NAMES = frameRecord(slots(12))
const temporalEntries = () => {
  const e = encoded()
  const { params, context } = e.resources
  const { physical } = e.atlases
  const { buffers, read } = e.stochastic!
  const { samples, resolved, history } = buffers
  const last = lastOf(history, read),
    next = nextOf(history, read)
  const T = STOCHASTIC_TEMPORAL_BINDINGS
  return [
    buffer(0, params),
    buffer(T.tables, e.tables),
    buffer(T.context, context),
    view(T.depth, physical.depth),
    view(T.normal, physical.normal),
    buffer(T.samples, samples),
    view(T.resolved, resolved),
    view(T.historyLighting, last.lighting),
    view(T.historyFrames, last.frames),
    view(T.lightingOut, next.lighting),
    view(T.framesOut, next.frames),
    view(T.out, physical.direct),
  ]
}

/** The blend of the resolved light with the images before (`stochasticTemporal`), the history taking turns. */
function stochasticTemporalPass(
  e: Encoding,
  kernels: NonNullable<Encoding['stochastic']>['kernels'],
  buffers: NonNullable<Encoding['stochastic']>['buffers'],
  read: number,
) {
  const { physical } = e.atlases
  const { history } = buffers
  const last = lastOf(history, read),
    next = nextOf(history, read)
  const names = TEMPORAL_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = physical.depth
  names[4] = physical.normal
  names[5] = buffers.samples
  names[6] = buffers.resolved
  names[7] = last.lighting
  names[8] = last.frames
  names[9] = next.lighting
  names[10] = next.frames
  names[11] = physical.direct
  const blending = kernels.temporal.group(names, temporalEntries)
  fromContext(
    e,
    kernels.temporal.pipeline(STOCHASTIC_TEMPORAL_ENTRY),
    blending,
    CONTEXT_ARGS.directTiles,
  )
}

const SHADE_NAMES = frameRecord(slots(11))
const shadeEntries = () => {
  const e = encoded()
  const { params, context, imprintTileLights, imprintTileOffsets } = e.resources
  const { physical } = e.atlases
  const { samples, resolved } = e.stochastic!.buffers
  const S = STOCHASTIC_SHADE_BINDINGS
  return [
    buffer(0, params),
    buffer(S.tables, e.tables),
    buffer(S.context, context),
    view(S.depth, physical.depth),
    view(S.normal, physical.normal),
    buffer(S.imprintTileLights, imprintTileLights),
    buffer(S.imprintTileOffsets, imprintTileOffsets),
    buffer(S.samples, samples),
    buffer(S.masks, e.traced!.buffers.masks),
    view(S.out, physical.direct),
    view(S.resolved, resolved),
  ]
}

/** The light of the picked lights (`stochasticShade`) and, where it is blended over the images, the blend (`stochasticTemporal`), in the place of the direct light's own program. */
function stochasticShadingPasses(
  e: Encoding,
  { kernels, buffers, read, temporal }: NonNullable<Encoding['stochastic']>,
  traced: TracedShadows,
) {
  const { physical } = e.atlases
  const names = SHADE_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = physical.depth
  names[4] = physical.normal
  names[5] = e.resources.imprintTileLights
  names[6] = e.resources.imprintTileOffsets
  names[7] = buffers.samples
  names[8] = traced.buffers.masks
  names[9] = physical.direct
  names[10] = buffers.resolved
  const shading = kernels.shade.group(names, shadeEntries)
  fromContext(e, kernels.shade.pipeline(STOCHASTIC_SHADE_ENTRY), shading, CONTEXT_ARGS.directTiles)
  if (temporal) stochasticTemporalPass(e, kernels, buffers, read)
}

/** @internal Read by fieldShadowPasses.test.ts. The passes between the lights of the tiles and their light: the shadow masks, the traces' arguments
 *  and the traces, answered through the scene's triangles or through the distance fields. */
export function shadowPasses(e: Encoding) {
  encoding.e = e
  const { traced, field } = e
  const shadows = traced ?? field
  if (!shadows) return
  shadowMaskPass(e, shadows)
  if (field) return fieldShadowPasses(e, field)
  if (!traced) return
  // The stochastic light lists the traces of the lights it picked (the masks list none), before the arguments count them.
  const stochastic = stochasticOf(e)
  if (stochastic) stochasticCompactPass(e, stochastic.kernels, stochastic.buffers.samples, traced)
  shadowArgsPass(e, traced)
  shadowTracePass(e, traced)
}

const RANGE_NAMES = frameRecord(slots(6))
const rangeEntries = () => {
  const e = encoded()
  const { params, context, depthRanges } = e.resources
  const { depth, normal } = e.atlases.physical
  const T = TILE_DEPTH_RANGE_BINDINGS
  return [
    buffer(0, params),
    buffer(T.tables, e.tables),
    buffer(T.context, context),
    view(T.depth, depth),
    view(T.normal, normal),
    buffer(T.ranges, depthRanges),
  ]
}

/** The depth range of each tile of the direct list, which the cull of the lights bounds the tile's box by. */
function tileDepthRangePass(e: Encoding) {
  const { depth, normal } = e.atlases.physical
  const kernel = e.fixed.tileDepthRanges
  const names = RANGE_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = depth
  names[4] = normal
  names[5] = e.resources.depthRanges
  const ranges = kernel.group(names, rangeEntries)
  fromContext(e, kernel.pipeline(TILE_DEPTH_RANGE_ENTRY), ranges, CONTEXT_ARGS.directTiles)
}

const CULL_NAMES = frameRecord(slots(9))
const cullEntries = () => {
  const e = encoded()
  const { params, context, culledLightTiles, imprintTileOffsets, depthRanges } = e.resources
  const K = CULL_BINDINGS
  return [
    buffer(0, params),
    buffer(K.tables, e.tables),
    buffer(K.context, context),
    buffer(K.counts, e.lightSlots.counts),
    buffer(K.imprintTileOffsets, imprintTileOffsets),
    buffer(K.culled, culledLightTiles),
    buffer(K.lights, e.inputs.lights),
    buffer(K.depthRanges, depthRanges),
    buffer(K.standalone, e.standalone.flags),
  ]
}

/** The lights of each tile of the direct list, picked and appended to the list of light tiles (`cull`). */
function lightTileCullPass(e: Encoding) {
  const cull = e.shaped.cull
  const names = CULL_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = e.lightSlots.counts
  names[4] = e.resources.imprintTileOffsets
  names[5] = e.resources.culledLightTiles
  names[6] = e.inputs.lights
  names[7] = e.resources.depthRanges
  names[8] = e.standalone.flags
  const culling = cull.group(names, cullEntries)
  fromContext(e, cull.pipeline(CULL_ENTRY), culling, CONTEXT_ARGS.directTiles)
}

const PLACE_NAMES = frameRecord(slots(8))
const placeEntries = () => {
  const e = encoded()
  const { params, context, culledLightTiles, compactedLightTiles, imprintTileLights } = e.resources
  const P = LIGHT_TILE_COMPACT_BINDINGS
  return [
    buffer(0, params),
    buffer(P.counts, e.lightSlots.counts),
    buffer(P.context, context),
    buffer(P.tables, e.tables),
    buffer(P.culled, culledLightTiles),
    buffer(P.compacted, compactedLightTiles),
    buffer(P.imprintTileOffsets, e.resources.imprintTileOffsets),
    buffer(P.imprintTileLights, imprintTileLights),
  ]
}

/** The list of light tiles compacted by slot, each tile's lights placed in it. */
function lightTileCompactPass(e: Encoding) {
  const compact = e.fixed.lightTileCompact
  const names = PLACE_NAMES
  names[0] = e.resources.params
  names[1] = e.lightSlots.counts
  names[2] = e.resources.context
  names[3] = e.tables
  names[4] = e.resources.culledLightTiles
  names[5] = e.resources.compactedLightTiles
  names[6] = e.resources.imprintTileOffsets
  names[7] = e.resources.imprintTileLights
  const compacting = compact.group(names, placeEntries)
  fromLightTiles(
    e,
    compact.pipeline(LIGHT_TILE_COMPACT_ENTRY),
    compacting,
    LIGHT_TILE_ARGS.compaction,
  )
}

const TALLY_NAMES = frameRecord(slots(3))
const tallyEntries = () => {
  const e = encoded()
  const { counts, args } = e.lightSlots
  const C = LIGHT_TILE_COUNTS_BINDINGS
  return [buffer(0, e.resources.params), buffer(C.counts, counts), buffer(C.args, args)]
}

/**
 * The light tiles of the direct list: the lights of each tile, picked and appended to a list of light tiles (the
 * counters emptied before, the culled list written, the offsets of the slots and the arguments of the dispatches over them
 * then made), and the list compacted by slot (the count of what each slot has placed emptied before). The stochastic light picks the lights of the
 * tiles in its own generation of the samples, which appends the lights it picked in the place of the cull.
 */
function lightTilePasses(e: Encoding) {
  const tallies = e.fixed.lightTileCounts
  const names = TALLY_NAMES
  names[0] = e.resources.params
  names[1] = e.lightSlots.counts
  names[2] = e.lightSlots.args
  const tallying = tallies.group(names, tallyEntries)
  single(e, tallies.pipeline('lightTilesClear'), tallying)
  const stochastic = stochasticOf(e)
  if (stochastic) stochasticGeneratePass(e, stochastic)
  else lightTileCullPass(e)
  single(e, tallies.pipeline('lightTilesOffsets'), tallying)
  dispatch(e, tallies.pipeline('lightTilesArgs'), tallying, e.slots)
  single(e, tallies.pipeline('lightTilesClearCompacted'), tallying)
  lightTileCompactPass(e)
}

const DIRECT_NAMES = frameRecord(slots(11))
const directEntries = () => {
  const e = encoded()
  const { params, context, imprintTileLights, imprintTileOffsets } = e.resources
  const { physical, factors } = e.atlases
  const D = DIRECT_BINDINGS
  return [
    buffer(0, params),
    buffer(1, e.tables),
    buffer(2, context),
    view(D.depth, physical.depth),
    view(D.normal, physical.normal),
    buffer(D.imprintTileLights, imprintTileLights),
    view(D.out, physical.direct),
    buffer(D.lights, e.inputs.lights),
    buffer(D.masks, masksOf(e)),
    buffer(D.factors, factors),
    buffer(D.imprintTileOffsets, imprintTileOffsets),
  ]
}

/** The direct light of the texels, from the lights' irradiance and the shadow masks (`DIRECT_ENTRY`). */
function directShadePass(e: Encoding) {
  const { physical, factors } = e.atlases
  const kernel = e.fixed.direct
  const names = DIRECT_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = physical.depth
  names[4] = physical.normal
  names[5] = e.resources.imprintTileLights
  names[6] = physical.direct
  names[7] = e.inputs.lights
  names[8] = masksOf(e)
  names[9] = factors
  names[10] = e.resources.imprintTileOffsets
  const direct = kernel.group(names, directEntries)
  fromContext(e, kernel.pipeline(DIRECT_ENTRY), direct, CONTEXT_ARGS.directTiles)
}

/** The depth range of each tile of the direct list, the lights of each tile, their light on its texels, and the final light of the tiles. */
export function directPasses(e: Encoding) {
  encoding.e = e
  if (e.cullToTileDepthRange && !stochasticOf(e)) tileDepthRangePass(e)
  lightTilePasses(e)
  shadowPasses(e)
  const stochastic = stochasticOf(e)
  if (e.traced && stochastic) {
    stochasticShadingPasses(e, stochastic, e.traced)
    combine(e, 'combineDirect', CONTEXT_ARGS.directTiles)
    return
  }
  directShadePass(e)
  combine(e, 'combineDirect', CONTEXT_ARGS.directTiles)
}

const COMBINE_NAMES = frameRecord(slots(10))
const combineEntries = () => {
  const e = encoded()
  const { params, context } = e.resources
  const { physical } = e.atlases
  const C = COMBINE_BINDINGS
  return [
    buffer(0, params),
    buffer(C.tables, e.tables),
    buffer(C.context, context),
    view(C.albedo, physical.albedo),
    view(C.emissive, physical.emissive),
    view(C.direct, physical.direct),
    view(C.indirect, physical.indirect),
    view(C.out, physical.final),
    view(C.normal, physical.normal),
    buffer(C.lights, e.inputs.lights),
  ]
}

/** The final light of a list's tiles: what their texels receive and the environment's light at their normal (`imprintLight`). */
function combine(e: Encoding, entry: 'combineDirect' | 'combineIndirect', slot: number) {
  const { physical } = e.atlases
  const kernel = e.shaped.combine
  const names = COMBINE_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = physical.albedo
  names[4] = physical.emissive
  names[5] = physical.direct
  names[6] = physical.indirect
  names[7] = physical.final
  names[8] = physical.normal
  names[9] = e.inputs.lights
  const group = kernel.group(names, combineEntries)
  fromContext(e, kernel.pipeline(entry), group, slot)
}

const BUILD_NAMES = frameRecord(slots(5))
const buildEntries = () => {
  const e = encoded()
  const { physical } = e.atlases
  const R = RADIOSITY_BUILD_BINDINGS
  return [
    buffer(0, e.resources.params),
    buffer(R.tables, e.tables),
    buffer(R.context, e.resources.context),
    view(R.depth, physical.depth),
    view(R.normal, physical.normal),
  ]
}

/** The tiles of the rays' probes, and the arguments of their dispatches. */
function radiosityTiles(e: Encoding) {
  const { physical } = e.atlases
  const build = e.fixed.radiosityBuild
  const names = BUILD_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = physical.depth
  names[4] = physical.normal
  const tiles = build.group(names, buildEntries)
  dispatch(e, build.pipeline('radiosityTiles'), tiles, e.indirectTiles)
  single(e, build.pipeline('radiosityArgs'), tiles)
}

const FILTER_NAMES = frameRecord(slots(10))
const filterEntries = () => {
  const e = encoded()
  const { params, context, trace, filtered, harmonics, hits } = e.resources
  const { physical } = e.atlases
  const F = RADIOSITY_FILTER_BINDINGS
  return [
    buffer(0, params),
    buffer(F.tables, e.tables),
    buffer(F.context, context),
    view(F.depth, physical.depth),
    view(F.normal, physical.normal),
    view(F.noise, e.noise),
    view(F.trace, trace),
    buffer(F.filtered, filtered),
    view(F.harmonics, harmonics),
    view(F.hits, hits),
  ]
}

/** The rays filtered and projected on the harmonics. */
function radiosityFilter(e: Encoding) {
  const { params, context, trace, filtered, harmonics, hits } = e.resources
  const { physical } = e.atlases
  const filter = e.fixed.radiosityFilter
  const names = FILTER_NAMES
  names[0] = params
  names[1] = e.tables
  names[2] = context
  names[3] = physical.depth
  names[4] = physical.normal
  names[5] = e.noise
  names[6] = trace
  names[7] = filtered
  names[8] = harmonics
  names[9] = hits
  const probes = filter.group(names, filterEntries)
  if (e.filtered) fromContext(e, filter.pipeline('radiosityFilter'), probes, CONTEXT_ARGS.traces)
  fromContext(e, filter.pipeline('radiosityToSh'), probes, CONTEXT_ARGS.probes)
}

const INTEGRATE_NAMES = frameRecord(slots(9))
const integrateEntries = () => {
  const e = encoded()
  const { params, context, harmonics, hits } = e.resources
  const { physical } = e.atlases
  const I = RADIOSITY_INTEGRATE_BINDINGS
  return [
    buffer(0, params),
    buffer(I.tables, e.tables),
    buffer(I.context, context),
    view(I.depth, physical.depth),
    view(I.normal, physical.normal),
    view(I.harmonics, harmonics),
    view(I.indirect, physical.indirect),
    view(I.frames, physical.frames),
    view(I.hits, hits),
  ]
}

/** The harmonics integrated into the indirect light of the tiles. */
function radiosityIntegrate(e: Encoding) {
  const { physical } = e.atlases
  const integrate = e.fixed.radiosityIntegrate
  const names = INTEGRATE_NAMES
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = e.resources.context
  names[3] = physical.depth
  names[4] = physical.normal
  names[5] = e.resources.harmonics
  names[6] = physical.indirect
  names[7] = physical.frames
  names[8] = e.resources.hits
  const group = integrate.group(names, integrateEntries)
  fromContext(e, integrate.pipeline(RADIOSITY_INTEGRATE_ENTRY), group, CONTEXT_ARGS.indirectTiles)
}

/** The rays' probes: their tiles, the rays traced through the scene's triangles or the field, filtered, projected on the harmonics, integrated. */
export function radiosityPasses(e: Encoding) {
  encoding.e = e
  radiosityTiles(e)
  traceRays(e)
  radiosityFilter(e)
  radiosityIntegrate(e)
  combine(e, 'combineIndirect', CONTEXT_ARGS.indirectTiles)
}

/** The trace of the probes' rays, through the scene's triangles where the image has the scene trace, else the global field. */
function traceRays(e: Encoding) {
  if (e.scene) traceRaysThroughScene(e, e.scene)
  else traceRaysThroughField(e)
}

/** The resources either trace of the probes' rays names first (`rayTraceShared`): the parameters, the imprints' tables and layers,
 *  the context, the trace atlas, the lights, the sky, the hits' instances and the noise. */
const RAY_SHARED = 14

/** Writes into `names` what either trace of the probes' rays names first, `RAY_SHARED` of them. */
function nameRayShared(names: unknown[], e: Encoding) {
  const { physical } = e.atlases
  const { sky } = e.inputs
  names[0] = e.resources.params
  names[1] = e.tables
  names[2] = physical.depth
  names[3] = physical.normal
  names[4] = physical.final
  names[5] = e.resources.context
  names[6] = e.resources.trace
  names[7] = e.inputs.lights
  names[8] = sky.cube
  names[9] = sky.sampler
  names[10] = sky.harmonics
  names[11] = sky.params
  names[12] = e.hit.instances
  names[13] = e.noise
}

/** The entries of what either trace of the probes' rays reads and writes, at its bindings `T`: the parameters, the imprints' tables and
 *  layers, the context, the trace atlas, the lights and the sky. */
function rayTraceShared(
  e: Encoding,
  T: typeof RADIOSITY_TRACE_BINDINGS | typeof RADIOSITY_TRACED_BINDINGS,
) {
  const { params, context, trace } = e.resources
  const { physical } = e.atlases
  const { sky, lights } = e.inputs
  return [
    buffer(0, params),
    buffer(T.tables, e.tables),
    view(T.depth, physical.depth),
    view(T.normal, physical.normal),
    view(T.final, physical.final),
    buffer(T.context, context),
    view(T.out, trace),
    buffer(T.lights, lights),
    ...skyLightReadBindEntries(T.sky, sky),
    buffer(T.instances, e.hit.instances),
    view(T.noise, e.noise),
  ]
}

// The shared names, the hits, then the cut's tables.
const TRACED_RAY_NAMES = frameRecord(slots(RAY_SHARED + 1 + DAG_READ_TABLE_COUNT))
const tracedRayEntries = () => {
  const e = encoded()
  return [
    ...rayTraceShared(e, RADIOSITY_TRACED_BINDINGS),
    view(RADIOSITY_TRACED_BINDINGS.hits, e.resources.hits),
    ...dagReadGroupEntries(e.scene!.views),
  ]
}

/** The trace of the probes' rays through the scene's triangles, beside the cut's tables. */
function traceRaysThroughScene(e: Encoding, { kernels, sceneTrace, views }: TracedScene) {
  const kernel = kernels.radiosityTraced
  const names = TRACED_RAY_NAMES
  nameRayShared(names, e)
  names[RAY_SHARED] = e.resources.hits
  dagReadResourcesAt(views, names, RAY_SHARED + 1)
  const group = kernel.group(names, tracedRayEntries)
  const scene = sceneGroup(kernel, sceneTrace, RADIOSITY_TRACED_SCENE)
  fromContext(e, kernel.pipeline(RADIOSITY_TRACE_ENTRY), group, CONTEXT_ARGS.traces, scene)
}

const FIELD_RAY_NAMES = frameRecord(slots(RAY_SHARED + 2))
const fieldRayEntries = () => {
  const e = encoded()
  const T = RADIOSITY_TRACE_BINDINGS
  return [
    ...rayTraceShared(e, T),
    ...e.inputs.field.readEntries(T.field),
    buffer(T.grid, e.hit.grid),
  ]
}

/** The trace of the probes' rays through the world field. */
function traceRaysThroughField(e: Encoding) {
  const kernel = e.fixed.radiosityTrace
  const names = FIELD_RAY_NAMES
  nameRayShared(names, e)
  names[RAY_SHARED] = e.inputs.field.readGeneration
  names[RAY_SHARED + 1] = e.hit.grid
  const group = kernel.group(names, fieldRayEntries)
  fromContext(e, kernel.pipeline(RADIOSITY_TRACE_ENTRY), group, CONTEXT_ARGS.traces)
}
