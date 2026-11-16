/**
 * THE RASTER ENCODED (`renderPass.ts`): its groups — over the scene's rows and the lists, made again
 * when one of them moved, and over the VSM tables once a frame set —, then the candidates and, for
 * each view pass (`renderViewPasses.ts`), one compute pass — its views, its cull over every caster
 * and every listed mip view, the bin — and one raster pass, a draw a tier: one cull and
 * one raster over every view of a pass. With the occlusion
 * culling and a previous frame to test against, the cull is its first, and the pass goes on:
 * the pyramid built over what it drew (`encodeVsmPyramid`), a
 * second compute pass — the second cull over the records the first held back, the bin — and a
 * second raster pass.
 */
import { standInBuffer, standInTexture } from '../../../../gpu/core/standIns.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { dispatchRows, WORKGROUP_THREADS } from '../../../../gpu/dispatch/grid.ts'
import type { HeldGroup } from '../../../../gpu/bind/bindIdentity.ts'
import { sequentialEntries } from '../../../../gpu/core/computeBindings.ts'
import { oncePerSharedDevice } from '../../../../gpu/core/deviceTenure.ts'
import type { PreparedPipeline } from '../../../../lighting/deferred/fullscreen.ts'
import { vsmBufferGroup, type VsmComputePipe } from '../../../../lighting/shadows/vsm/passKit.ts'
import { vsmBindGroupEntries, vsmPerFrameSet, type VsmResources } from '../../../../lighting/shadows/vsm/resources.ts'
import type { VsmShadowTessellation } from '../../../displacement/shadows/engine.ts'
import { vsmRenderCullSpecs } from './renderCullWgsl.ts'
import { vsmRenderBinSpecs } from './renderBinWgsl.ts'
import { VSM_RENDER_VIEWS_SPECS } from './renderViewsWgsl.ts'
import { vsmSoftwareSpecs } from './renderSoftwareWgsl.ts'
import { VSM_RENDER_WORLD_GROUP } from './renderCandidatesWgsl.ts'
import {
  vsmRenderFragmentSpecs,
  VSM_RENDER_RASTER_SHARED_SPECS,
  VSM_RENDER_RASTER_VERTEX_SPECS,
} from './renderRasterWgsl.ts'
import { vsmCullMarks } from './renderParamsWgsl.ts'
import {
  VSM_RENDER_ARGS_BIN,
  VSM_RENDER_ARGS_CULL,
  VSM_RENDER_ARGS_DRAW,
  VSM_RENDER_ARGS_POST,
  VSM_RENDER_ARGS_SOFTWARE,
  VSM_RENDER_ARGS_SOFTWARE_ALL,
  VSM_RENDER_ARGS_SOFTWARE_STATIC,
  VSM_RENDER_COUNT_PASS,
  VSM_RENDER_COUNT_WORDS,
  vsmCountWords,
  type VsmListName,
  vsmRenderTiersDrawn,
  vsmSoftwareMerged,
  vsmSoftwareOverdraw,
  vsmViewsLaid,
} from '../../../../lighting/shadows/vsm/bytes/renderBytes.ts'
import { VSM_RENDER_FIRST_SLOT, VSM_RENDER_PARAMS_BYTES } from './renderParams.ts'
import { RASTER_PASS_MAIN, RASTER_PASS_POST } from '../../../../visibility/raster/contract.ts'
import {
  renderCulls,
  vsmRenderCandidatesCopiesPipe,
  type VsmRenderContext,
  type VsmRenderCullPipes,
} from './renderPipes.ts'
import type { VsmThrottleState } from '../../../../lighting/shadows/vsm/throttle.ts'
import type { VsmRenderScene } from './renderPass.ts'
import {
  clearVsmDescent,
  encodeVsmDescent,
  encodeVsmDescentPost,
  VSM_DESCENT_LISTED_ARGS,
  type VsmDescent,
  type VsmDescentScene,
} from '../../../../lighting/shadows/vsm/traversal/traversalPass.ts'
import {
  atlasTiers,
  beginAtlas,
  copyOutAtlas,
  drawAtlas,
  poolTiers,
  type AtlasFrame,
  type AtlasCall,
  type AtlasPasses,
} from '../../classic/atlas/atlasRaster.ts'
import { ATLAS_RASTER_BINDING } from '../../classic/atlas/atlasTileWgsl.ts'
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { arrayView } from '../../../../gpu/core/textureViews.ts'
import {
  encodeVsmPyramid,
  prepareVsmPyramid,
  frameParity,
  type VsmOcclusionContext,
} from '../../../../lighting/shadows/vsm/occlusion/occlusionPass.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** What the candidates read of the main view's filter while it has none — one word, which
 *  `filterBase` 0 says no one reads —, and of the clusters' edges while the cut names none (an
 *  edge of none, the hardware raster's): one a device. */
const noFilter = oncePerSharedDevice((device: GPUDevice) =>
  standInBuffer(device, 'Trillion3D shadow casters no filter', 4, GPUBufferUsage.STORAGE),
)

/** The occlusion's group of a cull with no pyramid to test against (`vsmRenderCull`): a texel of
 *  each table, which no test of that cull reads — its kind skips them —, one set a device, a group a
 *  layout. */
const blankOcclusion = oncePerSharedDevice((device: GPUDevice) => {
  const texel = (format: GPUTextureFormat, layers?: number) =>
    standInTexture(device, 'Trillion3D shadow occlusion blank', format).createView(
      layers ? { dimension: '2d-array' } : {},
    )
  return { pyramid: texel('r32float', 1), table: texel('r32uint') }
})
const blankGroups = new WeakMap<GPUBindGroupLayout, GPUBindGroup>()
function noOcclusionGroup(device: GPUDevice, layout: GPUBindGroupLayout) {
  let group = blankGroups.get(layout)
  if (group) return group
  const { pyramid, table } = blankOcclusion(device)
  group = device.createBindGroup({
    label: 'Trillion3D shadow occlusion blank',
    layout,
    entries: [0, 1, 2, 3].map((binding) => ({ binding, resource: binding ? table : pyramid })),
  })
  blankGroups.set(layout, group)
  return group
}

/** The candidates' group over the camera cut's tables (`VsmRenderScene.world`) — its cold words and
 *  frame words, its clusters' hot records, its placements' worlds and previous poses —, the bits of
 *  the main view's filter and the shadow views' descent's flags `listed`, held in `held` on `layout`
 *  (`VSM_RENDER_WORLD_GROUP`): made again only when the layout, the cut's tables or the flags moved
 *  — another cut, a table grown, a world packed or let go. */
export function vsmWorldGroup(
  device: GPUDevice,
  held: HeldGroup,
  layout: GPUBindGroupLayout,
  world: VsmRenderScene['world'],
  listed: GPUTextureView,
) {
  const { next } = held.identity,
    filter = world.filter?.buffer ?? noFilter(device)
  next[0] = layout
  next[1] = world.cold
  next[2] = world.frames
  next[3] = filter
  next[4] = world.clusters
  next[5] = world.worlds
  // The previous poses: the worlds themselves where the cut names none (every pose stood still).
  next[6] = world.previous ?? world.worlds
  next[7] = listed
  next.length = 8
  if (held.identity.moved())
    held.group = device.createBindGroup({
      layout,
      entries: sequentialEntries([
        world.cold,
        world.frames,
        { buffer: filter },
        world.clusters,
        world.worlds,
        next[6] as GPUTextureView,
        listed,
      ]),
    })
  return held.group!
}

/** The groups over the scene's rows and the lists: the candidates', the views', the cull's, the
 *  bin's and the arguments', with the parameters' window, the counters and the sorted records the
 *  tessellation reads. */
export interface RenderListGroups {
  params: GPUBufferBinding
  lights: GPUBuffer
  counts: GPUBuffer
  /** The placements' words, which the shadow views' descent reads too. */
  rootWords: GPUBuffer
  sorted: GPUBuffer
  cand: GPUBindGroup
  /** The candidates' pipe of a session that draws copies of models' instances that fade
   *  (`VsmRenderScene.copies`, `vsmRenderCandidatesCopiesPipe`), and its group 0 over the
   *  placements' records too; none otherwise. */
  candCopies?: { pipe: VsmComputePipe; group: GPUBindGroup }
  /** The casters' closing kernels' group 0, over the stats buffer they flag an overflow in. */
  done: GPUBindGroup
  views1: GPUBindGroup
  cull1: GPUBindGroup
  bin1: GPUBindGroup
  args: GPUBindGroup
}

/** The raster's groups over the VSM tables of a frame set (`rasterTables`), and with the occlusion
 *  its culls' groups over the pyramid and the kept tables: the previous frame set's for the first,
 *  this one's for the second. */
export interface RasterTables {
  views0: GPUBindGroup
  cull0: GPUBindGroup
  bin0: GPUBindGroup
  raster1: GPUBindGroup
  /** The pool raster's group 1 of a classic frame, over the atlas buffer `bias` (`classicRaster1`):
   *  made the first classic frame of the set, again when the atlas buffer is. */
  classic?: { bias: GPUBuffer; raster1: GPUBindGroup }
  /** The software half's group 1 (`renderSoftwareWgsl.ts`): over the pool's slice 0, and over its
   *  static slice where the set has one. */
  software: [all: GPUBindGroup, staticLayer?: GPUBindGroup]
  occlusion?: [first: GPUBindGroup, second: GPUBindGroup]
}

/**
 * WHAT A SET'S RASTER WORKS WITH AT A FRAME (`vsmRasterWork`), held on its context as the set's frames
 * hold theirs (`frameScratch`, `../../../../lighting/shadows/vsm/frame/vsmEncode.ts`): one object a context, written again at each
 * frame and read only while that frame is encoded. `encodeVsmRender` (`renderPass.ts`) writes the
 * frame: the set, its groups (`renderGroups`), the camera cut's group, the scene, the lists'
 * arguments, the view passes and the most maps one holds, the lights and views the descent is encoded
 * for (it is their extent, `VsmDescentExtent`), the throttle, whether no caster is drawn, the descent
 * and its cut, the occlusion's context with whether its pyramid is built anew and whether the previous
 * frame's is kept, a classic frame's atlas. `vsmEncodeRaster` writes, on a frame it draws, what it
 * derives of them: whether the culls are two, their pipelines, the tessellation, the software half's
 * page rows, the views laid, the tiers drawn, the pool raster's group and the atlas's passes.
 */
export interface VsmRasterWork {
  ctx: VsmRenderContext
  res: VsmResources
  /** The raster's groups at the frame (`renderGroups`): over the scene's rows and the lists, over the
   *  VSM tables of the frame set. */
  groups: { lists: RenderListGroups; tables: RasterTables }
  world: GPUBindGroup
  scene: Pick<
    VsmRenderScene,
    'pageGroup' | 'decode' | 'tiers' | 'tessellation' | 'pageCompute' | 'hardwareEdge'
  >
  args: GPUBuffer
  passes: number
  mostMaps: number
  lights: number
  views: number
  throttle: VsmThrottleState | undefined
  empty: boolean
  descent: VsmDescent
  info: VsmDescentScene['info']
  occlusion: VsmOcclusionContext | undefined
  fullUpdate: boolean
  keptPyramid: boolean
  atlas: AtlasFrame | undefined
  twoPass: boolean
  culls: VsmRenderCullPipes
  tessellation: VsmShadowTessellation | undefined
  pageCompute: GPUBindGroup | undefined
  lay: number
  drawn: readonly number[]
  poolBias: GPUBindGroup
  atlasPasses: AtlasPasses | undefined
}

/** The raster's work of `ctx` (`VsmRasterWork`), made at its first frame. */
export const vsmRasterWork = (ctx: VsmRenderContext): VsmRasterWork =>
  (ctx.work ??= {
    ctx,
    res: undefined as never,
    groups: { lists: undefined as never, tables: undefined as never },
    world: undefined as never,
    scene: undefined as never,
    args: undefined as never,
    passes: 0,
    mostMaps: 0,
    lights: 0,
    views: 0,
    throttle: undefined,
    empty: false,
    descent: undefined as never,
    info: undefined as never,
    occlusion: undefined,
    fullUpdate: false,
    keptPyramid: false,
    atlas: undefined,
    twoPass: false,
    culls: undefined as never,
    tessellation: undefined,
    pageCompute: undefined,
    lay: 0,
    drawn: [],
    poolBias: undefined as never,
    atlasPasses: undefined,
  })

/** Whether what the list groups bind moved since they were made: the scene's rows, the lists
 *  `b` and the `stats` buffer. `ctx.bound` compares them alone, and holds them after. */
function rowsMoved(
  ctx: VsmRenderContext,
  scene: VsmRenderScene,
  b: Record<VsmListName, GPUBuffer>,
  stats: GPUBuffer,
) {
  const next = ctx.bound.next
  next[0] = scene.info
  next[1] = scene.rootWords
  next[2] = scene.rootBoxes
  next[3] = scene.casters
  next[4] = b.params
  next[5] = b.views
  next[6] = b.candidates
  next[7] = b.counts
  next[8] = b.records
  next[9] = b.sorted
  next[10] = b.args
  next[11] = b.lights
  next[12] = scene.edges
  next[13] = stats
  next[14] = scene.copies
  next.length = 15
  return ctx.bound.moved()
}

/** The groups over the scene's rows and the lists `b` (`RenderListGroups`). */
function listGroups(
  ctx: VsmRenderContext,
  scene: VsmRenderScene,
  b: Record<VsmListName, GPUBuffer>,
  stats: GPUBuffer,
): RenderListGroups {
  const params = { buffer: b.params, size: VSM_RENDER_PARAMS_BYTES }
  const group = (layout: GPUBindGroupLayout, buffers: (GPUBuffer | GPUBufferBinding)[]) =>
    vsmBufferGroup(ctx.device, layout, buffers)
  const { views, lights, candidates, counts, records, sorted, args } = b
  const cand = [
    params,
    scene.info,
    scene.rootWords,
    scene.rootBoxes,
    scene.casters,
    candidates,
    counts,
    // A cut that names no edges hands the candidates a word of none: every cluster hardware's.
    scene.edges ?? noFilter(ctx.device),
  ]
  const pipe = scene.copies && vsmRenderCandidatesCopiesPipe(ctx.device)
  return {
    params,
    lights,
    counts,
    rootWords: scene.rootWords,
    sorted,
    cand: group(ctx.candidates.groups[0], cand),
    candCopies: pipe && { pipe, group: group(pipe.groups[0], [...cand, scene.copies!]) },
    done: group(ctx.candidatesDone.groups[0], [params, scene.casters, counts, stats]),
    views1: group(ctx.views.groups[1], [params, views, counts, lights]),
    cull1: group(ctx.cull.groups[1], [params, views, candidates, counts, records]),
    bin1: group(ctx.bin.groups[1], [params, counts, records, sorted]),
    args: group(ctx.args.cull.groups[0], [params, counts, args, stats]),
  }
}

/** The occlusion's groups of the frame set of `res.current`: the pyramid, every level, and the kept
 *  tables of the previous set (the first cull) and of this one (the second). */
function occlusionGroups(res: VsmResources, ctx: VsmRenderContext): RasterTables['occlusion'] {
  const { occlusion, kept } = res
  if (!occlusion || !kept) return undefined
  const pyramid = arrayView(occlusion.pyramid)
  const parity = frameParity(res)
  const group = (k: number) =>
    ctx.device.createBindGroup({
      layout: ctx.cullFirst.groups[2],
      entries: [
        { binding: 0, resource: pyramid },
        { binding: 1, resource: kept[k].table.createView() },
        { binding: 2, resource: kept[k].marks.createView() },
        { binding: 3, resource: kept[k].rects.createView() },
      ],
    })
  return [group(1 - parity), group(parity)]
}

/** The software half's group 1 on `layout` (`vsmSoftwareSpecs`): the sorted records, the page table,
 *  the pool's slice `slice` — the one its entry writes — or, with none (`vsmSoftwareMerged`), both
 *  slices, the uniforms, the parameters' window `params` and, on a device with a storage buffer past
 *  those (`vsmViewsLaid`), the projection data. */
function softwareGroup(
  res: VsmResources,
  ctx: VsmRenderContext,
  layout: GPUBindGroupLayout,
  params: GPUBufferBinding,
  slice?: number,
) {
  const specs = vsmSoftwareSpecs(
    !vsmViewsLaid(ctx.device),
    slice === undefined,
    vsmSoftwareOverdraw(ctx.device, res.layout.overdraw),
  )
  return ctx.device.createBindGroup({
    layout,
    entries: [
      ...sequentialEntries([{ buffer: ctx.buffers.sorted! }]),
      ...vsmBindGroupEntries(
        res,
        slice === undefined ? specs : specs.filter((spec) => spec.resource !== 'pagePool'),
      ),
      ...(slice === undefined ? [] : [{ binding: 2, resource: { buffer: res.pagePool[slice]! } }]),
      { binding: 4, resource: params },
    ],
  })
}

/** The raster's groups over the tables of `res.current`, and the sorted records of `ctx` its raster
 *  draws (`vsmPerFrameSet`). */
function rasterTables(res: VsmResources, ctx: VsmRenderContext): RasterTables {
  const { device } = ctx,
    params = ctx.groups!.params,
    cached = res.layout.cacheEnabled,
    merged = vsmSoftwareMerged(device)
  const group = (layout: GPUBindGroupLayout, specs: Parameters<typeof vsmBindGroupEntries>[1]) =>
    device.createBindGroup({ layout, entries: vsmBindGroupEntries(res, specs) })
  return {
    software: [
      softwareGroup(res, ctx, ctx.software.all.groups[1]!, params, merged ? undefined : 0),
      cached && ctx.software.static
        ? softwareGroup(res, ctx, ctx.software.static.groups[1]!, params, 1)
        : undefined,
    ],
    occlusion: occlusionGroups(res, ctx),
    views0: group(ctx.views.groups[0], VSM_RENDER_VIEWS_SPECS),
    cull0: group(ctx.cull.groups[0], vsmRenderCullSpecs(vsmCullMarks(device))),
    bin0: group(ctx.bin.groups[0], vsmRenderBinSpecs(vsmCullMarks(device))),
    raster1: poolRasterGroup(ctx, res, ctx.noBias),
  }
}

/** The pool raster's group 1 over the tables of `res.current`, its depth bias read from `bias`: zeros in a frame of virtual shadow maps, the atlas buffer in a classic one. */
function poolRasterGroup(ctx: VsmRenderContext, res: VsmResources, bias: GPUBuffer) {
  return ctx.device.createBindGroup({
    layout: ctx.raster.layout1,
    entries: [
      ...sequentialEntries([{ buffer: ctx.buffers.sorted! }]),
      ...vsmBindGroupEntries(res, VSM_RENDER_RASTER_VERTEX_SPECS),
      ...vsmBindGroupEntries(res, vsmRenderFragmentSpecs(res.layout)),
      ...vsmBindGroupEntries(res, VSM_RENDER_RASTER_SHARED_SPECS),
      { binding: ATLAS_RASTER_BINDING, resource: { buffer: bias } },
    ],
  })
}

/** The raster's groups this frame, written into its work's (`VsmRasterWork.groups`): those over the
 *  scene's rows and the lists made again only when one of them moved, those over the VSM tables once
 *  a frame set. */
export function renderGroups(
  ctx: VsmRenderContext,
  res: VsmResources,
  scene: VsmRenderScene,
  lists: Record<VsmListName, GPUBuffer>,
) {
  if (rowsMoved(ctx, scene, lists, res.stats) || !ctx.groups)
    ctx.groups = listGroups(ctx, scene, lists, res.stats)
  const { groups } = vsmRasterWork(ctx)
  groups.lists = ctx.groups
  groups.tables = vsmPerFrameSet(ctx.tables, res, rasterTables, ctx, ctx.groups)
  return groups
}

/** The shadow views' descent (`encodeVsmDescent`) under the occlusion group `occlusion`, the
 *  candidates' kernel over the pages it listed — dispatched on the argument it armed —, then the
 *  kernel that closes their list, in `pass`: the work's groups and camera cut's tables, the first
 *  slot's parameters. */
function encodeCandidates(
  pass: GPUComputePassEncoder,
  work: VsmRasterWork,
  occlusion: GPUBindGroup,
) {
  const { ctx, groups, world, descent } = work
  // The frame's lights and views are the extent the descent is encoded for.
  encodeVsmDescent(pass, descent, work.info, work, occlusion)
  encodeCasters(pass, ctx, groups.lists, world, descent, ctx.candidatesDone)
}

/** @internal The candidates' kernel over the pages the descent listed — dispatched on the argument
 *  it armed —, then the kernel `done` that closes their list, in `pass`. */
export function encodeCasters(
  pass: GPUComputePassEncoder,
  ctx: VsmRenderContext,
  lists: RenderListGroups,
  world: GPUBindGroup,
  descent: VsmDescent,
  done: VsmComputePipe,
) {
  // A session that draws copies measures a copy that fades to its whole copy's centre once that
  // variant is compiled, off the frame; until then, as a session of no copy does.
  const copies = lists.candCopies,
    prepared = copies?.pipe.prepared.start()
  const ready = !!prepared?.ready
  const candidates = ready ? prepared.get() : ctx.candidates.pipeline
  const closing = done.pipeline
  if (!candidates || !closing) return
  pass.setPipeline(candidates)
  pass.setBindGroup(0, ready ? copies!.group : lists.cand, VSM_RENDER_FIRST_SLOT)
  pass.setBindGroup(VSM_RENDER_WORLD_GROUP, world)
  pass.dispatchWorkgroupsIndirect(descent.args, VSM_DESCENT_LISTED_ARGS)
  pass.setPipeline(closing)
  pass.setBindGroup(0, lists.done, VSM_RENDER_FIRST_SLOT)
  pass.dispatchWorkgroups(1)
}

/** One view pass's compute work in `pass`, its parameters at `offset`: the lights with pages to draw
 *  among the frame's `lights` (`renderViewsWgsl.ts`), the cull's arguments and the cull over every
 *  candidate and listed light — the occlusion's first (`first`, over its group of the previous frame's
 *  pyramid and tables) or the one with no test —, then the bin (`encodeBin`). The argument kernels
 *  run a thread each, directly: they write `args`, bound as storage, and a dispatch may not read its
 *  arguments from a buffer it binds writable (one usage scope). */
function encodeViewPass(
  pass: GPUComputePassEncoder,
  ctx: VsmRenderContext,
  { lists, tables }: ReturnType<typeof renderGroups>,
  args: GPUBuffer,
  offset: readonly number[],
  lights: number,
  first: boolean,
  culls: VsmRenderCullPipes,
  lay: number,
) {
  const views = ctx.views.pipeline
  const cullArgs = ctx.args.cull.pipeline
  const cull = (first ? culls.cullFirst : culls.cull).pipeline
  if (!views || !cullArgs || !cull) return
  pass.setPipeline(views)
  pass.setBindGroup(0, tables.views0)
  pass.setBindGroup(1, lists.views1, offset)
  dispatchRows(pass, ceilDiv(lights, WORKGROUP_THREADS))
  pass.setPipeline(cullArgs)
  pass.setBindGroup(0, lists.args, offset)
  pass.dispatchWorkgroups(1)
  pass.setPipeline(cull)
  pass.setBindGroup(0, tables.cull0)
  pass.setBindGroup(1, lists.cull1, offset)
  pass.setBindGroup(2, mainSight(ctx, tables, first))
  pass.dispatchWorkgroupsIndirect(args, VSM_RENDER_ARGS_CULL * 4)
  if (lay > 0) encodeLayViews(pass, ctx, lists, tables, offset, lay)
  encodeBin(pass, ctx, lists, tables, args, offset)
}

/** The views of the pass's maps laid in the sorted list for the software raster, which binds no
 *  projection data (`vsmRenderLayViews`): a thread a map, `maps` at most; once a view pass, the
 *  second bin finding them laid. */
function encodeLayViews(
  pass: GPUComputePassEncoder,
  ctx: VsmRenderContext,
  lists: RenderListGroups,
  tables: RasterTables,
  offset: readonly number[],
  maps: number,
) {
  const lay = ctx.layViews.pipeline
  if (!lay) return
  pass.setPipeline(lay)
  pass.setBindGroup(0, tables.bin0)
  pass.setBindGroup(1, lists.bin1, offset)
  dispatchRows(pass, ceilDiv(maps, WORKGROUP_THREADS))
}

/** The group the first cull and the descent's levels judge by (group 2): the previous frame's pyramid
 *  and tables while they are kept (`twoPass`), else a blank one. */
function mainSight(ctx: VsmRenderContext, tables: RasterTables, twoPass: boolean) {
  return twoPass ? tables.occlusion![0] : noOcclusionGroup(ctx.device, ctx.cull.groups[2]!)
}

/** The bin's arguments — the bins' reserve, the draws, the software half's groups — and the bin, over the
 *  records the last cull stored. */
function encodeBin(
  pass: GPUComputePassEncoder,
  ctx: VsmRenderContext,
  lists: RenderListGroups,
  tables: RasterTables,
  args: GPUBuffer,
  offset: readonly number[],
) {
  const binArgs = ctx.args.bin.pipeline
  const bin = ctx.bin.pipeline
  if (!binArgs || !bin) return
  pass.setPipeline(binArgs)
  pass.setBindGroup(0, lists.args, offset)
  pass.dispatchWorkgroups(1)
  pass.setPipeline(bin)
  pass.setBindGroup(0, tables.bin0)
  pass.setBindGroup(1, lists.bin1, offset)
  pass.dispatchWorkgroupsIndirect(args, VSM_RENDER_ARGS_BIN * 4)
}

/** The software half (`renderSoftwareWgsl.ts`) in a compute pass of its own, after the hardware raster
 *  pass that drew the records beside it: a group a record the bin sorted first (`encodeSoftware`), then the
 *  patches of the displaced surfaces the tessellation listed, diced and rastered the same way (`tessellation`). It
 *  writes the pool as the raster pass before it does, by an atomic max: the order of the two is free,
 *  and both are done before the occlusion's pyramid reads what they drew. */
function encodeSoftwarePass(
  encoder: GPUCommandEncoder,
  label: GPUComputePassDescriptor,
  ctx: VsmRenderContext,
  tables: RasterTables,
  args: GPUBuffer,
  offset: readonly number[],
  pageCompute: GPUBindGroup,
  post: boolean,
  tessellation?: VsmShadowTessellation,
) {
  const pass = encoder.beginComputePass(label)
  encodeSoftware(pass, ctx, tables, args, offset, pageCompute)
  tessellation?.dice(pass, post, pageCompute)
  pass.end()
}

/** The software half's dispatches: one group a record of either layer, the dynamic layer's into the
 *  pool's slice 0 and the static layer's into the static slice, where the device grants it
 *  (`vsmSoftwareMerged`); else a group a record of the dynamic layer's into slice 0, then, where the
 *  set has a static slice, a group a record of the static layer's into it. */
function encodeSoftware(
  pass: GPUComputePassEncoder,
  ctx: VsmRenderContext,
  tables: RasterTables,
  args: GPUBuffer,
  offset: readonly number[],
  pageCompute: GPUBindGroup,
) {
  const [all, staticLayer] = tables.software
  const software = ctx.software.all.pipeline
  const staticSoftware = ctx.software.static?.pipeline
  if (!software || (ctx.software.static && !staticSoftware)) return
  pass.setPipeline(software)
  pass.setBindGroup(0, pageCompute)
  pass.setBindGroup(1, all, offset)
  if (!ctx.software.static) {
    pass.dispatchWorkgroupsIndirect(args, VSM_RENDER_ARGS_SOFTWARE_ALL * 4)
    return
  }
  pass.dispatchWorkgroupsIndirect(args, VSM_RENDER_ARGS_SOFTWARE * 4)
  if (!staticLayer) return
  pass.setPipeline(staticSoftware!)
  pass.setBindGroup(1, staticLayer, offset)
  pass.dispatchWorkgroupsIndirect(args, VSM_RENDER_ARGS_SOFTWARE_STATIC * 4)
}

/** The occlusion's second half of the culls in `pass`: their arguments — a thread a record the first
 *  held back, a thread a caster the descent's post pass found —, the post cull over those casters
 *  and the second over those records, both against this frame's pyramid and kept tables, then the
 *  bin. */
function encodeSecondCull(
  pass: GPUComputePassEncoder,
  ctx: VsmRenderContext,
  { lists, tables }: ReturnType<typeof renderGroups>,
  args: GPUBuffer,
  offset: readonly number[],
  culls: VsmRenderCullPipes,
) {
  const secondArgs = ctx.args.second.pipeline
  const post = culls.cullPost.pipeline
  const second = culls.cullSecond.pipeline
  if (!secondArgs || !post || !second) return
  pass.setPipeline(secondArgs)
  pass.setBindGroup(0, lists.args, offset)
  pass.dispatchWorkgroups(1)
  pass.setBindGroup(0, tables.cull0)
  pass.setBindGroup(1, lists.cull1, offset)
  pass.setBindGroup(2, tables.occlusion![1])
  pass.setPipeline(post)
  pass.dispatchWorkgroupsIndirect(args, VSM_RENDER_ARGS_POST * 4)
  pass.setPipeline(second)
  pass.dispatchWorkgroupsIndirect(args, VSM_RENDER_ARGS_CULL * 4)
  encodeBin(pass, ctx, lists, tables, args, offset)
}

const rasterDepth: GPURenderPassDepthStencilAttachment = frameRecord({
  view: undefined as never,
  depthClearValue: 0,
  depthLoadOp: 'clear',
  depthStoreOp: 'discard',
})
/** The raster's descriptor, held: its label and its depth target are those of the pass. */
const RASTER: GPURenderPassDescriptor = {
  colorAttachments: [],
  depthStencilAttachment: rasterDepth,
}

/** One view pass's raster: one drawIndirect a tier of `tiers` named by `drawn`, of its sorted
 *  records, into the window-sized dummy `target`. The records the tessellation took are left undrawn:
 *  their patches are rastered in software (`encodeSoftwarePass`). */
function encodeRaster(
  encoder: GPUCommandEncoder,
  label: string,
  tiers: readonly PreparedPipeline<GPURenderPipeline>[],
  drawn: readonly number[],
  target: GPUTextureView,
  pageGroup: GPUBindGroup,
  raster1: GPUBindGroup,
  args: GPUBuffer,
) {
  RASTER.label = label
  rasterDepth.view = target
  const raster = encoder.beginRenderPass(RASTER)
  raster.setBindGroup(0, pageGroup)
  raster.setBindGroup(1, raster1)
  for (const t of drawn) {
    const tier = tiers[t].get()
    if (!tier) continue
    raster.setPipeline(tier)
    raster.drawIndirect(args, (VSM_RENDER_ARGS_DRAW + 4 * t) * 4)
  }
  raster.end()
}

/** The descent and the candidates alone, in a compute pass of their own: what counts the casters
 *  of a frame that has room for none, the descent with no occlusion to judge by (a blank group). */
function encodeCountOnly(encoder: GPUCommandEncoder, work: VsmRasterWork) {
  const { ctx } = work
  const pass = encoder.beginComputePass(ctx.passes.pass(0).cull)
  encodeCandidates(pass, work, mainSight(ctx, work.groups.tables, false))
  pass.end()
}

/** The counters a view pass owns, cleared before each pass after the first (`VSM_RENDER_COUNT_PASS`
 *  on). */
function clearPassCounts(encoder: GPUCommandEncoder, counts: GPUBuffer) {
  encoder.clearBuffer(
    counts,
    VSM_RENDER_COUNT_PASS * 4,
    (VSM_RENDER_COUNT_WORDS - VSM_RENDER_COUNT_PASS) * 4,
  )
}

/** The view pass `p`: its cull and bin in one compute pass, its raster, the software half and, with the occlusion's two culls, the second half. */
function encodeOneViewPass(encoder: GPUCommandEncoder, work: VsmRasterWork, p: number) {
  const { ctx, groups, scene, args, tessellation, pageCompute, twoPass } = work
  const each = ctx.passes.pass(p)
  if (p) clearPassCounts(encoder, groups.lists.counts)
  tessellation?.begin(encoder, false)
  const pass = encoder.beginComputePass(each.cull)
  if (!p) {
    encodeCandidates(pass, work, mainSight(ctx, groups.tables, twoPass))
    scene.decode(pass, RASTER_PASS_MAIN)
  }
  encodeViewPass(pass, ctx, groups, args, each.offset, work.lights, twoPass, work.culls, work.lay)
  // The records the pass listed are cut into patches, to be rastered by the software half's pass.
  tessellation?.compute(
    pass,
    false,
    groups.lists,
    each.offset,
    mainSight(ctx, groups.tables, twoPass),
  )
  pass.end()
  rasterCall(encoder, work, each.raster, 'first')
  // The software half after the hardware raster, over the same sorted records.
  if (pageCompute)
    encodeSoftwarePass(
      encoder,
      each.software,
      ctx,
      groups.tables,
      args,
      each.offset,
      pageCompute,
      false,
      tessellation,
    )
  if (twoPass) encodeSecondHalf(encoder, work, each)
}

/** What the raster calls of a frame read (`rasterCall`), written into `work`: the tiers drawn, the
 *  pool raster's group — its depth biased by the atlas buffer's words on a classic frame, as the
 *  patches' windows read them —, and a classic frame's atlas passes over the atlas's tiers of those
 *  (`beginAtlas`), none while one of its pipelines compiles. */
function beginRaster(encoder: GPUCommandEncoder, work: VsmRasterWork) {
  const { ctx, scene, atlas } = work
  work.drawn = vsmRenderTiersDrawn(scene.tiers)
  const { tables } = work.groups
  const bias = atlas?.buffer
  work.poolBias = bias ? classicRaster1(ctx, work.res, tables, bias) : tables.raster1
  scene.tessellation?.bias(bias ?? ctx.noBias)
  work.atlasPasses =
    atlas && beginAtlas(encoder, ctx.atlas!, work.res, atlas, ctx.buffers, atlasTiers(work.drawn))
}

/** The pool raster's group 1 of a classic frame, its depth bias read from the atlas buffer `bias`:
 *  held with the frame set's tables (`RasterTables.classic`), made again when the atlas buffer is. */
function classicRaster1(
  ctx: VsmRenderContext,
  res: VsmResources,
  tables: RasterTables,
  bias: GPUBuffer,
) {
  if (tables.classic?.bias !== bias)
    tables.classic = { bias, raster1: poolRasterGroup(ctx, res, bias) }
  return tables.classic!.raster1
}

/**
 * A raster call of a frame's view pass (its first or second: `AtlasCall`), over the records its cull
 * kept: into the pool; or, on a classic frame, into the atlas (`beginAtlas`), its voxel rows — and
 * every row while the atlas pipelines compile — into the pool. The atlas's tiles join the pool after
 * each call the occlusion pyramid is built over (`twoPass`), else once, at the frame's end.
 */
function rasterCall(
  encoder: GPUCommandEncoder,
  work: VsmRasterWork,
  label: string,
  call: AtlasCall,
) {
  const { ctx, scene, args, drawn, poolBias, atlasPasses } = work
  const { tiers } = ctx.raster
  if (!atlasPasses) {
    encodeRaster(encoder, label, tiers, drawn, ctx.target, scene.pageGroup, poolBias, args)
    return
  }
  drawAtlas(encoder, atlasPasses, call, scene.pageGroup)
  if (work.twoPass) copyOutAtlas(encoder, atlasPasses, call)
  const voxels = poolTiers(drawn)
  if (voxels.length)
    encodeRaster(encoder, label, tiers, voxels, ctx.target, scene.pageGroup, poolBias, args)
}

/**
 * The frame's raster, over the set's `work` as the frame wrote it: the counters cleared, the shadow
 * views' descent and the candidates over the pages it listed, the camera cut's tables bound by its
 * group, the list of casters they close decoded by the scene's decode; then each of its view passes
 * — one at least, the maps being some —, its views, cull and bin in one compute pass and its draws in
 * one raster pass, the counters of a pass cleared before it (`VSM_RENDER_COUNT_PASS` on); with the
 * occlusion's two culls (its context, the previous frame's pyramid kept), the pyramid built after its
 * first raster, then the descent's post pass, the casters it finds, its second cull and bin and
 * raster. With no caster (`empty`), the descent and the candidates in a pass of their own, which
 * count them, and nothing else. The throttle: the cull also counts the clusters per map.
 */
export function vsmEncodeRaster(encoder: GPUCommandEncoder, work: VsmRasterWork) {
  const { ctx, groups, scene, throttle } = work
  work.twoPass = !!work.occlusion && work.keptPyramid && !!groups.tables.occlusion
  // The throttle's counts are the frame's: cleared here, kept by every pass.
  encoder.clearBuffer(groups.lists.counts, 0, vsmCountWords(throttle?.feedbackWords) * 4)
  clearVsmDescent(encoder, work.descent)
  if (work.empty) {
    encodeCountOnly(encoder, work)
    return
  }
  work.culls = renderCulls(ctx, !!throttle)
  work.tessellation = scene.tessellation
  // The patches are judged by the pyramid the cull judges the casters by, where the frame keeps one.
  if (work.twoPass) work.tessellation?.sight()
  work.pageCompute = scene.pageCompute?.group
  // The views the software raster reads, laid where it draws a record and binds no projection data.
  work.lay =
    work.pageCompute && (scene.hardwareEdge ?? 0) > 0 && vsmViewsLaid(ctx.device)
      ? work.mostMaps
      : 0
  beginRaster(encoder, work)
  for (let p = 0; p < work.passes; p++) encodeOneViewPass(encoder, work, p)
  if (work.atlasPasses && !work.twoPass) copyOutAtlas(encoder, work.atlasPasses, 'first')
}

const secondRun = new ComputeRun()

/** The labels and parameter offset of one view pass (`VsmRenderContext.passes`). */
type ViewPassLabels = ReturnType<VsmRenderContext['passes']['pass']>

/** The second half of a view pass `each` with the occlusion's two culls: the pyramid built over what
 *  its first raster drew, then, in a compute pass of their own, the descent's post pass and the
 *  casters it finds (`encodePostCasters`), the second cull, the post cull and the bin — and the
 *  tessellation of what they stored —, and the second raster call over their records. */
function encodeSecondHalf(encoder: GPUCommandEncoder, work: VsmRasterWork, each: ViewPassLabels) {
  const { ctx, groups, args, res, tessellation, pageCompute } = work
  const occlusion = work.occlusion!
  prepareVsmPyramid(encoder, res, occlusion, work.fullUpdate)
  tessellation?.begin(encoder, true)
  // The build and the second cull follow one another: one compute pass, but on a frame timed per pass.
  const steps = secondRun.begin(encoder)
  encodeVsmPyramid(steps, res, occlusion)
  const second = steps.pass(each.second)
  encodePostCasters(second, work, each.offset)
  encodeSecondCull(second, ctx, groups, args, each.offset, work.culls)
  tessellation?.compute(second, true, groups.lists, each.offset, groups.tables.occlusion![1])
  steps.end()
  rasterCall(encoder, work, each.rasterSecond, 'second')
  if (pageCompute)
    encodeSoftwarePass(
      encoder,
      each.softwareSecond,
      ctx,
      groups.tables,
      args,
      each.offset,
      pageCompute,
      true,
      tessellation,
    )
}

/** The casters the pyramid just built shows the main pass was wrong to hold back, in `pass`: the
 *  descent's post pass over the views of the view pass whose parameters lie at `offset`, the
 *  candidates' kernel over the pages it listed — behind those of the main pass —, the kernel that
 *  closes their list, and their decode. */
function encodePostCasters(
  pass: GPUComputePassEncoder,
  { ctx, groups, world, descent, info, scene }: VsmRasterWork,
  offset: readonly number[],
) {
  encodeVsmDescentPost(pass, descent, info, groups.tables.occlusion![1], offset)
  encodeCasters(pass, ctx, groups.lists, world, descent, ctx.candidatesPostDone)
  scene.decode(pass, RASTER_PASS_POST)
}
