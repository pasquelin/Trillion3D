import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import { CENTIMETRES_PER_METRE } from '../../../../../sdk-core/src/page/format.ts'
import type { MeshFieldTraceSettings } from '../../../../../sdk-core/src/contracts/meshFieldTraceOptions.ts'
import {
  computeSamplerEntry,
  computeUniformEntry,
  layoutsOf,
  namedEntries,
  storageEntries,
  wholeBuffer,
  withoutBindings,
} from '../../../gpu/core/computeBindings.ts'
import { dispatchOn, preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { chainCompiled, pipelineLayoutOf } from '../../deferred/fullscreen.ts'
import { programStarted, type LandingGate } from '../../deferred/compileLedger.ts'
import { shapeView, type ShapeHolder, type ShapeMaker } from '../../../gpu/core/shapeView.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { textureBytesOf } from '../../../gpu/core/textureBytes.ts'
import { hizDepthBindEntries, hizDepthEntries } from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import type { HizDepth } from '../../../visibility/hiz/gpu/types.ts'
import { boundingSphere } from '../../distanceField/ao/sphere.ts'
import { encodeTileScatter, tileScatterPipeline } from '../../distanceField/tileScatter.ts'
import { paramsGroupMaker } from '../../distanceField/paramsGroups.ts'
import type { MeshFieldScene } from '../../distanceField/meshFieldScene.ts'
import { MESH_FIELD_BOUNDS, sceneObjectEntries } from '../../distanceField/sceneBindings.ts'
import { viewResources, type ViewTexture } from '../../distanceField/viewResources.ts'
import {
  MESH_GRID_COMPACT_WGSL,
  MESH_GRID_CULL_WGSL,
  MESH_GRID_PANE_DEPTHS_WGSL,
  MESH_GRID_SCATTER_WGSL,
  MESH_GRID_START_OFFSETS_WGSL,
} from './cullWgsl.ts'
import { gridCountReader, type GridShort } from './gridCount.ts'
import { meshGridOrder } from './gridOrder.ts'
import {
  gridCellCount,
  gridEntryCapacity,
  meshGridShape,
  writeMeshGridParams,
  type MeshGridImage,
  type MeshGridShape,
} from './gridParams.ts'
import {
  MESH_GRID_BINDING as B,
  gridCellBytes,
  MESH_GRID_GROUP,
  MESH_GRID_PARAMS,
  MESH_GRID_PARAMS_BYTES,
  MESH_GRID_STAND_IN_FORMAT,
  SCATTER_ENTRY_WORDS,
  paneDepthsBytes,
} from './layout.ts'

const LABEL = 'Trillion3D mesh field trace'
const COMPUTE = 4
const VERTEX = 1
const FRAGMENT = 2

const params = (stage = COMPUTE) =>
  computeUniformEntry(B.params, { minBindingSize: MESH_GRID_PARAMS_BYTES }, stage)
const { read, write } = storageEntries<keyof typeof B>(B)

/** The layouts of the programs' group 0, each the bindings the program names. The scatter's draw sees its bindings from the stage that
 *  reads them: the vertex stage the list of meshes and their bounds, the fragment stage the rest. */
const LAYOUTS = {
  cull: [
    params(),
    ...sceneObjectEntries(B.objects, false),
    write('culledObjects'),
    write('objectArgs'),
  ],
  scatter: [
    params(VERTEX | FRAGMENT),
    read('culledObjects', VERTEX),
    ...sceneObjectEntries(B.objects, false, VERTEX).slice(0, 1),
    write('scatterCount', FRAGMENT),
    write('scatterEntries', FRAGMENT),
    write('cells', FRAGMENT),
    ...withoutBindings(sceneObjectEntries(B.objects, true, FRAGMENT), [
      B.objects + MESH_FIELD_BOUNDS,
    ]),
    ...hizDepthEntries(B.depth, FRAGMENT),
  ],
  paneDepths: [
    params(),
    { binding: B.depth, visibility: COMPUTE, texture: { sampleType: 'depth' } },
    { binding: B.depth + 1, visibility: COMPUTE, texture: { sampleType: 'uint' } },
    computeSamplerEntry(B.depth + 2, 'non-filtering'),
    write('scatterCount'),
  ],
  startOffsets: [
    params(),
    read('scatterCount'),
    write('cells'),
    write('allocator'),
    write('compactArgs'),
  ],
  compact: [params(), read('scatterCount'), read('scatterEntries'), write('cells')],
} as const satisfies Record<string, readonly GPUBindGroupLayoutEntry[]>

type Program = keyof typeof LAYOUTS

/**
 * THE TRACE'S PIPELINES, once a device, each prepared off the thread (`PreparedPipeline`): a layout for every program, the
 * culling, the start offsets and the compaction as compute stages, the scatter's draw of the bounding sphere's faces
 * into a stand-in target no colour is written to, back faces kept, and the sphere's buffers, the device's tenure's (`boundingSphere`).
 */
const meshGridPrograms = oncePerDevice((device: GPUDevice) => {
  const layouts = layoutsOf(device, LABEL, LAYOUTS)
  const pipelineLayout = (program: Program) => pipelineLayoutOf(device, [layouts[program]])
  const label = (program: Program) => `${LABEL} ${program}`
  const stage = (program: Program, module: GPUShaderModule, entry: string) =>
    preparedComputeStage(device, pipelineLayout(program), module, entry, undefined, label(program))
  const scatterModule = device.createShaderModule({
    code: MESH_GRID_SCATTER_WGSL,
    label: label('scatter'),
  })
  return {
    layouts,
    cull: stage(
      'cull',
      device.createShaderModule({ code: MESH_GRID_CULL_WGSL, label: label('cull') }),
      'msdfCullObjects',
    ),
    startOffsets: stage(
      'startOffsets',
      device.createShaderModule({
        code: MESH_GRID_START_OFFSETS_WGSL,
        label: label('startOffsets'),
      }),
      'msdfStartOffsets',
    ),
    // Compiled from the first image that traces a pane: a scene without one compiles none.
    paneDepths: stage(
      'paneDepths',
      device.createShaderModule({ code: MESH_GRID_PANE_DEPTHS_WGSL, label: label('paneDepths') }),
      'msdfPaneDepths',
    ),
    compact: stage(
      'compact',
      device.createShaderModule({ code: MESH_GRID_COMPACT_WGSL, label: label('compact') }),
      'msdfCompact',
    ),
    scatter: tileScatterPipeline(device, {
      label: label('scatter'),
      layout: pipelineLayout('scatter'),
      module: scatterModule,
      vertex: 'msdfScatterVs',
      fragment: 'msdfScatterFs',
      format: MESH_GRID_STAND_IN_FORMAT,
      sphere: true,
    }),
    sphere: boundingSphere(device),
  }
})
type MeshGridPrograms = ReturnType<typeof meshGridPrograms>

/** @internal Asks the pipelines the trace draws with, off the frame, and says whether all are compiled: the frames wait for them. Each
 *  asked, whatever the one before answers — they compile together —, and asked at each image with nothing made, where a list of them,
 *  its map and two closures were. */
export function meshGridProgramsReady(
  programs: Pick<MeshGridPrograms, 'cull' | 'startOffsets' | 'compact' | 'scatter'>,
) {
  const cull = programs.cull.ask().ready
  const offsets = programs.startOffsets.ask().ready
  const compact = programs.compact.ask().ready
  const scatter = programs.scatter.ask().ready
  return cull && offsets && compact && scatter
}

/** Starts the pipelines the trace draws with off the frame, none asked — no frame waits on them —, for the image that first culls the grid
 *  (`meshGridProgramsReady`) to find them compiled: the trace made ahead (`startReflectionMeshes`). */
export function startMeshGridPrograms(device: GPUDevice) {
  const { cull, startOffsets, compact, scatter } = meshGridPrograms(device)
  chainCompiled(cull, startOffsets, compact, scatter)
}

/** Whether the panes' depths are compiled, started while they are not, no image held, the landing told `gate`: the front surface's kernels, which
 *  read the cells the panes stand in, run from then on (`reflectionMeshKernel`). */
export const paneDepthsStarted = (device: GPUDevice, gate: LandingGate) =>
  programStarted(device, meshGridPrograms(device).paneDepths, gate)

/** What decides the size of a view's resources: the cells and entries of the largest grid its buffers are made at, and the
 *  meshes the lists have room for (rounded up to 256). */
interface MeshGridShapeKey {
  cells: number
  entries: number
  objects: number
  size: readonly [number, number]
}

export const objectCapacity = (count: number) => Math.max(1, ceilDiv(count, 256)) * 256

/** The groups the passes bind, the panes' depths' on an image that traces panes alone. */
type MeshGridGroups = Record<Exclude<Program, 'paneDepths'>, GPUBindGroup> & {
  paneDepths: GPUBindGroup | undefined
}

/**
 * A VIEW'S TRACE RESOURCES: the uniform, the meshes culled to the view and the draw's arguments, the entries the scatter
 * lists, the grid's cells (`CELL_WORDS` a cell: the count, then the start of the run), the compacted lists the rays read
 * with the cells, the compaction's dispatch and the allocator of the runs, and the scatter's stand-in target. Held on the
 * view's GPU state and counted in its bytes.
 */
interface MeshGridView {
  readonly key: MeshGridShapeKey
  readonly params: GPUBuffer
  readonly culledObjects: GPUBuffer
  readonly objectArgs: GPUBuffer
  readonly scatterCount: GPUBuffer
  readonly scatterEntries: GPUBuffer
  readonly cells: GPUBuffer
  readonly compactArgs: GPUBuffer
  readonly allocator: GPUBuffer
  readonly standIn: ViewTexture
  /** The bind groups the passes were made over, kept while what they name is the same. */
  groups: { over: unknown[]; made: MeshGridGroups } | undefined
  /** What reads back the entries the scatter was asked, made with the first image encoded. */
  counts?: ReturnType<typeof gridCountReader>
  readonly bytes: number
  dispose(): void
}

/** Whether two keys agree. */
const sameKey = (a: MeshGridShapeKey, b: MeshGridShapeKey) =>
  a.cells === b.cells &&
  a.entries === b.entries &&
  a.objects === b.objects &&
  a.size[0] === b.size[0] &&
  a.size[1] === b.size[1]

function sizesOf(key: MeshGridShapeKey) {
  return {
    params: MESH_GRID_PARAMS_BYTES,
    culledObjects: key.objects * 4,
    objectArgs: 20,
    scatterCount: paneDepthsBytes(key.size[0] * key.size[1]),
    scatterEntries: key.entries * SCATTER_ENTRY_WORDS * 4,
    // The compacted lists follow the cells (`MESH_TRACE_BINDING`).
    cells: gridCellBytes(key.cells) + key.entries * 4,
    compactArgs: 12,
    allocator: 4,
  }
}

function makeView(device: GPUDevice, key: MeshGridShapeKey, bytes: number): MeshGridView {
  const sizes = sizesOf(key)
  const { sized: buffer, texture, dispose } = viewResources(device, LABEL, sizes)
  const STORAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  const view: MeshGridView = {
    key,
    params: buffer('params', GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
    culledObjects: buffer('culledObjects', STORAGE),
    objectArgs: buffer('objectArgs', STORAGE | GPUBufferUsage.INDIRECT),
    scatterCount: buffer('scatterCount', STORAGE | GPUBufferUsage.COPY_SRC),
    scatterEntries: buffer('scatterEntries', STORAGE),
    cells: buffer('cells', STORAGE),
    compactArgs: buffer('compactArgs', STORAGE | GPUBufferUsage.INDIRECT),
    allocator: buffer('allocator', STORAGE),
    standIn: texture(
      'stand-in',
      key.size,
      MESH_GRID_STAND_IN_FORMAT,
      GPUTextureUsage.RENDER_ATTACHMENT,
    ),
    groups: undefined,
    bytes,
    dispose() {
      view.counts?.dispose()
      dispose()
    },
  }
  return view
}

/** The meshes field trace's views: a view keeps a copy of the key it is made for. */
const MESH_GRID_VIEWS: ShapeMaker<MeshGridShapeKey, MeshGridView> = {
  what: 'the meshes field trace',
  bytes: (key) =>
    Object.values(sizesOf(key)).reduce((sum, bytes) => sum + Math.max(bytes, 16), 0) +
    (textureBytesOf({ size: [key.size[0], key.size[1]], format: MESH_GRID_STAND_IN_FORMAT }) ?? 0),
  make: (device, key, asked) =>
    makeView(device, { ...key, size: [key.size[0], key.size[1]] }, asked),
}

/** The view of `key`, held by `holder` (`shapeView`): the one it holds while it is that — asked at each image, it makes nothing —, else
 *  made where the device's budget leaves room, none where it does not, and the reason: the rays then use the global field alone. */
const ensureMeshGridView = (
  holder: ShapeHolder<MeshGridView>,
  device: GPUDevice,
  key: MeshGridShapeKey,
) => shapeView(holder, device, !!holder.view && sameKey(holder.view.key, key), key, MESH_GRID_VIEWS)

/** The key an image asks, written in place (`viewOfGrid`). */
const asked: { cells: number; entries: number; objects: number; size: [number, number] } = {
  cells: 0,
  entries: 0,
  objects: 0,
  size: [0, 0],
}

/** The meshes' fields as the passes bind them (`meshFieldWgsl`, from `B.objects`). */
type MeshGridObjects = Pick<MeshFieldScene, 'bindEntries' | 'generation' | 'count' | 'ordered'>

/** What an image gives the trace. */
export interface MeshGridInputs {
  depth: HizDepth
  objects: MeshGridObjects
  image: MeshGridImage
  settings: MeshFieldTraceSettings
  /** The farthest from the camera a mesh is traced at and how far a ray traces the meshes, in centimetres (the settings', or the
   *  orthographic view's own), and the view's scene detail. */
  endDistance: number
  traceDistance: number
  sceneDetail: number
  /** The share of its voxel a mesh's surface is told off by (`meshFieldSurfaceBiasExpand`). */
  biasShare: number
  /** The depth and the flags of the see-through surfaces whose reflections this image traces (`FrontLayer`), none where it traces none. */
  panes: { depth: GPUTextureView; flags: GPUTextureView } | undefined
}

/** What the rays read once the lists are made: the uniform, the cells and the lists, to bind beside the meshes' fields at
 *  `MESH_TRACE_BINDING` (`traceWgsl.ts`), and the grid. */
export interface MeshGridLists {
  params: GPUBuffer
  cells: GPUBuffer
  shape: MeshGridShape
}

const floats = new Float32Array(MESH_GRID_PARAMS.words)
const words = new Uint32Array(floats.buffer)

function groupsOf(
  device: GPUDevice,
  programs: MeshGridPrograms,
  view: MeshGridView,
  inputs: MeshGridInputs,
  panes: MeshGridInputs['panes'],
) {
  const over = [inputs.depth, inputs.objects.generation, view, panes?.depth, panes?.flags]
  if (view.groups && sameValues(view.groups.over, over)) return view.groups.made
  const group = paramsGroupMaker<Program>(device, programs.layouts, view.params, B.params, LABEL)
  const named = (resources: Partial<Record<keyof typeof B, GPUBindingResource>>) =>
    namedEntries(B, resources)
  const made: MeshGridGroups = {
    cull: group(
      'cull',
      inputs.objects.bindEntries(B.objects).slice(1, 3),
      named({
        culledObjects: wholeBuffer(view.culledObjects),
        objectArgs: wholeBuffer(view.objectArgs),
      }),
    ),
    scatter: group(
      'scatter',
      named({
        culledObjects: wholeBuffer(view.culledObjects),
        scatterCount: wholeBuffer(view.scatterCount),
        scatterEntries: wholeBuffer(view.scatterEntries),
        cells: wholeBuffer(view.cells),
      }),
      inputs.objects.bindEntries(B.objects),
      hizDepthBindEntries(B.depth, inputs.depth),
    ),
    paneDepths:
      panes &&
      group('paneDepths', named({ scatterCount: wholeBuffer(view.scatterCount) }), [
        { binding: B.depth, resource: panes.depth },
        { binding: B.depth + 1, resource: panes.flags },
        { binding: B.depth + 2, resource: postSamplers(device).point },
      ]),
    startOffsets: group(
      'startOffsets',
      named({
        scatterCount: wholeBuffer(view.scatterCount),
        cells: wholeBuffer(view.cells),
        allocator: wholeBuffer(view.allocator),
        compactArgs: wholeBuffer(view.compactArgs),
      }),
    ),
    compact: group(
      'compact',
      named({
        scatterCount: wholeBuffer(view.scatterCount),
        scatterEntries: wholeBuffer(view.scatterEntries),
        cells: wholeBuffer(view.cells),
      }),
    ),
  }
  view.groups = { over, made }
  return made
}

/** The culling — with the panes' depths where the image traces panes —, the scatter and the compaction, in order, then the lists put in
 *  `order`, a reference's; false while the scatter's pipeline is not compiled. */
function encodeGridPasses(
  encoder: GPUCommandEncoder,
  programs: MeshGridPrograms,
  groups: ReturnType<typeof groupsOf>,
  view: MeshGridView,
  shape: MeshGridShape,
  objectCount: number,
  order: ReturnType<typeof meshGridOrder> | undefined,
) {
  const cull = encoder.beginComputePass({ label: `${LABEL} cull` })
  dispatchOn(cull, programs.cull, groups.cull, ceilDiv(objectCount, MESH_GRID_GROUP))
  if (groups.paneDepths)
    dispatchOn(cull, programs.paneDepths, groups.paneDepths, shape.cells[0], shape.cells[1])
  cull.end()
  const scattered = encodeTileScatter(
    encoder,
    {
      label: `${LABEL} scatter`,
      colorAttachments: [
        { view: view.standIn.view, loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] },
      ],
    },
    programs.scatter,
    groups.scatter,
    shape.cells[0],
    shape.cells[1],
    view.objectArgs,
    programs.sphere,
  )
  if (!scattered) return false
  const compaction = encoder.beginComputePass({ label: `${LABEL} compact` })
  dispatchOn(
    compaction,
    programs.startOffsets,
    groups.startOffsets,
    ceilDiv(gridCellCount(shape.cells), MESH_GRID_GROUP),
  )
  const compact = programs.compact.get()
  if (compact) {
    compaction.setPipeline(compact)
    compaction.setBindGroup(0, groups.compact)
    compaction.dispatchWorkgroupsIndirect(view.compactArgs, 0)
  }
  order?.encode(compaction, view.params, view.cells, gridCellCount(shape.cells))
  compaction.end()
  return true
}

/** What a view keeps of its grid: the resources, and the lists the last encode made with the encoder and the inputs it was made for (`encodeMeshGrid`). */
export interface MeshGridHeld extends GridShort {
  view: MeshGridView | undefined
  why: string | undefined
  encoded?: {
    encoder: GPUCommandEncoder
    key: number[]
    lists: MeshGridLists
  }
}

/** The numbers a cull depends on besides the scene's meshes and the settings of the view: the same view and image give the same lists. */
const gridKey = ({
  image,
  objects,
  endDistance,
  traceDistance,
  sceneDetail,
  panes,
}: MeshGridInputs) => [
  panes ? 1 : 0,
  ...image.view,
  ...Array.from(image.viewProjection),
  image.frame,
  objects.count,
  objects.generation,
  endDistance,
  traceDistance,
  sceneDetail,
]

/** The resources of a grid of `widest` cells, none where they do not fit, `held` told why. */
function viewOfGrid(
  device: GPUDevice,
  held: MeshGridHeld,
  { objects, settings }: MeshGridInputs,
  widest: MeshGridShape['cells'],
) {
  const cells = gridCellCount(widest)
  const binding = device.limits.maxStorageBufferBindingSize
  // Cells that fill a binding leave no room for a list: the rays go to the global field.
  if (gridCellBytes(cells) + 4 > binding) {
    held.view?.dispose()
    held.view = undefined
    held.why = 'the meshes field trace: its cells do not fit a binding'
    return undefined
  }
  asked.cells = cells
  asked.entries = Math.max(1, gridEntryCapacity(cells, settings, binding))
  asked.objects = objectCapacity(objects.count)
  asked.size[0] = widest[0]
  asked.size[1] = widest[1]
  return ensureMeshGridView(held, device, asked)
}

/** Empties what an image of `cells` cells counts in `view`. */
function clearGrid(encoder: GPUCommandEncoder, view: MeshGridView, cells: number) {
  for (const buffer of [view.objectArgs, view.scatterCount, view.allocator])
    encoder.clearBuffer(buffer)
  // This image's cells alone: what follows them is the lists, written before they are read.
  encoder.clearBuffer(view.cells, 0, gridCellBytes(cells))
}

/**
 * THE MESHES CULLED TO THE VIEW'S GRID, encoded: the buffers cleared, the meshes culled to the view, scattered by the draw of
 * their bounding spheres to the cells they reach, the runs of the cells allocated, the meshes compacted into them. Returns
 * the lists the rays read, or none where no mesh is in the scene or the pipelines are not compiled (the rays then use the global
 * field alone). The grid's buffers are made for the scene buffers' extent, so a smaller view reuses them.
 */
export function encodeMeshGrid(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  held: MeshGridHeld,
  inputs: MeshGridInputs,
): MeshGridLists | undefined {
  const { objects, image, settings } = inputs
  if (objects.count === 0) return undefined
  // One cull per view and image, whose settings no page can write while it is encoded: the stage that comes second (the view probes' and the reflections') reads the lists the first encoded.
  const key = gridKey(inputs)
  if (held.encoded?.encoder === encoder && sameValues(held.encoded.key, key))
    return held.encoded.lists
  held.encoded = undefined
  const programs = meshGridPrograms(device)
  if (!meshGridProgramsReady(programs)) return undefined
  // Left out until they are compiled, no image held: no kernel reads the panes' cells before (`paneDepthsStarted`).
  const panes = inputs.panes && programs.paneDepths.start().ready ? inputs.panes : undefined
  const order = objects.ordered ? meshGridOrder(device) : undefined
  if (order && !order.stage.ask().ready) return undefined
  const shape = meshGridShape(
    image.view,
    image.near * CENTIMETRES_PER_METRE,
    inputs.endDistance,
    settings,
  )
  const widest = meshGridShape(
    image.extent,
    image.near * CENTIMETRES_PER_METRE,
    inputs.endDistance,
    settings,
  )
  const view = viewOfGrid(device, held, inputs, widest.cells)
  if (!view) return undefined
  writeMeshGridParams(floats, words, {
    image,
    shape,
    settings,
    scene: {
      objects: objects.count,
      sphereIndices: programs.sphere.indexCount,
      endDistance: inputs.endDistance,
      traceDistance: inputs.traceDistance,
      sceneDetail: inputs.sceneDetail,
      entries: view.key.entries,
      biasShare: inputs.biasShare,
      panes: !!panes,
    },
  })
  device.queue.writeBuffer(view.params, 0, floats)
  clearGrid(encoder, view, gridCellCount(shape.cells))
  const groups = groupsOf(device, programs, view, inputs, panes)
  if (!encodeGridPasses(encoder, programs, groups, view, shape, objects.count, order))
    return undefined
  view.counts ??= gridCountReader(device, held, view.key.entries)
  view.counts.sample(encoder, view.scatterCount)
  const lists = { params: view.params, cells: view.cells, shape }
  held.encoded = { encoder, key, lists }
  return lists
}
