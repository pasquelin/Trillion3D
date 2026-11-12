// The scene the shadow raster draws (`render/renderPass.ts`, `VsmRenderScene`), as the engine holds
// it this frame: its casters, the main view whose detail they take, the cut's switches and the
// settings of the shadows.
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { GpuSelection } from '../../../../gpu/core/selection.ts'
import type { CutTables } from '../../../../geometry/dag/cut/cutReaders.ts'
import type { VsmRenderScene } from '../render/renderPass.ts'
import type { EngineVsm } from './engineVsm.ts'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { readRasterSetting } from '../../../../../../sdk-core/src/contracts/rasterOptions.ts'
import { softwareEdgePixels } from '../../../../visibility/raster/contract.ts'
import { casterDrawDistance } from './vsmFarShadow.ts'
import { shadowSelectionPixelError } from './shadowLodScale.ts'
import { encodeCasterDecode, type CasterFeed } from '../../casters/casterFeed.ts'
import { castersFilter } from '../../../../frame/render/cutViewSet.ts'

/** What the casters are drawn from (`WebgpuPagesRuntime.lights`, the camera's cut), every one
 *  present. */
interface VsmRasterCasters {
  cut: GpuSelection
  tables: CutTables
  feed: CasterFeed
  rootWords: GPUBuffer
  rootBoxes: GPUBuffer
  /** The packed pages, the clusters that may cast among them, the casters the frame holds room for
   *  (the cut's cap of candidate clusters) and the records a view pass holds room for. */
  rows: number
  candidates: number
  room: number
  records: number
  pageLayout: GPUBindGroupLayout
  pageGroup: GPUBindGroup
  /** The software half's page rows (`VsmRenderScene.pageCompute`), absent where not made. */
  pageCompute?: VsmRenderScene['pageCompute']
}

/** The raster's scene of this frame over `casters`: the packed pages and the clusters that may cast
 *  among them, the camera, the cut's tables with its world switch, its filter and draw distances,
 *  and the settings the raster reads. The plan's `tiers` are the families the frame's pipelines
 *  were compiled for: the raster draws no tier past them. */
export function vsmRasterScene(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  plan: NonNullable<EngineVsm['plan']>,
  casters: VsmRasterCasters,
  tessellation: VsmRenderScene['tessellation'],
): VsmRenderScene {
  const { cut, tables, feed } = casters
  return {
    rowCount: casters.room,
    recordCapacity: casters.records,
    packedPages: casters.rows,
    // The width of the residency bits the cold records follow, not the pages held (`CutTables.pages`).
    pageCount: tables.pages,
    // The shadow views' descent over the cut's hierarchy (`../traversal/`). Under the diagnostic variant
    // `descent-cells-untested` its tree has no shape: the class kernels are not dispatched, and every cell
    // stays untested.
    descent: {
      tables: { ...tables.views, cold: tables.cold, previous: cut.previous },
      info:
        rt.context.diagnosticGpuVariant === 'descent-cells-untested'
          ? { ...tables.descent, tree: undefined }
          : tables.descent,
    },
    info: cut.info,
    rootWords: casters.rootWords,
    rootBoxes: casters.rootBoxes,
    casters: feed.list,
    edges: cut.edges,
    decode: (pass, which) => encodeCasterDecode(rt, pass, feed, which),
    pageLayout: casters.pageLayout,
    pageGroup: casters.pageGroup,
    pageCompute: casters.pageCompute,
    rasters: rt.vis.rasters,
    tiers: plan.tiers,
    tessellation,
    // The shadows' level of detail: the cut's tolerance over `shadowLodScale`.
    camera: { eye: cam.eye, view: cam.view, threshold: shadowSelectionPixelError(rt) },
    world: castersWorld(rt, cut, tables),
    // The draw distances the objects name: an object out of its own casts nothing.
    drawDistance: casterDrawDistance(rt, cut),
    ...rasterSettings(rt),
  }
}

/** The cut's tables the casters are judged by: a cluster the view does not draw casts nothing
 *  (`worldDraws`); its frame words, where the objects' draw distances lie, a cut without a world
 *  has as well. */
function castersWorld(
  rt: WebgpuPagesRuntime,
  cut: GpuSelection,
  tables: CutTables,
): VsmRenderScene['world'] {
  return {
    cold: tables.cold,
    frames: tables.views.frames,
    clusters: tables.clusters,
    worlds: tables.views.worlds,
    // The poses the previous image drew: the occlusion's first cull tests a caster there.
    previous: cut.previous,
    links: cut.cellStates?.links,
    // The main view's filter: a hidden object casts nothing into its shadows, one its occlusion test hides still does.
    filter: cut.holdFilter(castersFilter(rt.run.selectionUniforms)),
  }
}

/** What the raster reads of the settings: the software raster's edge, the lights' view passes and the
 *  pyramid's build. */
function rasterSettings(rt: WebgpuPagesRuntime) {
  return {
    // The camera's rule picks each cluster's raster in each map's view: past this edge in the map's
    // pixels the hardware raster's, every
    // cluster the hardware's with the software raster off, and in a classic frame, whose casters are all drawn
    // by the hardware raster into the atlas with their depth bias (`atlas/drawBias.ts`).
    // The setting held to the widest box the triangle setup keeps (`softwareEdgePixels`).
    hardwareEdge:
      readRasterSetting(rt, 'softwareRaster') && readShadowSetting(rt, 'shadowVirtualEnable')
        ? softwareEdgePixels(rt)
        : 0,
    // The lights whose views pass a pass's limit are drawn in several passes (`vsmViewPasses`).
    multipassViews: readShadowSetting(rt, 'shadowMultipassViews'),
    // The occlusion pyramid built over every held page, or over the pages drawn.
    occlusionFullUpdate: readShadowSetting(rt, 'shadowOcclusionFullUpdate'),
  }
}
