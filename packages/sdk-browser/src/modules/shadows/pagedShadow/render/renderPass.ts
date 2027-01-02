/**
 * Step 5: the shadow raster on the engine's casters — the cull, the bin and the raster into the
 * page pool (`renderCullWgsl.ts`, `renderBinWgsl.ts`, `renderRasterWgsl.ts`). Called between
 * `encodePagedShadowPageMapping` and `encodePagedShadowAfterRaster`, before `swapFrames`: it reads `res.current`
 * (page table, flags, receiver covers, uncached rects, projection data) and writes `res.pagePool`
 * and `res.rasterMarks`.
 *
 * The views of a pass listed, then one cull over every caster and every view — each view selecting its own level of
 * detail —, the visible windows of pages binned by raster pipeline and drawn by one raster, every
 * view and every page of the pass at once. A pass holds every light's maps, however many lights and levels the frame holds, up to the maps a
 * dispatch of the cull lists (`renderViewPasses.ts`).
 *
 * The records a pass emits — a window of pages a caster draws in a map's mip — are held by one list
 * whose room is the cut's cap of visible clusters (`cutMaxVisibleClusters`, within the device and the
 * budget), fixed: a pass past it draws what fits. The candidates are the clusters that may cast,
 * within the cut's cap of candidate clusters (`cutMaxCandidateClusters`), the descent's nodes the
 * cut's cap (`cutMaxNodes`). A frame with no cluster that may cast encodes the candidates' pass alone,
 * and no view pass.
 *
 * Order (one frame per submit: parameters go through `queue.writeBuffer`):
 *   clear counters → the shadow views' descent (`../traversal/`) → pagedShadowRenderCandidates (a thread a
 *              page it listed) → pagedShadowRenderCandidatesDone → the decode of the casters
 *              (`../../../../lighting/shadows/casters/casterFeed.ts`)
 *   per view pass (the second on: its counters cleared): pagedShadowRenderViews (a thread a light) →
 *              pagedShadowRenderArgsCull → pagedShadowRenderCull (indirect, a thread a caster and a listed light) →
 *              pagedShadowRenderArgsBin → pagedShadowRenderBin (indirect, a thread a record) → raster pass, one
 *              drawIndirect a tier into a window-sized dummy target;
 *              with the occlusion's two culls (`../occlusion/`), pagedShadowRenderCullFirst in place of the
 *              cull, then after the raster: the pyramid's build (select, tiles, top) → the
 *              descent's post pass (the nodes it held back, judged by this pyramid) →
 *              pagedShadowRenderCandidates over the pages it listed → pagedShadowRenderCandidatesPostDone → their
 *              decode → pagedShadowRenderArgsSecond → pagedShadowRenderCullPost (a thread a caster it found) →
 *              pagedShadowRenderCullSecond (indirect, a thread a record held back) →
 *              pagedShadowRenderArgsBin → pagedShadowRenderBin → raster pass.
 *   The pyramid's last build of the frame follows the raster (`../frame/pagedShadowEncode.ts`).
 */
import { clamp, clampLowWins } from '../../../../../../math/src/scalar/reals.ts'
import type { GraphRasters } from '../../../../materials/graph/graphRasters.ts'
import type { RasterPass } from '../../../../visibility/raster/contract.ts'
import { ledgerRoom } from '../../../../gpu/core/deviceLedger.ts'
import {
  pagedShadowFrameParity,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowBoundLight } from '../../../../lighting/shadows/pagedShadow/mapViews.ts'
import type { PagedShadowMapTessellation } from '../../../displacement/shadows/engine.ts'
import {
  pagedShadowWriteLights,
  pagedShadowWriteRenderParams,
  type PagedShadowRenderCamera,
  type PagedShadowRenderLayout,
} from './renderParams.ts'
import { heldRecords, pagedShadowEnsureLists } from './renderLists.ts'
import {
  type CompiledTiers,
  PAGED_SHADOW_RENDER_COUNT_WORDS,
  pagedShadowListGrowth,
  pagedShadowListSizes,
  type PagedShadowListSizes,
  pagedShadowViewsLaid,
} from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { RENDER_LABEL } from '../../../../diagnostic/time/stage/passLabels.ts'
import { pagedShadowRenderContext, type PagedShadowRenderContext } from './renderPipes.ts'
import {
  pagedShadowViewPasses,
  pagedShadowViewsPerPass,
  type PagedShadowViewPasses,
} from '../../../../lighting/shadows/pagedShadow/render/renderViewPasses.ts'
import {
  renderGroups,
  pagedShadowEncodeRaster,
  pagedShadowRasterWork,
  pagedShadowWorldGroup,
  type PagedShadowRasterWork,
} from './renderEncode.ts'
import { createAtlasRaster, type AtlasFrame } from '../../classic/atlas/atlasRaster.ts'
import { pagedShadowOcclusionContext, pagedShadowTwoPass } from '../occlusion/occlusionPass.ts'
import {
  keepDescentBorn,
  preparePagedShadowDescent,
  pagedShadowDescentGrowth,
  type DescentSizes,
  type PagedShadowDescentScene,
} from '../traversal/traversalPass.ts'
import {
  encodePagedShadowDescentRequests,
  pagedShadowDescentPeakNodes,
} from '../../../../lighting/shadows/pagedShadow/traversal/requests.ts'
import type { PagedShadowThrottleState } from '../throttle.ts'
import { viewsNodeBudget } from '../../../../geometry/dag/flagSections.ts'
import { viewWord } from '../../../../geometry/dag/viewLayout.ts'

/**
 * The engine's casters: every resident cluster that may cast, listed each frame by the candidates
 * kernel from the packed pages (`renderCandidatesWgsl.ts`) and decoded by the engine's decode
 * (`../../../../lighting/shadows/casters/casterFeed.ts`); `pageLayout` / `pageGroup` the shadow page group
 * (`shadows.freshDraws.pageLayout`, `shadowPageGroup(rt, device)`), group 0 of the raster, which
 * names the decoded clusters.
 */
export interface PagedShadowRenderScene {
  /** The casters the frame holds room for: the clusters that may cast
   *  (`shadowCasterCount`) within the cut's cap of candidate clusters; the candidates,
   *  their list and the decoded clusters are sized for them. */
  rowCount: number
  /** The records a view pass holds room for. */
  recordCapacity: number
  /** The packed pages, each listed once at most by the shadow views' descent; the cut's pages (its
   *  residency bits). */
  packedPages: number
  pageCount: number
  /** What the shadow views' descent reads of the camera cut (`../traversal/traversalPass.ts`). */
  descent: PagedShadowDescentScene
  /** The cut's cluster records, the placements' words and world boxes the candidates read, and the
   *  list of casters they write. */
  info: GPUBuffer
  rootWords: GPUBuffer
  rootBoxes: GPUBuffer
  casters: GPUBuffer
  /** Each cluster record's longest edge (`GpuSelection.edges`): what picks a cluster's raster in a
   *  map's view; a word of none where absent. */
  edges?: GPUBuffer
  /** The decode of the list of casters into the decoded clusters, encoded after the candidates,
   *  and the deformation of those whose vertices move (`encodeCasterDecode`). */
  decode: (pass: GPUComputePassEncoder, which: RasterPass) => void
  pageLayout: GPUBindGroupLayout
  pageGroup: GPUBindGroup
  camera: PagedShadowRenderCamera
  /** The camera cut's tables, which the candidates judge a cluster by as its descent does
   *  (`../../../../geometry/dag/shader/worldGateWgsl.ts`, `worldCovers`): its cold words and its
   *  frame words, its clusters' hot records and its placements' worlds, and the cold word its
   *  placements' links start at — zero for a cut that follows no world, which then has the frame
   *  words alone, for the draw distances (`drawDistance`). */
  world: {
    cold: GPUTextureView
    frames: GPUTextureView
    clusters: GPUTextureView
    worlds: GPUTextureView
    /** The poses the previous image drew the placements at (`../../../../geometry/dag/previousPoses.ts`,
     *  the worlds' layout), which the occlusion's first cull tests a caster at; the worlds where
     *  absent. */
    previous?: GPUTextureView
    links?: number
    /** The main view's filter, held in the cut's `work` (`GpuSelection.holdFilter`): the buffer
     *  and the word its bits start at; none for a view that filters none. */
    filter?: { buffer: GPUBuffer; base: number }
  }
  /** The draw distances the objects name, which the casters take as the camera's cut does, from the
   *  main view's eye and scaled by `scale` (`cutViewDistanceScale`): present when the cut holds a
   *  placement that names one; those of the instances of an instanced mesh only while the host did not
   *  turn their cull off (`instances`, `cutDrawDistanceCulling`). */
  drawDistance?: { scale: number; instances: boolean }
  /** The placements' records of a session that draws copies of models' instances
   *  (`WebgpuVisState.drawsCopies`), which the candidates measure a copy that fades to its whole
   *  copy's centre by (`renderCandidatesWgsl.ts`, `copies`); none in a session that draws none. */
  copies?: GPUBuffer
  /** The families the frame's pipelines were compiled for (the plan's `tiers`): the raster draws
   *  no tier past them (`pagedShadowEncodeRaster`). */
  tiers: CompiledTiers
  /** The tessellation of the displaced surfaces' records, while the frame has one
   *  (`pagedShadowMapTessellation`): its `kinds` say which maps take it, and each view pass runs it. */
  tessellation?: PagedShadowMapTessellation
  /** Whether the lights whose maps would pass what a pass lists are drawn in several passes
   *  (`shadowMultipassViews`, `pagedShadowViewPasses`); false puts every light in one. */
  multipassViews: boolean
  /** The cutouts and offsets of the session's surfaces the raster's module holds
   *  (`WebgpuVisState.rasters`). */
  rasters?: GraphRasters
  /** Whether the occlusion pyramid is built again over every held page (`shadowOcclusionFullUpdate`);
   *  false when absent. */
  occlusionFullUpdate?: boolean
  /** The edge, in a map's pixels, past which a cluster is the hardware raster's
   *  (`hardwareRasterEdgePixels`); 0 or absent, the software
   *  raster is off (`softwareRaster`) and every cluster is the hardware raster's. */
  hardwareEdge?: number
  /** The shadow page group's compute twin (`../../../../lighting/shadows/casters/pageGroup.ts`), which the software raster
   *  binds; absent, no software raster. */
  pageCompute?: { layout: GPUBindGroupLayout; group: GPUBindGroup }
}

export interface PagedShadowRenderFrame {
  device: GPUDevice
  /** This frame's lights (`PagedShadowFramePlan.lights`), every one drawn, from the first entry: the list the frame holds
   *  (`rasterLights`), never shortened, so read to `lightCount`. */
  lights: readonly PagedShadowBoundLight[]
  /** The lights of `lights` drawn. */
  lightCount: number
  /** The compute throttle's buffers where it runs this frame: the cull counts the clusters per map. */
  throttle?: PagedShadowThrottleState
  /** The classic shadow maps' atlas (`shadowVirtualEnable` off): the casters are drawn into its tiles and joined to the pool, in place of the pool raster. */
  atlas?: AtlasFrame
}

/** What one call encoded, for diagnostics. */
export interface PagedShadowRenderStats {
  /** The view passes drawn — none at all when 0: the raster skipped, for want of room
   *  (`roomLimited`) or of casters (`empty`). */
  passes: number
  /** The records a view pass held room for. */
  records: number
  /** The GPU budget's room held the records' list short of the room asked: the pages past it are
   *  drawn by a later frame — none at all when `passes` is 0, the raster skipped. */
  roomLimited: boolean
  /** No caster to draw: only the candidates' pass was encoded, which counts them. */
  empty: boolean
}

/** The frame's layout and list sizes, rewritten each frame. */
const layout: PagedShadowRenderLayout = {
  casterCap: 0,
  listedBase: 0,
  viewCap: 0,
  lights: 0,
  recordCapacity: 0,
  passes: [],
  passCount: 0,
}
const sizes = {} as PagedShadowListSizes
/** What the frame's lists are sized for (`sizeLists`): the records, whether the budget's room held
 *  them short, and the descent's sizes. Rewritten by each frame, read while it is encoded. */
const sized = {
  records: 0,
  roomLimited: false,
  descentSizes: { views: 0, lights: 0, nodeBudget: 0, candCap: 0 } as DescentSizes,
}

/**
 * Renders the casters of this frame into the pages marked and allocated this frame.
 * Nothing when no light renders or no row exists.
 */
export function encodePagedShadowRender(
  encoder: GPUCommandEncoder,
  res: PagedShadowResources,
  frame: PagedShadowRenderFrame,
  scene: PagedShadowRenderScene,
): PagedShadowRenderStats | undefined {
  const { device } = frame
  // The views' bound: every map of the frame's lights, in the view passes their maps fill; the GPU
  // lists those with pages to draw.
  const limit = pagedShadowViewsPerPass(device.limits, scene.multipassViews)
  const passes = pagedShadowViewPasses(frame.lights, limit, frame.lightCount)
  if (passes.maps === 0 || scene.packedPages <= 0) return
  // The lists are sized for one caster at least, the slot of the candidates' parameters held; the
  // room itself is the scene's.
  const room = scene.rowCount,
    empty = room <= 0
  const ctx = pagedShadowRenderContext(res, device, scene.pageLayout, scene.rasters)
  const stats = (ctx.stats ??= { passes: 0, records: 0, roomLimited: false, empty: false })
  if (!sizeLists(ctx, res, scene, frame, passes)) return said(stats, 0, 0, true, false)
  const work = bindFrame(ctx, res, scene, frame, room, passes)
  // The pyramid this frame builds counts the placements made from its encode on, applied at its submit.
  keepDescentBorn(encoder, res, scene.descent)
  writeWork(work, res, scene, frame, passes, empty)
  pagedShadowEncodeRaster(encoder, work)
  // The leaves the shadow views asked for, to the streaming: copied behind the descent that wrote
  // them, in its own encoder, so the copy is read at the ranks the readout was written with. Copied
  // at the next frame's start instead, a readout written at one list size was read at the next
  // frame's: a size that moved between the two laid the priorities where the page counts are read.
  encodePagedShadowDescentRequests(device, encoder, res, work.descent.out!, work.descent.listCap)
  // The counts the cull made are the frame's feedback, which the next frame's throttle reads.
  const { throttle } = frame
  if (throttle)
    encoder.copyBufferToBuffer(
      ctx.buffers.counts!,
      PAGED_SHADOW_RENDER_COUNT_WORDS * 4,
      throttle.feedback[pagedShadowFrameParity(res)],
      0,
      throttle.feedbackWords * 4,
    )
  const drawn = empty ? 0 : passes.count
  return said(stats, drawn, sized.records, sized.roomLimited, empty)
}

/** `stats` written with what a frame's raster encoded (`PagedShadowRenderStats`). */
function said(
  stats: PagedShadowRenderStats,
  passes: number,
  records: number,
  roomLimited: boolean,
  empty: boolean,
) {
  stats.passes = passes
  stats.records = records
  stats.roomLimited = roomLimited
  stats.empty = empty
  return stats
}

/** The frame the raster works over written into `work` (`PagedShadowRasterWork`), beside what `bindFrame`
 *  wrote: the set, the scene, the view passes and the most maps one holds, the lights and the views
 *  the descent lists at most, the throttle, whether no caster is drawn, the occlusion's two culls —
 *  its context, none where the set holds no occlusion, whether its pyramid is built again over every
 *  page and whether the previous frame's pyramid and tables are kept (`pagedShadowTwoPass`) —, and a classic
 *  frame's atlas, its raster made the first frame that draws one. */
function writeWork(
  work: PagedShadowRasterWork,
  res: PagedShadowResources,
  scene: PagedShadowRenderScene,
  frame: PagedShadowRenderFrame,
  passes: PagedShadowViewPasses,
  empty: boolean,
) {
  const { ctx } = work
  work.res = res
  work.scene = scene
  work.passes = passes.count
  work.mostMaps = passes.mostMaps
  work.lights = frame.lightCount
  work.views = sized.descentSizes.views
  work.throttle = frame.throttle
  work.empty = empty
  work.occlusion = pagedShadowOcclusionContext(res, frame.device)
  work.fullUpdate = scene.occlusionFullUpdate ?? false
  work.keptPyramid = pagedShadowTwoPass(res)
  work.atlas = frame.atlas
  if (frame.atlas)
    ctx.atlas ??= createAtlasRaster(frame.device, ctx.layout, scene.pageLayout, ctx.held)
}

/** The frame's lists sized (`sized`) — the view passes, at most `mostMaps` maps and `mostMips` mip
 *  views in one — for the records the frames asked, or as held where the budget's room refuses their
 *  growth (`recordsWithinRoom`), with the descent's sizes, grown or, where a device has no room for
 *  the nodes the views may open or their peak asks, a light's; false where not even that fits. */
function sizeLists(
  ctx: PagedShadowRenderContext,
  res: PagedShadowResources,
  scene: PagedShadowRenderScene,
  frame: PagedShadowRenderFrame,
  passes: PagedShadowViewPasses,
) {
  const lights = frame.lightCount
  descentSizesOf(res, scene, lights, passes, true)
  if (!recordsWithinRoom(ctx, res, scene, frame, passes)) {
    descentSizesOf(res, scene, lights, passes, false)
    if (!recordsWithinRoom(ctx, res, scene, frame, passes)) return false
  }
  listSizes(ctx, scene, frame, passes, sized.records)
  return true
}

/** The frame's list sizes (`sizes`) at `records` records. */
function listSizes(
  ctx: PagedShadowRenderContext,
  scene: PagedShadowRenderScene,
  frame: PagedShadowRenderFrame,
  passes: PagedShadowViewPasses,
  records: number,
) {
  return pagedShadowListSizes(
    sizes,
    ctx.slots,
    passes.count,
    passes.mostMaps,
    passes.mostMips,
    frame.lightCount,
    Math.max(1, scene.rowCount),
    records,
    frame.throttle?.feedbackWords,
    pagedShadowViewsLaid(ctx.device),
  )
}

/** The frame's lists grown and written — the lights, the parameters —, its groups, the descent
 *  prepared over them and the candidates' group over the cut's tables and the descent's flags: the
 *  raster's work, its groups, cut group, descent and arguments written. */
function bindFrame(
  ctx: PagedShadowRenderContext,
  res: PagedShadowResources,
  scene: PagedShadowRenderScene,
  frame: PagedShadowRenderFrame,
  room: number,
  passes: PagedShadowViewPasses,
) {
  const { device } = ctx
  const lists = pagedShadowEnsureLists(ctx, RENDER_LABEL, sizes)
  pagedShadowWriteLights(device, lists.lights, frame.lights, frame.lightCount)
  const work = pagedShadowRasterWork(ctx)
  const groups = renderGroups(ctx, res, scene, lists)
  const descent = preparePagedShadowDescent(
    res,
    device,
    scene.descent,
    sized.descentSizes,
    groups.lists,
    // A frame with room for no caster only counts them: no node waits for a pass that is not run.
    pagedShadowTwoPass(res) && room > 0,
  )
  // The candidates read the pages the descent listed behind its queue (`candBase`).
  layout.listedBase = descent.listedBase
  layout.casterCap = room
  layout.lights = frame.lightCount
  layout.viewCap = sized.descentSizes.views
  layout.recordCapacity = sized.records
  layout.passes = passes.list
  layout.passCount = passes.count
  pagedShadowWriteRenderParams(device, scene, layout, lists.params, ctx.slots)
  const listed = descent.flags!.view
  work.world = pagedShadowWorldGroup(
    device,
    ctx.world,
    ctx.candidates.groups[1],
    scene.world,
    listed,
  )
  work.descent = descent
  work.info = scene.descent.info
  work.args = lists.args
  return work
}

/** The descent's lists for `lights` lights (`sized.descentSizes`): every view's queue 0, a view a map
 *  and a mip of it that may have a page to draw (the view `passes`' `mips`), the nodes they may open,
 *  `grown` (`viewsNodeBudget`: the main view's budget a view within the room, a light at least, twice
 *  what its peak asked past its budget within the cut's own cap, `cutMaxNodes`) or a light's alone,
 *  each packed page once, up to the clusters the cut lists at most (`cutMaxCandidateClusters`), the
 *  casters' own limit (`pagedShadowCasterLimit`): a world of thousands of placements of dense
 *  meshes packs hundreds of millions of pages, 1.8 GB of list where the cut's own holds a tenth
 *  (#1606). */
function descentSizesOf(
  res: PagedShadowResources,
  scene: PagedShadowRenderScene,
  lights: number,
  passes: PagedShadowViewPasses,
  grown: boolean,
) {
  const { block, caps } = scene.descent.info
  const nodes = block[viewWord('nodeBudget')]!
  let mips = 0
  for (let p = 0; p < passes.count; p++) mips += passes.list[p]!.mips
  const views = Math.max(1, mips)
  const peak = Math.min(2 * pagedShadowDescentPeakNodes(res), caps.nodes)
  const into = sized.descentSizes
  into.views = views
  into.lights = lights
  into.nodeBudget = grown
    ? viewsNodeBudget(nodes * views, Math.max(nodes * lights, peak), caps.nodes)
    : Math.max(1, nodes * lights)
  into.candCap = clamp(scene.packedPages, 1, caps.candidates)
}

/** The records' list as the frames asked it (`scene.recordCapacity`), or as held where the budget's
 *  room refuses its growth — the bytes the lists and the descent's ask at a capacity, those the
 *  descent's sizes take (`sized.descentSizes`) —, written into `sized`; false where not even that
 *  fits. */
function recordsWithinRoom(
  ctx: PagedShadowRenderContext,
  res: PagedShadowResources,
  scene: PagedShadowRenderScene,
  frame: PagedShadowRenderFrame,
  passes: PagedShadowViewPasses,
) {
  const room = ledgerRoom(ctx.device)
  sized.roomLimited = growthAt(ctx, res, scene, frame, passes, scene.recordCapacity) > room
  if (!sized.roomLimited) {
    sized.records = scene.recordCapacity
    return true
  }
  sized.records = clampLowWins(scene.recordCapacity, 1, heldRecords(ctx))
  return growthAt(ctx, res, scene, frame, passes, sized.records) <= room
}

/** The bytes the frame's lists and its descent's (at `sized.descentSizes`) ask past what they hold,
 *  at `records` records. */
function growthAt(
  ctx: PagedShadowRenderContext,
  res: PagedShadowResources,
  scene: PagedShadowRenderScene,
  frame: PagedShadowRenderFrame,
  passes: PagedShadowViewPasses,
  records: number,
) {
  return (
    pagedShadowListGrowth(ctx.buffers, listSizes(ctx, scene, frame, passes, records)) +
    pagedShadowDescentGrowth(res, scene.descent, sized.descentSizes)
  )
}
