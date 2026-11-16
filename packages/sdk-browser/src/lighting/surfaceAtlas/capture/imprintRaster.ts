import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import { PAGE_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { heldGroup, type HeldGroup } from '../../../gpu/bind/bindIdentity.ts'
import { createRecordTexture, type RecordTexture } from '../../../gpu/core/recordTexture.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { presentClassKeys } from '../../../gpu/core/presentClasses.ts'
import { sizedBuffer } from '../../../gpu/core/sizedBuffer.ts'
import { noiseViewOn } from '../../../gpu/noise/blueNoiseTextures.ts'
import { dispatchRows, WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { LEVEL_LANES } from '../../../geometry/dag/shader/levelWgsl.ts'
import { FLAG_TABLE } from '../../../geometry/dag/cut/cutTables.ts'
import type { CutTables } from '../../../geometry/dag/cut/cutReaders.ts'
import { DAG_ARGS, DAG_ARGS_INITIAL, dagArmEntries } from '../../../geometry/dag/shader/armWgsl.ts'
import { dagDescentEntries } from '../../../geometry/dag/shader/bindings.ts'
import { DAG_UNIFORM_BYTES } from '../../../geometry/dag/shader/viewsWgsl.ts'
import { BLOCK_MASK_WORDS, FRAME_COUNTERS } from '../../../geometry/dag/shader/floorWgsl.ts'
import { entryWords } from '../../../geometry/dag/shader/descentShape.ts'
import {
  flagShapeWords,
  VIEWS_NODE_ROOM,
  viewsNodeBudget,
  type FlagShape,
} from '../../../geometry/dag/flagSections.ts'
import { stagedOutputBytes } from '../../../geometry/dag/layout.ts'
import { viewWord } from '../../../geometry/dag/viewLayout.ts'
import { visibleBytes } from '../../../geometry/dag/visible/layout.ts'
import { createGpuDecode, type DecodeInputs } from '../../../visibility/decode/decode.ts'
import { DECODE_ARGS_BYTES, DEFORM } from '../../../visibility/decode/contract.ts'
import { PAGE_INFO_STRIDE } from '../../../visibility/types.ts'
import { RASTER_PASS_MAIN } from '../../../visibility/raster/contract.ts'
import { createRasterBindings } from '../../../visibility/raster/bindings.ts'
import type { GpuRasterInput } from '../../../visibility/raster/types.ts'
import { VIS_UNIFORM } from '../../../visibility/shader/uniformLayout.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  IMPRINT_COUNT,
  IMPRINT_COUNT_WORDS,
  IMPRINT_DESCENT_SHAPE,
  IMPRINT_PARAMS,
  imprintPixelError,
} from './imprintDescentWgsl.ts'
import { compiledOrSwapped } from '../../deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { imprintDescentPipes, imprintEndPipes, imprintRasterPipes, startImprintPipes } from './imprintPipes.ts'
import {
  imprintTableWords,
  nodesOfViews,
  writeImprintViews,
  type ImprintViewSource,
} from './imprintViewTable.ts'
import {
  imprintsAsking,
  IMPRINT_REQUEST_BYTES,
  imprintRequestRanks,
  encodeImprintRequests,
  releaseImprintRequests,
} from './imprintRequests.ts'
import { encodeImprintRowCount, releaseImprintRowCount } from './imprintRowCount.ts'
import type { ImprintRaster } from './raster.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** The capture atlas's textures the raster writes (`raster.ts`). */
type Targets = Parameters<ImprintRaster['draw']>[1]

/**
 * THE RASTER OF THE IMPRINTS' VIEWS (`raster.ts`), over the engine's own: the pages of an image are drawn
 * from their views in one go, as the reference draws up to its captures a frame in one mesh pass, and
 * the engine's raster of clusters (`../../../visibility/raster/`) writes what each sees.
 *
 *  1. the views of the pages whose placement the cut holds (`ranksOf`), one for each primitive, laid in a table
 *     (`imprintViewTable.ts`) in the order of their placements;
 *  2. the descent of the cut's hierarchy over those views and the cull of the clusters of the pages it
 *     lists, one record in the list of visible clusters for each cluster and view that draws it
 *     (`imprintDescentWgsl.ts`); the engine's decode (`../../../visibility/decode/`) makes each its row,
 *     which takes its view (`imprintRows`);
 *  3. the raster of the rows into the visibility buffer, depth then identifiers (`imprintRasterWgsl.ts`);
 *  4. the export of the buffer into the capture atlas's identifiers and depth over each view's
 *     rectangle, and of the views into the rows of the identifier texture past the atlas, where the
 *     surfaces' shading reads them (`shade.ts`).
 * Every page of the image whose placement the cut holds is drawn, up to the atlas's rows of views
 * (`CaptureTargets.viewRows`); the others are not and are asked again. A view whose records, or whose
 * descent, are cut short by a budget (the shared room of the rows, the pages and the nodes the descent
 * may list) is drawn as far as the budget went and the page counts as captured, as the reference's
 * capture does when its buffers overflow; the engine says it when the rows run out (`imprintRowCount.ts`). What the engine's raster does
 * not draw of a cluster, it does not draw here either: a displaced surface is flat, a line, a sprite and
 * a voxel brick are left out.
 */

/** The rows a view may hold at most, for the list of visible clusters and the decoded rows. */
const ROWS_PER_VIEW = 128
const MOST_ROWS = 1 << 16
const LEAST_ROWS = 1024
/** The views an image holds records of at most, one for each primitive of each page, the rows of the capture atlas past its image; and the
 *  pages and nodes the views may list at most, each its share of them, for the descent's mask of pages and its budgets. */
export const MOST_VIEWS = 2048

/** The side of the export's workgroups, in texels (`imprintRasterWgsl.ts`: 8 × 8 a view). */
const EXPORT_TILE = 8

/** The decode of the capture's rows, one a device (its groups follow the buffers they name). */
const imprintDecode = oncePerDevice(createGpuDecode)

/** Storage a copy writes, read when a buffer is made (the GPU globals exist only there). */
const storage = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST

/** The rows the capture holds room for, `views` views at most. */
const rowsFor = (views: number) => clamp(views * ROWS_PER_VIEW, LEAST_ROWS, MOST_ROWS)

/** The flags of the descent's room of nodes for some views (`roomFlagWords`): its queue written at
 *  each count, the rest fixed. */
const roomShape: FlagShape = { queueWords: 0, candCap: 0, nodeBudget: VIEWS_NODE_ROOM }

/** The words of the flags of the descent's room of nodes for `views` views. */
function roomFlagWords(views: number) {
  roomShape.queueWords = entryWords(IMPRINT_DESCENT_SHAPE) * (views + VIEWS_NODE_ROOM)
  return flagShapeWords(roomShape)
}

/** The bytes the capture holds beside the atlases for a capture atlas of `side` texels and `views`
 *  views a frame: the visibility buffer, the table of views, the rows and the descent's room of nodes.
 *  Counted at each image the cache draws (`../frame.ts`, `ensureGpu`): nothing is made. */
export function imprintRasterBytes(side: number, views: number) {
  const rows = rowsFor(views)
  return (
    side * side * 8 +
    imprintTableWords(views) * 4 +
    visibleBytes(rows) +
    rows * PAGE_INFO_STRIDE +
    4 * (DEFORM.at + DEFORM.list + rows) +
    IMPRINT_REQUEST_BYTES +
    4 * roomFlagWords(views)
  )
}

/** The buffers of a capture of a `side` and `views`: made again when either changes. */
function createBuffers(device: GPUDevice, side: number, views: number) {
  const rows = rowsFor(views)
  const make = (label: string, size: number, usage: GPUBufferUsageFlags) =>
    device.createBuffer({
      label: `Trillion3D imprint capture ${label}`,
      size: Math.max(16, size),
      usage,
    })
  const uniforms = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
  const atlas = make('atlas', 16, uniforms)
  device.queue.writeBuffer(atlas, 0, Uint32Array.of(side, 0, 0, 0))
  const uniform = make('uniform', VIS_UNIFORM.words * 4, uniforms)
  const viewport = new Float32Array(VIS_UNIFORM.words)
  viewport[VIS_UNIFORM.at.viewport] = viewport[VIS_UNIFORM.at.viewport + 1] = side
  device.queue.writeBuffer(uniform, 0, viewport)
  const owned = {
    atlas,
    uniform,
    params: make('parameters', IMPRINT_PARAMS.words * 4, uniforms),
    table: make('views', imprintTableWords(views) * 4, storage()),
    counts: make(
      'counters',
      IMPRINT_COUNT_WORDS * 4,
      storage() | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_SRC,
    ),
    work: make('visibility', side * side * 8, storage()),
    visible: make('visible clusters', visibleBytes(rows), storage()),
    pages: make('rows', rows * PAGE_INFO_STRIDE, storage()),
    decodeWork: make('decode work', 4 * (DEFORM.at + DEFORM.list + rows), storage()),
    decodeArgs: make('decode arguments', DECODE_ARGS_BYTES, storage() | GPUBufferUsage.INDIRECT),
  }
  const table = new ArrayBuffer(imprintTableWords(views) * 4)
  const params = new ArrayBuffer(IMPRINT_PARAMS.words * 4)
  return {
    ...owned,
    side,
    views,
    rows,
    /** The table of views as laid before it goes up, and the parameters. */
    table32: { bytes: table, u: new Uint32Array(table), f: new Float32Array(table) },
    params32: { bytes: params, u: new Uint32Array(params), f: new Float32Array(params) },
    dispose() {
      for (const buffer of Object.values(owned)) buffer.destroy()
    },
  }
}
type Buffers = ReturnType<typeof createBuffers>

/** The descent's buffers, which follow the cut they read: its uniform block, its lists, its readout. */
interface Descent {
  readonly block: Uint32Array<ArrayBuffer>
  /** The shape of its flags this capture, written at each (`prepareDescent`). */
  readonly shape: FlagShape
  readonly uniform: GPUBuffer
  readonly args: GPUBuffer
  out?: GPUBuffer
  work?: GPUBuffer
  flags?: RecordTexture
  readonly groups: Record<
    'cut' | 'imprint' | 'arm' | 'rows' | 'export' | 'clearIds' | 'clearSurfaces',
    HeldGroup
  >
}

function createDescent(device: GPUDevice): Descent {
  const args = device.createBuffer({
    label: 'Trillion3D imprint capture descent args',
    size: DAG_ARGS_INITIAL.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(args, 0, DAG_ARGS_INITIAL)
  return {
    block: new Uint32Array(DAG_UNIFORM_BYTES / 4),
    shape: { queueWords: 0, candCap: 0, nodeBudget: 0 },
    uniform: device.createBuffer({
      label: 'Trillion3D imprint capture descent uniform',
      size: DAG_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    args,
    groups: {
      cut: heldGroup(),
      imprint: heldGroup(),
      arm: heldGroup(),
      rows: heldGroup(),
      export: heldGroup(),
      clearIds: heldGroup(),
      clearSurfaces: heldGroup(),
    },
  }
}

/** The resources a group's identity names (`HeldGroup`), in the order its family writes them. */
type Named = readonly unknown[]

/** The bind group `held` keeps over the `count` resources written in its identity's `next`, of `layout`,
 *  made again when one of them moved, its `entries` then made of them: one function of the module, no
 *  closure made at each capture. */
function bound(
  device: GPUDevice,
  held: HeldGroup,
  layout: GPUBindGroupLayout,
  count: number,
  entries: (named: Named) => GPUBindGroupEntry[],
) {
  const { next } = held.identity
  next.length = count
  if (held.identity.moved() || !held.group)
    held.group = device.createBindGroup({
      label: 'Trillion3D imprint capture',
      layout,
      entries: entries(next),
    })
  return held.group
}

/** The buffer and the view named at `k`. */
const bufferAt = (named: Named, k: number) => named[k] as GPUBuffer
const viewAt = (named: Named, k: number) => named[k] as GPUTextureView

/** Each resource named, a buffer, bound at its rank. */
const buffersAt = (named: Named): GPUBindGroupEntry[] =>
  named.map((buffer, binding) => ({ binding, resource: { buffer: buffer as GPUBuffer } }))

/** The descent's cut group over what `groupsOf` names: the clusters, the cut's tables, the
 *  descent's own buffers, the visible list and the clusters' information. */
const cutEntries = (named: Named): GPUBindGroupEntry[] => [
  { binding: 0, resource: viewAt(named, 0) },
  ...dagDescentEntries(
    {
      uniform: bufferAt(named, 2),
      flags: viewAt(named, 3),
      out: bufferAt(named, 4),
      work: bufferAt(named, 5),
    },
    {
      nodes: viewAt(named, 1),
      worlds: viewAt(named, 6),
      frames: viewAt(named, 7),
      cold: viewAt(named, 8),
      tree: viewAt(named, 9),
      previous: viewAt(named, 10),
    },
  ),
  { binding: 11, resource: { buffer: bufferAt(named, 11) } },
  { binding: 12, resource: { buffer: bufferAt(named, 12) } },
]

/** The descent's arming over the work and the arguments `groupsOf` names. */
const armEntries = (named: Named) => dagArmEntries(bufferAt(named, 0), bufferAt(named, 1))

/** The clears over what `encodeClear` names, the views' table then the atlas's targets; the export
 *  over what `encodeExport` names, its work, the table, the identifiers, the depth and the atlas's
 *  side. */
const clearIdsEntries = (named: Named): GPUBindGroupEntry[] => [
  { binding: 1, resource: { buffer: bufferAt(named, 0) } },
  { binding: 2, resource: viewAt(named, 1) },
  { binding: 3, resource: viewAt(named, 2) },
]
const clearSurfacesEntries = (named: Named): GPUBindGroupEntry[] => [
  { binding: 1, resource: { buffer: bufferAt(named, 0) } },
  { binding: 2, resource: viewAt(named, 1) },
  { binding: 3, resource: viewAt(named, 2) },
  { binding: 4, resource: viewAt(named, 3) },
]
const exportEntries = (named: Named): GPUBindGroupEntry[] => [
  { binding: 0, resource: { buffer: bufferAt(named, 0) } },
  { binding: 1, resource: { buffer: bufferAt(named, 1) } },
  { binding: 2, resource: viewAt(named, 2) },
  { binding: 3, resource: viewAt(named, 3) },
  { binding: 4, resource: { buffer: bufferAt(named, 4) } },
]

/** What the decode names, rewritten each frame. */
const decodeInputs = frameRecord({} as DecodeInputs)

/** What a capture reads of the session. */
interface Session {
  cut: NonNullable<WebgpuPagesRuntime['run']['gpuSelection']>
  placements: NonNullable<WebgpuPagesRuntime['vis']['placementGpu']>
  worlds: NonNullable<NonNullable<WebgpuPagesRuntime['rootWorlds']>['worlds']>
  vis: WebgpuPagesRuntime['vis']
  gpu: WebgpuPagesRuntime['gpu']
}

/** What a capture reads of the session, written into `into`; none while one is missing. */
function sessionOf(rt: WebgpuPagesRuntime, into: Session) {
  const { vis, gpu, run } = rt
  const cut = run.gpuSelection,
    placements = vis.placementGpu,
    worlds = rt.rootWorlds?.worlds
  if (
    !cut ||
    !placements ||
    !worlds ||
    !gpu.cache ||
    !vis.concatPos ||
    !vis.concatUv ||
    !vis.concatNrm ||
    !vis.textures ||
    !vis.mapsSampler ||
    !vis.materialTable.view
  )
    return undefined
  into.cut = cut
  into.placements = placements
  into.worlds = worlds
  into.vis = vis
  into.gpu = gpu
  return into
}

/** The descent's arming between two levels: the lists armed, the cut's group bound again. */
function armDescent(
  pass: GPUComputePassEncoder,
  arm: GPUComputePipeline,
  g: { readonly arm: GPUBindGroup; readonly cut: GPUBindGroup },
) {
  pass.setPipeline(arm)
  pass.setBindGroup(0, g.arm)
  pass.dispatchWorkgroups(1)
  pass.setBindGroup(0, g.cut)
}

/** The descent's lists grown for a capture over the cut `tables` whose views may open `nodes` nodes, its uniform block written. */
function prepareDescent(
  device: GPUDevice,
  d: Descent,
  b: Buffers,
  tables: CutTables,
  pageCount: number,
  nodes: number,
) {
  const { descent: info } = tables
  const most = b.views * MOST_VIEWS
  // The flags' shape this capture, into the one the descent holds.
  const { shape } = d
  shape.nodeBudget = viewsNodeBudget(
    nodes,
    Math.min(info.block[viewWord('nodeBudget')]!, most),
    Math.min(info.caps.nodes, most),
  )
  shape.candCap = Math.max(1, Math.min(info.caps.candidates, pageCount, most))
  shape.queueWords = entryWords(IMPRINT_DESCENT_SHAPE) * (b.views + shape.nodeBudget)
  const flagWords = flagShapeWords(shape)
  const listCap = imprintRequestRanks(info.listCap)
  d.out = sizedBuffer(
    device,
    d.out,
    stagedOutputBytes(listCap),
    storage() | GPUBufferUsage.COPY_SRC,
    'imprint capture out',
  )
  d.work = sizedBuffer(
    device,
    d.work,
    4 * (FRAME_COUNTERS + info.blockCount * BLOCK_MASK_WORDS),
    storage(),
    'imprint capture work',
  )
  if (!d.flags || d.flags.capacity < flagWords) {
    d.flags?.texture.destroy()
    d.flags = createRecordTexture(
      device,
      { ...FLAG_TABLE, label: 'Trillion3D imprint capture flags' },
      flagWords,
      GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    )
  }
  writeDescentBlock(device, d, info.block, listCap)
  return listCap
}

/** The descent's uniform block: the main view's `main`, word by word — no view of it is made —, with
 *  the capture's readout ranks `listCap` and the caps of its flags' shape. */
function writeDescentBlock(device: GPUDevice, d: Descent, main: Uint32Array, listCap: number) {
  const W = viewWord,
    { block, shape } = d
  for (let k = 0, words = Math.min(block.length, main.length); k < words; k++) block[k] = main[k]!
  block[W('listCap')] = listCap
  block[W('queueCap')] = shape.queueWords
  block[W('candCap')] = shape.candCap
  block[W('nodeBudget')] = shape.nodeBudget
  // No pyramid, no filter, no placement tree, one root a view (`imprintDescentWgsl.ts`).
  block[W('occlusion')] = 0
  block[W('cullOff')] = 0
  block[W('filterBase')] = 0
  block[W('treeTop')] = 0
  block[W('alwaysCount')] = 0
  block[W('worldCount')] = 1
  device.queue.writeBuffer(d.uniform, 0, block)
}

/** The groups the kernels of the descent, the cull and the rows bind, their resources written in place. */
function groupsOf(device: GPUDevice, d: Descent, b: Buffers, s: Session, t: CutTables) {
  const pipesOf = imprintDescentPipes(device)
  let next = d.groups.cut.identity.next
  next[0] = t.clusters
  next[1] = t.views.nodes
  next[2] = d.uniform
  next[3] = d.flags!.view
  next[4] = d.out!
  next[5] = d.work!
  next[6] = t.views.worlds
  next[7] = t.views.frames
  next[8] = t.cold
  next[9] = t.views.tree
  next[10] = s.cut.previous
  next[11] = b.visible
  next[12] = s.cut.info
  const cut = bound(device, d.groups.cut, pipesOf.prepare.groups[0]!, 13, cutEntries)
  next = d.groups.imprint.identity.next
  next[0] = b.params
  next[1] = b.table
  next[2] = b.counts
  const imprint = bound(device, d.groups.imprint, pipesOf.prepare.groups[1]!, 3, buffersAt)
  next = d.groups.arm.identity.next
  next[0] = d.work!
  next[1] = d.args
  const arm = bound(device, d.groups.arm, pipesOf.arm.groups[0]!, 2, armEntries)
  next = d.groups.rows.identity.next
  next[0] = b.visible
  next[1] = b.pages
  const rows = bound(device, d.groups.rows, imprintEndPipes(device).rows.groups[0]!, 2, buffersAt)
  return { cut, imprint, arm, rows }
}

/** The raster's group over the rows and the table, made again when either moved. */
function createRasterGroup(device: GPUDevice) {
  let bindings: ReturnType<typeof createRasterBindings> | undefined
  let bindingsOf: readonly GPUBuffer[] = []
  const input = {} as GpuRasterInput
  return (b: Buffers, s: Session, ids: GPUTextureView) => {
    if (bindingsOf[0] !== b.work || bindingsOf[1] !== b.table) {
      bindingsOf = [b.work, b.table]
      const pipes = imprintRasterPipes(device)
      bindings = createRasterBindings(
        device,
        { layout: pipes.depth.groups[0]!, entries: pipes.entries },
        b.work,
        () => b.table,
        false,
      )
    }
    const { vis, gpu } = s
    input.indices = gpu.cache!.buffer
    input.positions = vis.concatPos!
    input.pages = b.pages
    input.uniform = b.uniform
    input.uvs = vis.concatUv!
    input.normals = vis.concatNrm!
    input.textures = vis.textures!
    input.sampler = vis.mapsSampler!
    input.material = vis.materialTable.view!
    input.frame = vis.graphFrame.bufferOn(device)
    input.noise = noiseViewOn(device)
    input.idsView = input.depthView = input.hizView = ids
    return bindings!.raster(input)
  }
}

/** The clear pass, before the cull: the rectangle of each view emptied in the capture atlas — no triangle and no depth in the identifiers and
 *  the depth, no albedo, the normal facing the imprint, no emission — so that the raster and what shades it write the texels a surface reached alone. */
function encodeClear(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  d: Descent,
  b: Buffers,
  targets: Targets,
  n: number,
) {
  const end = imprintEndPipes(device)
  const clear = encoder.beginComputePass({ label: 'Trillion3D imprint capture clear' })
  const ids = d.groups.clearIds.identity.next
  ids[0] = b.table
  ids[1] = targets.ids
  ids[2] = targets.depth
  clear.setBindGroup(
    0,
    bound(device, d.groups.clearIds, end.clearIds.groups[0]!, 3, clearIdsEntries),
  )
  clear.setPipeline(end.clearIds.pipeline!)
  clear.dispatchWorkgroups(PAGE_SIZE / EXPORT_TILE, PAGE_SIZE / EXPORT_TILE, n)
  const surfaces = d.groups.clearSurfaces.identity.next
  surfaces[0] = b.table
  surfaces[1] = targets.albedo
  surfaces[2] = targets.normal
  surfaces[3] = targets.emissive
  clear.setBindGroup(
    0,
    bound(device, d.groups.clearSurfaces, end.clearSurfaces.groups[0]!, 4, clearSurfacesEntries),
  )
  clear.setPipeline(end.clearSurfaces.pipeline!)
  clear.dispatchWorkgroups(PAGE_SIZE / EXPORT_TILE, PAGE_SIZE / EXPORT_TILE, n)
  clear.end()
}

/** The cull pass: the views' descent over the cut, the clusters it lists decoded into rows (`imprintDescentWgsl.ts`). */
function encodeCull(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  d: Descent,
  b: Buffers,
  s: Session,
  tables: CutTables,
  n: number,
) {
  const g = groupsOf(device, d, b, s, tables)
  const stages = imprintDescentPipes(device)
  const inputs = decodeInputs
  inputs.visible = b.visible
  inputs.info = s.cut.info
  inputs.rootWorlds = s.worlds
  inputs.placements = s.placements.buffer
  inputs.outputs = s.placements.outputs
  inputs.fades = s.placements.fades
  inputs.pages = b.pages
  inputs.work = b.decodeWork
  inputs.args = b.decodeArgs

  const pass = encoder.beginComputePass({ label: 'Trillion3D imprint capture cull' })
  pass.setBindGroup(0, g.cut)
  pass.setBindGroup(1, g.imprint)
  pass.setPipeline(stages.prepare.pipeline!)
  dispatchRows(pass, ceilDiv(Math.max(n, tables.descent.liveBlocks), WORKGROUP_THREADS))
  pass.setPipeline(stages.levels[0]!.pipeline!)
  // `LEVEL_LANES` threads an entry (`levelWgsl.ts`), as the deeper levels' groups are opened.
  dispatchRows(pass, ceilDiv(n * LEVEL_LANES, WORKGROUP_THREADS))
  for (let level = 1; level < tables.descent.levels; level++) {
    armDescent(pass, stages.arm.pipeline!, g)
    pass.setPipeline(stages.levels[level % 3]!.pipeline!)
    pass.dispatchWorkgroupsIndirect(d.args, DAG_ARGS.queues[level % 3]!)
  }
  armDescent(pass, stages.arm.pipeline!, g)
  pass.setPipeline(stages.close.pipeline!)
  pass.dispatchWorkgroups(1)
  pass.setPipeline(stages.emit.pipeline!)
  pass.dispatchWorkgroupsIndirect(d.args, DAG_ARGS.cand)
  pass.setPipeline(stages.done.pipeline!)
  pass.dispatchWorkgroups(1)
  imprintDecode(device).encode(pass, RASTER_PASS_MAIN, inputs)
  const end = imprintEndPipes(device)
  pass.setPipeline(end.rows.pipeline!)
  pass.setBindGroup(0, g.rows)
  dispatchRows(pass, ceilDiv(b.rows, WORKGROUP_THREADS))
  pass.end()
}

/** The raster pass: the rows drawn into the visibility buffer, depth then identifiers. */
function encodeRaster(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  b: Buffers,
  group: GPUBindGroup,
) {
  encoder.clearBuffer(b.work)
  const raster = encoder.beginComputePass({ label: 'Trillion3D imprint capture raster' })
  raster.setBindGroup(0, group)
  const phases = imprintRasterPipes(device)
  raster.setPipeline(phases.depth.pipeline!)
  raster.dispatchWorkgroupsIndirect(b.counts, IMPRINT_COUNT.args * 4)
  raster.setPipeline(phases.ids.pipeline!)
  raster.dispatchWorkgroupsIndirect(b.counts, IMPRINT_COUNT.args * 4)
  raster.end()
}

/** The export pass: the buffer into the capture atlas's identifiers and depth over each view's rectangle, and the views into the rows past the atlas. */
function encodeExport(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  d: Descent,
  b: Buffers,
  targets: Targets,
  n: number,
) {
  const end = imprintEndPipes(device)
  const exported = encoder.beginComputePass({ label: 'Trillion3D imprint capture export' })
  const next = d.groups.export.identity.next
  next[0] = b.work
  next[1] = b.table
  next[2] = targets.ids
  next[3] = targets.depth
  next[4] = b.atlas
  exported.setBindGroup(
    0,
    bound(device, d.groups.export, end.exportIds.groups[0]!, 5, exportEntries),
  )
  exported.setPipeline(end.exportIds.pipeline!)
  exported.dispatchWorkgroups(PAGE_SIZE / EXPORT_TILE, PAGE_SIZE / EXPORT_TILE, n)
  exported.setPipeline(end.exportViews.pipeline!)
  exported.dispatchWorkgroups(n)
  exported.end()
}

/** What the raster keeps between two images: the buffers of the views' pages and the descent's, the views of an image and their
 *  order (`collectViews`, `writeImprintViews`), and the cache's pages it draws, its descent's copy marked with (`encodeImprintRequests`). */
interface RasterHeld {
  buffers?: Buffers
  descent?: Descent
  readonly sources: ImprintViewSource[]
  readonly order: number[]
  readonly marks: number[]
}

/** A view of `pages` for each rank in the cut of their primitives, in `sources`, and which pages they are, in `drawn`: how many. A
 *  page whose views would pass `most` waits for a later image, whole, a mesh's primitives being one surface to its imprints; a page
 *  that alone passes it draws what fits, or it would hold every page behind it for ever. */
function collectViews(
  sources: ImprintViewSource[],
  drawn: number[],
  pages: Parameters<ImprintRaster['draw']>[2],
  views: Parameters<ImprintRaster['draw']>[3],
  most: number,
  ranksOf: (placement: number) => readonly number[],
) {
  // Both written in place, cut to their count: emptied by `length = 0`, each gave its store back
  // and the next write made one, at each capture.
  let count = 0,
    pagesDrawn = 0
  for (let at = 0; at < pages.length; at++) {
    const ranks = ranksOf(pages[at]!.placement)
    if (!ranks.length) continue
    if (count > 0 && count + ranks.length > most) break
    const taken = Math.min(ranks.length, most)
    for (let k = 0; k < taken; k++) sources[count++] = { view: views[at]!, place: ranks[k] }
    drawn[pagesDrawn++] = at
  }
  if (sources.length !== count) sources.length = count
  if (drawn.length !== pagesDrawn) drawn.length = pagesDrawn
  return count
}

/** The views `held.sources` (`n` of them) of the cache's pages `held.marks` drawn into `targets`: the views' table and parameters written, then the
 *  descent's clear, the cull — its requests copied, marked with the pages —, the raster and the export. */
function encodeViews(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  held: RasterHeld,
  rasterGroup: ReturnType<typeof createRasterGroup>,
  s: NonNullable<ReturnType<typeof sessionOf>>,
  tables: NonNullable<ReturnType<NonNullable<ReturnType<typeof sessionOf>>['cut']['cutTables']>>,
  targets: Targets,
) {
  const { sources, order, marks } = held
  const n = sources.length
  if (held.buffers?.side !== targets.side || held.buffers.views !== targets.viewRows) {
    held.buffers?.dispose()
    held.buffers = createBuffers(device, targets.side, targets.viewRows)
  }
  const b = held.buffers
  // The table of views in the order of their placements.
  writeImprintViews(b.table32, sources, order)
  const d = (held.descent ??= createDescent(device))
  device.queue.writeBuffer(b.table, 0, b.table32.bytes, 0, imprintTableWords(n) * 4)
  const { params32 } = b
  params32.u[IMPRINT_PARAMS.at.views] = n
  params32.u[IMPRINT_PARAMS.at.rowCap] = b.rows
  params32.f[IMPRINT_PARAMS.at.threshold] = imprintPixelError(rt)
  device.queue.writeBuffer(b.params, 0, params32.bytes)
  const listCap = prepareDescent(
    device,
    d,
    b,
    tables,
    s.cut.pageCount,
    nodesOfViews(rt.layout.selectionRoots, sources),
  )
  encodeClear(device, encoder, d, b, targets, n)
  encodeCull(device, encoder, d, b, s, tables, n)
  encodeImprintRequests(rt.run, device, encoder, d.out!, listCap, marks)
  encodeImprintRowCount(rt, device, encoder, b.counts, b.rows)
  encodeRaster(device, encoder, b, rasterGroup(b, s, targets.ids))
  encodeExport(device, encoder, d, b, targets, n)
  return b
}

/** Gives back what the raster holds. */
function disposeHeld(held: RasterHeld) {
  held.buffers?.dispose()
  const d = held.descent
  d?.uniform.destroy()
  d?.args.destroy()
  d?.out?.destroy()
  d?.work?.destroy()
  d?.flags?.texture.destroy()
  held.buffers = held.descent = undefined
}

/** Whether every stage of the raster of `rt` on `device` is compiled, as a function: its pipes started at its first call, a
 *  failure handed to `failed`, each one not compiled swapped in (`compiledOrSwapped`) — asked while the session loads, its first
 *  image waiting for it; after it started, no frame held, a barrier waiting for it, its landing drawing the view again —; read no
 *  more, nor any list of them made, once all are compiled, a pipeline made staying made (`PreparedPipeline.ready`). */
function imprintPipesCompiled(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  failed: (error: unknown) => void,
) {
  let pipes: ReturnType<typeof startImprintPipes> | undefined
  let compiledAll = false
  return () => {
    if (compiledAll) return true
    pipes ??= startImprintPipes(device, failed)
    // Every stage is swapped in, each missing one now: the capture draws only once all are compiled.
    let compiled = imprintDecode(device).ready
    for (const { prepared } of pipes)
      if (!compiledOrSwapped(device, prepared, rt.run.gate, CAUSE.programLanded)) compiled = false
    return (compiledAll = compiled)
  }
}

/**
 * The raster of the imprints' views of the session `rt` on `device`. `ranksOf` is the ranks, in the cut's
 * tables, of the roots a placement of the cache stands for, one for each primitive of its mesh, none where the cut holds none.
 */
export function createImprintRaster(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  ranksOf: (placement: number) => readonly number[],
): ImprintRaster {
  let failure: unknown
  const held: RasterHeld = { sources: [], order: [], marks: [] }
  const rasterGroup = createRasterGroup(device)
  const drawn: number[] = []
  const session = {} as Session
  const compiled = imprintPipesCompiled(rt, device, (error) => void (failure ??= error))
  compiled()

  return joined({
    asking: () => imprintsAsking(rt.run),
    ready: (placement) => ranksOf(placement).length > 0 && compiled() && !!sessionOf(rt, session),
    get failure() {
      return failure
    },
    draw(encoder, targets, pages, views) {
      const s = sessionOf(rt, session)
      const tables = s?.cut.cutTables()
      if (!s || !tables || !compiled()) return undefined
      if (!collectViews(held.sources, drawn, pages, views, targets.viewRows, ranksOf))
        return undefined
      const { marks } = held
      for (let at = 0; at < drawn.length; at++) marks[at] = pages[drawn[at]!]!.page
      if (marks.length !== drawn.length) marks.length = drawn.length
      const b = encodeViews(rt, device, encoder, held, rasterGroup, s, tables, targets)
      return {
        pages: drawn,
        rows: b.pages,
        rowCount: b.rows,
        classKeys: presentClassKeys(rt.vis.imprintClasses),
      }
    },
    dispose() {
      disposeHeld(held)
      releaseImprintRequests(rt.run)
      releaseImprintRowCount(rt.run)
    },
  })
}
