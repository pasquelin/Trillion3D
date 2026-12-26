// The scene the shadow raster draws (`render/renderPass.ts`, `PagedShadowRenderScene`), as the engine holds
// it this frame: its casters, the main view whose detail they take, the cut's switches and the
// settings of the shadows.
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { GpuSelection } from '../../../../gpu/core/selection.ts'
import type { CutTables } from '../../../../geometry/dag/cut/cutReaders.ts'
import type { RasterPass } from '../../../../visibility/raster/contract.ts'
import type { PagedShadowRenderFrame, PagedShadowRenderScene } from '../render/renderPass.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { readRasterSetting } from '../../../../../../sdk-core/src/contracts/rasterOptions.ts'
import { softwareEdgePixels } from '../../../../visibility/raster/contract.ts'
import { casterDrawDistance, pagedShadowCandidatesCopies } from './pagedShadowFarShadow.ts'
import { shadowSelectionPixelError } from './shadowLodScale.ts'
import {
  encodeCasterDecode,
  type CasterFeed,
} from '../../../../lighting/shadows/casters/casterFeed.ts'
import { castersFilter } from '../../../../frame/render/cutViewSet.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import {
  listOverflowMessage,
  type ListOverflow,
} from '../../../../geometry/dag/lists/listFeedback.ts'

/** @internal What the casters are drawn from (`WebgpuPagesRuntime.lights`, the camera's cut), every one
 *  present. Read by pagedShadowRasterScene.test.ts. */
export interface PagedShadowRasterCasters {
  cut: GpuSelection
  tables: CutTables
  feed: CasterFeed
  rootWords: GPUBuffer
  rootBoxes: GPUBuffer
  /** The packed pages, the clusters that may cast among them, the casters the frame holds room for
   *  (`../../../../lighting/shadows/casters/casterRoom.ts`) and the records a view pass holds room for. */
  rows: number
  candidates: number
  room: number
  records: number
  /** The room grew to hold casters the frames before found past theirs: the pages they drew miss
   *  them, and are drawn again (`followCasterRoom`). */
  missed: boolean
  pageLayout: GPUBindGroupLayout
  pageGroup: GPUBindGroup
  /** The software half's page rows (`PagedShadowRenderScene.pageCompute`), absent where not made. */
  pageCompute?: PagedShadowRenderScene['pageCompute']
}

/**
 * WHAT A SET'S SHADOW RASTER WRITES AGAIN AT EACH FRAME, AND NEVER MAKES (`EnginePagedShadow.rasterScene`):
 * the casters the frame hands its scene (`casters`), the page rows' compute twin among them
 * (`compute`), the scene (`scene`) and the frame it is drawn for (`frame`), and the objects the
 * scene's fields point at — its descent's tables, its camera, the cut's world, the draw distances
 * (`distance`), under the diagnostic variant `descent-cells-untested` the descent without its tree
 * (`untested`) —, and what the frame does when the shadow views' descent asked past its budget
 * (`peak`). Every reader reads them while the frame's raster is encoded (`encodePagedShadowRender`, the
 * shadow views' descent) and keeps none past it: what a reader keeps from one frame to the next are
 * the GPU objects it binds, compared one by one, and the first `say` of a set
 * (`followPagedShadowDescentPeak`), which is this one.
 */
export interface PagedShadowRasterHeld {
  readonly casters: PagedShadowRasterCasters
  readonly compute: NonNullable<PagedShadowRenderScene['pageCompute']>
  readonly scene: PagedShadowRenderScene
  readonly frame: PagedShadowRenderFrame
  readonly distance: NonNullable<PagedShadowRenderScene['drawDistance']>
  readonly untested: CutTables['descent']
  readonly peak: PagedShadowDescentPeak
}

/** What `pagedShadow`'s raster holds (`PagedShadowRasterHeld`), made at its first frame on `rt`, which owns it. */
export const pagedShadowRasterHeld = (pagedShadow: EnginePagedShadow, rt: WebgpuPagesRuntime) =>
  (pagedShadow.rasterScene ??= heldOf(pagedShadow, rt))

/** The objects a set's raster writes, each field set by its first frame. */
function heldOf(pagedShadow: EnginePagedShadow, rt: WebgpuPagesRuntime): PagedShadowRasterHeld {
  const casters = {} as PagedShadowRasterCasters
  const scene = {
    descent: { tables: {}, info: undefined },
    camera: {},
    world: {},
    // The casters' decode, over the feed the frame hands them.
    decode: (pass: GPUComputePassEncoder, which: RasterPass) =>
      encodeCasterDecode(rt, pass, casters.feed, which),
  } as unknown as PagedShadowRenderScene
  return {
    casters,
    compute: {} as PagedShadowRasterHeld['compute'],
    scene,
    frame: {
      device: undefined as never,
      lights: undefined as never,
      lightCount: 0,
      throttle: undefined,
      atlas: undefined,
    },
    distance: { scale: 1, instances: false },
    untested: {} as CutTables['descent'],
    peak: descentPeak(pagedShadow, rt),
  }
}

/** What a frame does when the shadow views' descent asked past its budget (`followPagedShadowDescentPeak`). */
interface PagedShadowDescentPeak {
  /** Every light's pages drawn again under the budget its mark raised. */
  readonly redraw: () => void
  /** A mark past the cut's caps, said as the cut's lists say theirs. */
  readonly say: (overflow: ListOverflow) => void
}

/** The descent's peak actions of the set `pagedShadow` on `rt`, made once: each reads them when called. */
const descentPeak = (
  pagedShadow: EnginePagedShadow,
  rt: WebgpuPagesRuntime,
): PagedShadowDescentPeak => ({
  redraw() {
    pagedShadow.state.cache.invalidate()
    rt.run.gate.resourcesChanged(CAUSE.shadowNodes)
  },
  say: (overflow) =>
    rt.diag.engineDiagnostic('gpu-cut-lists', listOverflowMessage(overflow), {
      kind: 'warning',
      ...overflow,
    }),
})

/** The raster's scene of this frame over `held.casters`, written into `held.scene`: the packed pages
 *  and the clusters that may cast among them, the camera, the cut's tables with its world switch,
 *  its filter and draw distances, and the settings the raster reads. The plan's `tiers` are the
 *  families the frame's pipelines were compiled for: the raster draws no tier past them. `shadows`
 *  the settings the maps are planned with (`planMapSettings`). */
export function pagedShadowRasterScene(
  rt: WebgpuPagesRuntime,
  held: PagedShadowRasterHeld,
  cam: EngineCamera,
  plan: NonNullable<EnginePagedShadow['plan']>,
  tessellation: PagedShadowRenderScene['tessellation'],
  shadows: ShadowValues,
): PagedShadowRenderScene {
  const { casters, scene } = held
  const { cut, tables } = casters
  scene.rowCount = casters.room
  scene.recordCapacity = casters.records
  scene.packedPages = casters.rows
  // The width of the residency bits the cold records follow, not the pages held (`CutTables.pages`).
  scene.pageCount = tables.pages
  writeDescent(rt, held)
  scene.info = cut.info
  scene.rootWords = casters.rootWords
  scene.rootBoxes = casters.rootBoxes
  scene.casters = casters.feed.list
  scene.edges = cut.edges
  scene.pageLayout = casters.pageLayout
  scene.pageGroup = casters.pageGroup
  scene.pageCompute = casters.pageCompute
  scene.rasters = rt.vis.rasters
  scene.tiers = plan.tiers
  scene.tessellation = tessellation
  // The shadows' level of detail: the cut's tolerance over `shadowLodScale`.
  const { camera } = scene
  camera.eye = cam.eye
  camera.view = cam.view
  camera.threshold = shadowSelectionPixelError(rt, shadows)
  writeWorld(rt, cut, tables, scene.world)
  // The draw distances the objects name: an object out of its own casts nothing.
  scene.drawDistance = casterDrawDistance(rt, cut, held.distance)
  // A copy that fades casts within its draw distance from its whole copy's centre, as it is drawn.
  scene.copies = rt.gpu.device && pagedShadowCandidatesCopies(rt.gpu.device, rt.vis)
  writeSettings(rt, shadows, scene)
  return scene
}

/** The shadow views' descent over the cut's hierarchy (`../traversal/`), into the scene's: the cut's
 *  tables at the culling's bindings and what a descent beside it is laid out by. Under the
 *  diagnostic variant `descent-cells-untested` its tree has no shape: the class kernels are not
 *  dispatched, and every cell stays untested. */
function writeDescent(rt: WebgpuPagesRuntime, { casters, scene, untested }: PagedShadowRasterHeld) {
  const { cut, tables } = casters
  const { descent } = scene
  Object.assign(descent.tables, tables.views)
  descent.tables.cold = tables.cold
  descent.tables.previous = cut.previous
  descent.kept = cut.poses.kept
  if (rt.context.diagnosticGpuVariant !== 'descent-cells-untested') descent.info = tables.descent
  else {
    descent.info = Object.assign(untested, tables.descent)
    untested.tree = undefined
  }
}

/** The cut's tables the casters are judged by, into `world`: a cluster the view does not draw casts
 *  nothing (`worldCovers`); its frame words, where the objects' draw distances lie, a cut without a
 *  world has as well. */
function writeWorld(
  rt: WebgpuPagesRuntime,
  cut: GpuSelection,
  tables: CutTables,
  world: PagedShadowRenderScene['world'],
) {
  world.cold = tables.cold
  world.frames = tables.views.frames
  world.clusters = tables.clusters
  world.worlds = tables.views.worlds
  // The poses the previous image drew: the occlusion's first cull tests a caster there.
  world.previous = cut.previous
  world.links = cut.cellStates?.links
  // The main view's filter: a hidden object casts nothing into its shadows, one its occlusion test hides still does.
  world.filter = cut.holdFilter(castersFilter(rt.run.selectionUniforms))
}

/** What the raster reads of the settings, into `scene`: the software raster's edge, the lights' view
 *  passes and the pyramid's build, of the shadows' the planned `shadows`. */
function writeSettings(
  rt: WebgpuPagesRuntime,
  shadows: ShadowValues,
  scene: PagedShadowRenderScene,
) {
  // The camera's rule picks each cluster's raster in each map's view: past this edge in the map's
  // pixels the hardware raster's, every
  // cluster the hardware's with the software raster off, and in a classic frame, whose casters are all drawn
  // by the hardware raster into the atlas with their depth bias (`atlas/drawBias.ts`).
  // The setting held to the widest box the triangle setup keeps (`softwareEdgePixels`).
  scene.hardwareEdge =
    readRasterSetting(rt, 'softwareRaster') && shadows.shadowVirtualEnable
      ? softwareEdgePixels(rt)
      : 0
  // The lights whose views pass a pass's limit are drawn in several passes (`pagedShadowViewPasses`).
  scene.multipassViews = shadows.shadowMultipassViews
  // The occlusion pyramid built over every held page, or over the pages drawn.
  scene.occlusionFullUpdate = shadows.shadowOcclusionFullUpdate
}
