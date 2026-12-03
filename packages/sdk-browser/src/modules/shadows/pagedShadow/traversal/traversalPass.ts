/**
 * THE SHADOW VIEWS' DESCENT ENCODED (`traversalWgsl.ts`), at the head of the raster's first compute
 * pass (`../render/renderEncode.ts`), as the camera's cut encodes its own (`../../../../geometry/dag/encode.ts`):
 * the views listed, queue 0 written, the levels a resident page needs reached — level 0 flat, every
 * later level on what the one before it deposited, its arguments armed in the pass —, then the pages
 * it listed handed to the casters' kernel (`PAGED_SHADOW_RENDER_COUNT_LISTED`), which dispatches on them.
 * With the occlusion, the nodes the previous frame's pyramid hid are judged again in the second
 * compute pass of a view pass, once the pyramid is built over what its first raster drew
 * (`encodePagedShadowDescentPost`): the held nodes, then every level again on those seen, the pages they
 * list handed to the casters' kernel behind the first's.
 *
 * Its lists are the camera's cut's, laid for its views: the descent array — three words an entry, the
 * entry, its placement, its view — of queue 0's entries for each view and the nodes it opens; the
 * listed pages, each once (`candAppend`), as many as the packed pages; the nodes held for the post
 * pass, four words each, as many as the descent array's entries; its readout, the requests, as the
 * cut's (`../../../../geometry/dag/readoutWords.ts`), copied back to the streaming (`requests.ts`).
 * The nodes it opens are held to the cut's cap of nodes (`cutMaxNodes`): a frame past it draws what
 * fit.
 */
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { COMPUTE, computeBufferEntry } from '../../../../gpu/core/computeBindings.ts'
import { createRecordTexture } from '../../../../gpu/core/recordTexture.ts'
import { sizedBuffer } from '../../../../gpu/core/sizedBuffer.ts'
import { dispatchRows, WORKGROUP_THREADS } from '../../../../gpu/dispatch/grid.ts'
import { LEVEL_LANES } from '../../../../geometry/dag/shader/levelWgsl.ts'
import type { CutTables } from '../../../../geometry/dag/cut/cutReaders.ts'
import { FLAG_TABLE } from '../../../../geometry/dag/cut/cutTables.ts'
import { copiedWords } from '../../../../geometry/dag/readoutWords.ts'
import { dagBindEntries, dagDescentEntries } from '../../../../geometry/dag/shader/bindings.ts'
import {
  DAG_ARGS,
  DAG_ARGS_INITIAL,
  dagArmEntries,
  dagArmPipe,
} from '../../../../geometry/dag/shader/armWgsl.ts'
import { BLOCK_MASK_WORDS, FRAME_COUNTERS } from '../../../../geometry/dag/shader/floorWgsl.ts'
import { CULL_MIN_LOD_OFF, DAG_UNIFORM_BYTES } from '../../../../geometry/dag/shader/viewsWgsl.ts'
import {
  OCCLUSION_TREE_STALE,
  OCCLUSION_TWO_PASS,
} from '../../../../geometry/dag/shader/occlusionWgsl.ts'
import { viewWord } from '../../../../geometry/dag/viewLayout.ts'
import { entryWords } from '../../../../geometry/dag/shader/descentShape.ts'
import {
  flagSectionStart,
  flagShapeWords,
  type FlagShape,
} from '../../../../geometry/dag/flagSections.ts'
import { pagedShadowComputePipe } from '../../../../lighting/shadows/pagedShadow/passKit.ts'
import {
  pagedShadowBindGroupEntries,
  pagedShadowBindGroupLayoutEntries,
  pagedShadowFrameSetHeld,
  pagedShadowPerFrameSet,
  type PagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import {
  createWebgpuBindIdentity,
  type WebgpuBindIdentity,
} from '../../../../gpu/bind/bindIdentity.ts'
import {
  PAGED_SHADOW_LIGHT_WORDS,
  PAGED_SHADOW_RENDER_LIGHT_BYTES,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowOcclusionEntries } from '../occlusion/occlusionPass.ts'
import {
  follows,
  markDrawn,
  markEncoded,
  type BornMark,
  type Marked,
} from '../../../../geometry/dag/bornMarks.ts'
import { commitEncoderOnSubmit } from '../../../../gpu/core/frameRetire.ts'
import {
  PAGED_SHADOW_RENDER_FIRST_SLOT,
  pagedShadowRenderParamsEntry,
} from '../render/renderParams.ts'
import {
  PAGED_SHADOW_DESCENT_ENTRY,
  PAGED_SHADOW_DESCENT_SHAPE,
  PAGED_SHADOW_DESCENT_SPECS,
  pagedShadowDescentWgsl,
} from './traversalWgsl.ts'
import { uniformBuffer } from '../../../../gpu/core/uniformBlock.ts'
import {
  descents,
  releasePagedShadowDescent,
} from '../../../../lighting/shadows/pagedShadow/setHeld.ts'

const LABEL = 'pagedShadow.descent'

/** What the descent reads of the cut (`CutTables`): its tables at the culling's bindings and what a
 *  descent beside it is laid out by. */
export interface PagedShadowDescentScene {
  tables: CutTables['views'] & { cold: GPUTextureView; previous: GPUTextureView }
  info: CutTables['descent']
  /** The cut's kept poses (`GpuSelection.poses.kept`): the placements made since the maps' pyramid
   *  was drawn are counted there (`descentBorn`, `keepDescentBorn`); none, every one is. */
  kept?: Marked
}

/** The descent's sizes for a frame: queue 0's entries a view, the views at most (a map and a mip of
 *  it with a page to draw), the lights of the frame, the nodes it may open, the pages it may list. */
export interface DescentSizes {
  views: number
  lights: number
  nodeBudget: number
  candCap: number
}

/** The descent's pipes on `layout`'s paged shadow map tables: its kernels on its two groups — the levels and the
 *  post pass's held nodes on a third, the occlusion's, for the sight of a node —, its arming kernel
 *  on its own at the list words of its `work`, its counters first (`dagArmPipe`). */
export function pagedShadowDescentPipes(device: GPUDevice, layout: PagedShadowLayout) {
  const code = pagedShadowDescentWgsl(layout)
  // The culling's group, the bindings the descent reads: its tables, the poses the previous image
  // drew, its uniform block, its flags, its readout and its work.
  const used = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  const groups = [
    dagBindEntries().filter((entry) => used.has(entry.binding)),
    [
      pagedShadowRenderParamsEntry(0),
      ...pagedShadowBindGroupLayoutEntries(PAGED_SHADOW_DESCENT_SPECS, COMPUTE),
      computeBufferEntry(4, 'storage', COMPUTE),
      computeBufferEntry(8, 'read-only-storage', COMPUTE),
    ],
  ]
  const sighted = [...groups, pagedShadowOcclusionEntries()]
  const pipe = (entry: string, of = groups) =>
    pagedShadowComputePipe(device, `${LABEL}.${entry}`, code, entry, of)
  const arm = dagArmPipe()
  return {
    views: pipe(PAGED_SHADOW_DESCENT_ENTRY.views),
    prepare: pipe(PAGED_SHADOW_DESCENT_ENTRY.prepare),
    classes: pipe(PAGED_SHADOW_DESCENT_ENTRY.classes),
    cellClasses: pipe(PAGED_SHADOW_DESCENT_ENTRY.cellClasses),
    levels: PAGED_SHADOW_DESCENT_ENTRY.levels.map((entry) => pipe(entry, sighted)),
    postPrepare: pipe(PAGED_SHADOW_DESCENT_ENTRY.postPrepare),
    postNodes: pipe(PAGED_SHADOW_DESCENT_ENTRY.postNodes, sighted),
    close: pipe(PAGED_SHADOW_DESCENT_ENTRY.close),
    arm: pagedShadowComputePipe(
      device,
      `${LABEL}.${PAGED_SHADOW_DESCENT_ENTRY.arm}`,
      code,
      PAGED_SHADOW_DESCENT_ENTRY.arm,
      arm.groups,
      arm.constants,
    ),
  }
}
type DescentPipes = ReturnType<typeof pagedShadowDescentPipes>

/** A set's descent: its pipes, its uniform block, its lists and their groups. */
export interface PagedShadowDescent {
  device: GPUDevice
  pipes?: DescentPipes
  uniform: GPUBuffer
  block: Uint32Array<ArrayBuffer>
  flags?: ReturnType<typeof createRecordTexture>
  out?: GPUBuffer
  work?: GPUBuffer
  args: GPUBuffer
  /** Its culling and arming groups, made again when what they bind moves; its paged shadow map group, once a
   *  frame set (`pagedShadowPerFrameSet`). */
  culling: WebgpuBindIdentity
  groups?: { culling: GPUBindGroup; arm: GPUBindGroup }
  pagedShadowSets: PagedShadowPerFrameSet<GPUBindGroup>
  pagedShadow?: GPUBindGroup
  /** The raster's lists its paged shadow map group was made over, set before it is asked. */
  lists?: PagedShadowDescentLists
  /** Its readout's ranks and its uniform's caps this frame. */
  listCap: number
  queueCap: number
  /** Where the frame's lights lie in its `work`, in bytes, and how many bytes they take
   *  (`clearPagedShadowDescent`). */
  lightsAt: number
  lightBytes: number
  /** The word its views' list starts at in its `work` (`clearPagedShadowDescent`), and the one the pages it
   *  lists start at in its flags (`flagSectionStart`, section 1: the candidates read them there). */
  viewBase: number
  listedBase: number
}

/** The descent of `res` on `device`, made the first time. */
function descentOf(res: PagedShadowResources, device: GPUDevice): PagedShadowDescent {
  let d = descents.get(res)
  if (d?.device === device) return d
  if (d) releasePagedShadowDescent(res)
  const args = device.createBuffer({
    label: `${LABEL}.args`,
    size: DAG_ARGS_INITIAL.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(args, 0, DAG_ARGS_INITIAL)
  d = {
    device,
    uniform: uniformBuffer(device, `${LABEL}.uniform`, DAG_UNIFORM_BYTES),
    block: new Uint32Array(DAG_UNIFORM_BYTES / 4),
    args,
    culling: createWebgpuBindIdentity(),
    pagedShadowSets: pagedShadowFrameSetHeld<GPUBindGroup>(),
    listCap: 0,
    queueCap: 0,
    lightsAt: 0,
    lightBytes: 0,
    viewBase: 0,
    listedBase: 0,
  }
  descents.set(res, d)
  return d
}

/** The bytes the descent's lists ask for `sizes` beyond what they hold. */
export function pagedShadowDescentGrowth(
  res: PagedShadowResources,
  scene: PagedShadowDescentScene,
  sizes: DescentSizes,
) {
  const d = descents.get(res)
  const { flags, out, work } = listBytes(scene, sizes)
  return (
    Math.max(0, flags - (d?.flags?.bytes ?? 0)) +
    Math.max(0, out - (d?.out?.size ?? 0)) +
    Math.max(0, work - (d?.work?.size ?? 0))
  )
}

/** What `listBytes` gives, and the flags' shape it read them at: rewritten by each call, read at once. */
const listed = { queueCap: 0, flags: 0, out: 0, work: 0, viewBase: 0, lightBase: 0 }
const flagShape: FlagShape = { queueWords: 0, candCap: 0, nodeBudget: 0 }

/** The descent's queue words — every view's queue 0 and the entries no budget bounds, then the
 *  nodes it opens — and its lists' bytes: its flags (the queue, the listed pages and the nodes held
 *  for the post pass, as many as the queue's entries; their shape in `flagShape`), its readout, its
 *  work (the frame counters, the views' list, the frame's lights, the pages' mask, the placement
 *  tree's classes behind the word that says they are made: `counterBase`). */
function listBytes(
  { info }: PagedShadowDescentScene,
  { views, lights, nodeBudget, candCap }: DescentSizes,
) {
  const queueCap = entryWords(PAGED_SHADOW_DESCENT_SHAPE) * (info.entries * views + nodeBudget)
  flagShape.queueWords = queueCap
  flagShape.candCap = candCap
  flagShape.nodeBudget = nodeBudget
  listed.queueCap = queueCap
  listed.flags = 4 * flagShapeWords(flagShape)
  listed.out = 4 * copiedWords(info.listCap)
  listed.work =
    4 *
    (FRAME_COUNTERS +
      1 +
      views +
      PAGED_SHADOW_LIGHT_WORDS * lights +
      info.blockCount * BLOCK_MASK_WORDS +
      1 +
      treeNodes(info))
  listed.viewBase = FRAME_COUNTERS
  listed.lightBase = FRAME_COUNTERS + 1 + views
  return listed
}

/** The nodes of the placement tree the descent walks, none without one: its cells, then its groups. */
const treeNodes = ({ tree }: PagedShadowDescentScene['info']) =>
  tree ? tree.cells + tree.groups : 0

/** The raster's lists the descent uses: the parameters' window, the counters and the placements'
 *  words, which it binds, and the frame's lights, which it copies into its `work` (`RenderListGroups`,
 *  the object the paged shadow map group is held under, made again when one of them moved). */
export interface PagedShadowDescentLists {
  params: GPUBufferBinding
  lights: GPUBuffer
  counts: GPUBuffer
  rootWords: GPUBuffer
}

/**
 * The descent of `res` made ready for a frame of `sizes`: its pipes, its lists grown, its uniform
 * block written — the main view's (`CutTables.descent.block`), the descent's caps in place of the
 * cut's, the two-pass occlusion where the previous frame's pyramid is kept, no filter —, its groups made again when what they bind
 * moved, where its views' list and its listed pages start written (`viewBase`, `listedBase`). Returns the descent.
 */
export function preparePagedShadowDescent(
  res: PagedShadowResources,
  device: GPUDevice,
  scene: PagedShadowDescentScene,
  sizes: DescentSizes,
  lists: PagedShadowDescentLists,
  twoPass: boolean,
) {
  const d = descentOf(res, device)
  const { info, tables } = scene
  d.pipes ??= pagedShadowDescentPipes(device, res.layout)
  const bytes = listBytes(scene, sizes)
  const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
  d.out = sizedBuffer(device, d.out, bytes.out, storage, `${LABEL}.out`)
  d.work = sizedBuffer(device, d.work, bytes.work, storage, `${LABEL}.work`)
  const records = bytes.flags / 4
  if (!d.flags || d.flags.capacity < records) {
    d.flags?.texture.destroy()
    d.flags = createRecordTexture(
      device,
      { ...FLAG_TABLE, label: `${LABEL}.flags` },
      records,
      GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    )
  }
  d.listCap = info.listCap
  d.queueCap = bytes.queueCap
  d.lightsAt = 4 * bytes.lightBase
  d.lightBytes = PAGED_SHADOW_RENDER_LIGHT_BYTES * sizes.lights
  d.viewBase = bytes.viewBase
  d.listedBase = flagSectionStart(1, flagShape)
  writeBlock(d, info, sizes, twoPass, descentBorn(res, scene))
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const next = d.culling.next
  next[0] = d.out
  next[1] = d.work
  next[2] = d.flags.view
  next[3] = d.args
  next[4] = d.uniform
  next[5] = tables.nodes
  next[6] = tables.frames
  next[7] = tables.worlds
  next[8] = tables.tree
  next[9] = tables.cold
  next[10] = tables.previous
  if (next.length !== 11) next.length = 11
  if (d.culling.moved() || !d.groups) d.groups = cullingGroups(d, tables)
  // The paged shadow map group over the frame set's tables and the raster's lists, made again when one of them
  // moved (`lists` is the object the raster holds its list groups in).
  d.lists = lists
  d.pagedShadow = pagedShadowPerFrameSet(d.pagedShadowSets, res, pagedShadowGroup, d, lists)
  return d
}

/** The uniform block: the main view's, with the descent's caps — its queue, its listed pages, the
 *  nodes it opens, its readout's ranks —, its occlusion (`descentOcclusion`), no cull turned off but
 *  the too-coarse leaves' (`CULL_MIN_LOD_OFF`), no filter. */
function writeBlock(
  d: PagedShadowDescent,
  info: PagedShadowDescentScene['info'],
  sizes: DescentSizes,
  twoPass: boolean,
  bornFirst: number,
) {
  const W = viewWord
  // The cut's words copied one by one: no view of its block is made a frame.
  const words = Math.min(d.block.length, info.block.length)
  for (let k = 0; k < words; k++) d.block[k] = info.block[k]!
  d.block[W('queueCap')] = d.queueCap
  d.block[W('candCap')] = sizes.candCap
  d.block[W('nodeBudget')] = sizes.nodeBudget
  d.block[W('listCap')] = d.listCap
  descentOcclusion(d.block, info.block, twoPass, bornFirst)
  // The camera's switch of the too-coarse leaves' cull (`cutMinLodCulling`) is the shadow views' too; the
  // other culls the host turned off are the camera's alone.
  d.block[W('cullOff')] &= CULL_MIN_LOD_OFF
  d.block[W('filterBase')] = 0
  d.device.queue.writeBuffer(d.uniform, 0, d.block)
}

/**
 * The occlusion of the descent's block `block`, from the camera's `camera` (#1618 I5, the camera's
 * rule, `bornSince`): the two-pass occlusion where the previous frame's pyramid is kept (`twoPass`);
 * the camera's tree fitted late (`OCCLUSION_TREE_STALE`), whose cells' boxes are not their members',
 * every view's (`testCell`); the first rank of the placements the maps' pyramid did not see
 * (`bornFirst`, `descentBorn`) in place of the camera's, whose pyramid is drawn at other images.
 */
export function descentOcclusion(
  block: Uint32Array,
  camera: Uint32Array,
  twoPass: boolean,
  bornFirst: number,
) {
  const W = viewWord
  const stale = camera[W('occlusion')]! & OCCLUSION_TREE_STALE
  block[W('occlusion')] = stale | (twoPass ? OCCLUSION_TWO_PASS : 0)
  block[W('bornFirst')] = bornFirst
}

/** The first rank of the placements the kept pyramid of `res`'s maps did not see: those made since
 *  the frame that drew it was submitted (`keepDescentBorn`), counted by the cut's kept poses whatever
 *  views drew between — the main view's frames with no map, a side view's (`../../../../geometry/dag/bornMarks.ts`);
 *  the first, every placement, where they do not count them yet (a cut made anew, the set's first). */
export function descentBorn(res: PagedShadowResources, { kept }: PagedShadowDescentScene) {
  const born = res.occlusion?.born
  return born && kept && follows(kept, born) ? born.bornFirst : 0
}

/** Each set's commit and what each encoder took of its mark (`keepDescentBorn`), made once a set:
 *  no closure an image. The cut's kept poses held weakly: a cut let go before the submit goes. */
type BornCommits = {
  readonly byEncoder: WeakMap<GPUCommandEncoder, { kept: WeakRef<Marked>; pending: BornMark }>
  readonly commit: (encoder: GPUCommandEncoder) => void
}
const bornCommits = new WeakMap<BornMark, BornCommits>()

/** The commit of `born`: the mark the submitted encoder took at its encode, applied. */
function bornCommitsOf(born: BornMark) {
  let made = bornCommits.get(born)
  if (made) return made
  const byEncoder: BornCommits['byEncoder'] = new WeakMap()
  made = {
    byEncoder,
    commit(encoder) {
      const taken = byEncoder.get(encoder),
        kept = taken?.kept.deref()
      if (kept) markDrawn(kept, born, taken!.pending)
    },
  }
  bornCommits.set(born, made)
  return made
}

/** The maps' pyramid of this frame, its tables copied (`keepOcclusionTables`), sees the placements
 *  made before now, its encode (`markEncoded`), and stands once `encoder` is submitted (`markDrawn`). */
export function keepDescentBorn(
  encoder: GPUCommandEncoder,
  res: PagedShadowResources,
  { kept }: PagedShadowDescentScene,
) {
  const born = res.occlusion?.born
  if (!born || !kept || !res.occlusion!.copied) return
  const { byEncoder, commit } = bornCommitsOf(born)
  byEncoder.set(encoder, { kept: new WeakRef(kept), pending: markEncoded(kept) })
  commitEncoderOnSubmit(encoder, commit)
}

/** The descent's culling group — the cut's tables at the culling's bindings, its uniform block, its
 *  flags, readout and work — and its arming group. */
function cullingGroups(d: PagedShadowDescent, tables: PagedShadowDescentScene['tables']) {
  const { device } = d
  const pipes = d.pipes!
  const culling = device.createBindGroup({
    label: `${LABEL}.culling`,
    layout: pipes.views.groups[0]!,
    entries: dagDescentEntries(
      { uniform: d.uniform, flags: d.flags!.view, out: d.out!, work: d.work! },
      tables,
    ),
  })
  const arm = device.createBindGroup({
    label: `${LABEL}.arm`,
    layout: pipes.arm.groups[0]!,
    entries: dagArmEntries(d.work!, d.args),
  })
  return { culling, arm }
}

/** The descent's paged shadow map group over the tables of `res.current` and the raster's lists `d.lists`. */
function pagedShadowGroup(res: PagedShadowResources, d: PagedShadowDescent) {
  const { params, counts, rootWords } = d.lists!
  return d.device.createBindGroup({
    label: `${LABEL}.pagedShadow`,
    layout: d.pipes!.views.groups[1]!,
    entries: [
      { binding: 0, resource: params },
      ...pagedShadowBindGroupEntries(res, PAGED_SHADOW_DESCENT_SPECS),
      { binding: 4, resource: { buffer: counts } },
      { binding: 8, resource: { buffer: rootWords } },
    ],
  })
}

/** The views' count cleared and the frame's lights copied into the work (`descentLight`), out of the
 *  pass: the views kernel counts from none, over the lights as this frame wrote them. */
export function clearPagedShadowDescent(encoder: GPUCommandEncoder, d: PagedShadowDescent) {
  encoder.clearBuffer(d.work!, d.viewBase * 4, 4)
  encoder.copyBufferToBuffer(d.lists!.lights, 0, d.work!, d.lightsAt, d.lightBytes)
}

/** What a descent is encoded for: the lights of the frame, whose maps list the views, and the views
 *  at most (`DescentSizes.views`), which queue 0 holds the roots of. */
export interface PagedShadowDescentExtent {
  lights: number
  views: number
}

/** The arming kernel in `pass`, then the culling group back in place: the kernels that follow bind it. */
function arm(pass: GPUComputePassEncoder, d: PagedShadowDescent) {
  const pipeline = d.pipes!.arm.pipeline
  if (!pipeline) return
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, d.groups!.arm)
  pass.dispatchWorkgroups(1)
  pass.setBindGroup(0, d.groups!.culling)
}

/**
 * The descent in `pass` for `extent` over `info`'s levels: the views, queue 0, the placement tree's
 * classes (a workgroup a group, then a workgroup a cell: a cell is judged by what it holds, untested
 * until both kernels ran), the levels, and the close, which hands the casters' kernel its pages; the
 * casters' dispatch reads its arguments from `descent.args` (`DAG_ARGS.cand`), armed last.
 * `occlusion` is the group of the previous frame's pyramid and tables, which the levels judge a
 * node by, or a blank one.
 */
export function encodePagedShadowDescent(
  pass: GPUComputePassEncoder,
  d: PagedShadowDescent,
  info: PagedShadowDescentScene['info'],
  extent: PagedShadowDescentExtent,
  occlusion: GPUBindGroup,
) {
  const pipes = d.pipes!
  const seeds = info.rootSlots * extent.views
  const { views, prepare, close } = pipes
  const first = pipes.levels[0]!.pipeline
  if (!views.pipeline || !prepare.pipeline || !first || !close.pipeline) return
  pass.setBindGroup(0, d.groups!.culling)
  pass.setBindGroup(1, d.pagedShadow!, PAGED_SHADOW_RENDER_FIRST_SLOT)
  pass.setBindGroup(2, occlusion)
  pass.setPipeline(views.pipeline)
  dispatchRows(pass, ceilDiv(Math.max(1, extent.lights), WORKGROUP_THREADS))
  pass.setPipeline(prepare.pipeline)
  dispatchRows(pass, ceilDiv(Math.max(1, seeds, info.liveBlocks), WORKGROUP_THREADS))
  const { classes, cellClasses } = pipes
  if (info.tree && classes.pipeline && cellClasses.pipeline) {
    pass.setPipeline(classes.pipeline)
    dispatchRows(pass, info.tree.groups)
    pass.setPipeline(cellClasses.pipeline)
    dispatchRows(pass, Math.max(1, info.tree.cells))
  }
  pass.setPipeline(first)
  // `LEVEL_LANES` threads an entry (`levelWgsl.ts`), as the deeper levels' groups are opened.
  dispatchRows(pass, ceilDiv(Math.max(1, seeds) * LEVEL_LANES, WORKGROUP_THREADS))
  encodeLevels(pass, d, 1, info.levels, PAGED_SHADOW_RENDER_FIRST_SLOT)
  arm(pass, d)
  pass.setPipeline(close.pipeline)
  pass.setBindGroup(1, d.pagedShadow!, PAGED_SHADOW_RENDER_FIRST_SLOT)
  pass.dispatchWorkgroups(1)
}

/** Levels `first` up to `end` of the descent in `pass`, each on the arguments armed from what the
 *  level before it deposited, the paged shadow map group at `offset`. */
function encodeLevels(
  pass: GPUComputePassEncoder,
  d: PagedShadowDescent,
  first: number,
  end: number,
  offset: readonly number[],
) {
  const { levels } = d.pipes!
  for (let level = first; level < end; level++) {
    arm(pass, d)
    const pipeline = levels[level % levels.length]!.pipeline
    if (!pipeline) continue
    pass.setPipeline(pipeline)
    pass.setBindGroup(1, d.pagedShadow!, offset)
    pass.dispatchWorkgroupsIndirect(d.args, DAG_ARGS.queues[level % 3]!)
  }
}

/**
 * The descent's post pass in `pass`, once the pyramid is built over what the first raster of the
 * view pass whose parameters lie at `offset` drew: the pass opened, the nodes held for it judged
 * again by `occlusion`, the group of this frame's pyramid and tables — those of this view pass's
 * maps, seen ones entering queue 0 —, every level again on them (`info.levels`), and the close,
 * which hands the casters' kernel the pages they listed, behind those of the main pass.
 */
export function encodePagedShadowDescentPost(
  pass: GPUComputePassEncoder,
  d: PagedShadowDescent,
  info: PagedShadowDescentScene['info'],
  occlusion: GPUBindGroup,
  offset: readonly number[],
) {
  const { postPrepare, postNodes, close } = d.pipes!
  if (!postPrepare.pipeline || !postNodes.pipeline || !close.pipeline) return
  pass.setBindGroup(0, d.groups!.culling)
  pass.setBindGroup(1, d.pagedShadow!, offset)
  pass.setBindGroup(2, occlusion)
  pass.setPipeline(postPrepare.pipeline)
  pass.dispatchWorkgroups(1)
  arm(pass, d)
  pass.setPipeline(postNodes.pipeline)
  pass.setBindGroup(1, d.pagedShadow!, offset)
  pass.dispatchWorkgroupsIndirect(d.args, DAG_ARGS.postNodes)
  encodeLevels(pass, d, 0, info.levels, offset)
  arm(pass, d)
  pass.setPipeline(close.pipeline)
  pass.setBindGroup(1, d.pagedShadow!, offset)
  pass.dispatchWorkgroups(1)
}

/** The casters' dispatch argument the descent armed: a thread a listed page (`DAG_ARGS.cand`). */
export const PAGED_SHADOW_DESCENT_LISTED_ARGS = DAG_ARGS.cand
