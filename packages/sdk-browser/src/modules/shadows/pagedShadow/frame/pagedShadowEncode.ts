import { sampledMarkingFrontSamples, sampledMarkingSamples } from '../../../sampledLights/engine.ts'
import { pagedShadowViewToShifted } from '../froxel/froxelView.ts'
import { PAGED_SHADOW_POOL_SLICES } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import type { PagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import {
  pagedShadowLightGridFor,
  pagedShadowProjectionReserve,
} from '../projection/projectionStore.ts'
import { LIGHT_SETTINGS } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
// The frame's shadow-map work on the GPU, from the change boxes to the mask the lighting reads.
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  pagedShadowCachePerPageBins,
  pagedShadowPerPageFrame,
  pagedShadowForwardZViewToClip,
  type PagedShadowMarkingFrame,
  type PagedShadowMarkingFront,
  type PagedShadowMarkingView,
  type PagedShadowPerPageFrame,
} from '../markingPass.ts'
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { writeChanged } from '../../../../gpu/core/writeChanged.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { taaRenderProjection } from '../../../../post/taa/frame.ts'
import {
  encodePagedShadowPageMapping,
  encodePagedShadowAfterRaster,
  encodePagedShadowPageCarry,
  resetPagedShadowClearArgs,
  resetPagedShadowFilterable,
} from '../pageManagementEncode.ts'
import type { PagedShadowPageManagementFrame } from '../pageManagementPass.ts'
import type {
  PagedShadowProjectionFrame,
  PagedShadowProjectionLight,
  PagedShadowProjectionSource,
  PagedShadowProjectionTarget,
} from '../projection/projectionPass.ts'
import { markPagedShadowMapsRendered, type PagedShadowLightAllocation } from '../frameSetup.ts'
import { encodeCastInvalidation, endCastInvalidation } from '../invalidation/castInvalidation.ts'
import { createCastChanges } from '../../../../lighting/shadows/casters/castChanges.ts'
import { encodeCastDiff } from '../../../../lighting/shadows/casters/castDiff.ts'
import { denseOf } from './pagedShadowDense.ts'
import { lightIdsBuffer, type EnginePagedShadow } from './enginePagedShadow.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { encodePagedShadowRaster, type PagedShadowFrame } from './pagedShadowProject.ts'
import {
  askPagedShadowThrottleStrength,
  encodePagedShadowThrottle,
  pagedShadowThrottleState,
} from '../throttle.ts'
import {
  encodePagedShadowPyramid,
  preparePagedShadowPyramid,
  keepOcclusionTables,
  pagedShadowOcclusionContext,
} from '../occlusion/occlusionPass.ts'
import { waterDepthMarked } from '../../../water/engine.ts'
import type { OnePassVariant } from './pagedShadowAskProjection.ts'
import type { ProjectionLightRecord } from './pagedShadowPlan.ts'
import { frontSeenOf, markingFrontLayer, newMarkingFront } from './pagedShadowFrontLayer.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { FLAGS_VIEW, viewOf } from '../../../../materials/surface/surfaceOutputs.ts'

/** The page marking's one compute pass (`markingPass.ts`). */
const MARKING_PASS: GPUComputePassDescriptor = { label: `${PAGED_SHADOW_PASS_PREFIX}marking` }
/** The compute passes from the shadow changes to the page allocations, one pass but on a frame
 *  timed per pass. */
const frontRun = new ComputeRun()
const tailRun = new ComputeRun()
const forwardZViewToClip = new Float32Array(16)
/** The place of the normals in the surfaces' views; the flags' is `FLAGS_VIEW`. */
const NORMALS_VIEW = viewOf('normalRough')
/** This image's render projection, the TAA jitter in it (`taaRenderProjection`). */
const renderProjection = new Float64Array(16)

/** An image's projection held for after the depth pyramid: its frame and the views of its G-buffer. */
interface PagedShadowHeldProjection {
  frame: PagedShadowFrame
  views: GPUTextureView[]
}

/** What a set's frames rebuild in place (`frameScratch`, kept on `EnginePagedShadow.frameScratch`): the
 *  per-page entries and their bins, the suns' ids and the projection's context and sources. */
export interface PagedShadowFrameScratch {
  perPage: PagedShadowPerPageFrame
  suns: Uint32Array<ArrayBuffer>
  /** The image's projection, held until the depth pyramid holds its transparents (`encodeHeldPagedShadowProjection`): `holding`, written
   *  again at each image that holds one, or none; let go at the frame's end (`finishPagedShadowFrame`). */
  held?: PagedShadowHeldProjection
  readonly holding: PagedShadowHeldProjection
  /** The frame's context, written again at each image that draws (`pagedShadowFrameOf`), its encoder, camera and plan let go at the
   *  frame's end. */
  readonly frame: PagedShadowFrame
  /** The frame's projection context (`projectionContext`, `pagedShadowProject.ts`), which the opaque
   *  projection reads; this frame's while `projecting`. */
  context: PagedShadowProjectionFrame & { lights: PagedShadowProjectionLight[] }
  /** The records the context's lights are written into, one a rank, kept once made (`writeProjectionLight`). */
  readonly lightRecords: ProjectionLightRecord[]
  projecting: boolean
  /** The opaque source and where its projection stores, their fields set each frame and let go at its end
   *  (`endFrameScratch`). */
  opaque: PagedShadowProjectionSource
  target: PagedShadowProjectionTarget
  /** The one pass the last projection would bind (`projectsOnePass`), which the frame entries start ahead (`startOnePassVariants`). */
  variant: OnePassVariant
  /** The marking's frame and its view of the engine's frame, their fields set each frame, the view's let go at its end. */
  marking: PagedShadowMarkingFrame
  markingView: PagedShadowMarkingView
  /** The translucent front layer the marking reads (`markingFrontLayer`); the image it last ran
   *  for is the view's own (`frontSeenOf`). */
  markingFront: PagedShadowMarkingFront
  /** The plan's lights the raster draws from its first entry, the fully cached ones left out (`rasterLights`, which
   *  counts them): never shortened. */
  raster: PagedShadowLightAllocation[]
  /** A classic frame's atlas (`atlasFrameOf`), its fields set each frame. */
  atlas: NonNullable<PagedShadowFrame['atlas']>
}
/** The projection's context before its first frame writes it (`projectionContext`). */
const restingContext = (): PagedShadowFrameScratch['context'] => ({
  device: undefined as never,
  gate: undefined as never,
  hizDepth: undefined as never,
  width: 0,
  height: 0,
  camera: { view: undefined as never, projection: undefined as never, perspective: true },
  frameIndex: 0,
  integrates: false,
  lights: [],
})

/** The marking's view of the engine's frame before its first frame writes it. */
const restingMarkingView = (): PagedShadowFrameScratch['markingView'] => ({
  depth: undefined as never,
  normalRough: undefined as never,
  flags: undefined as never,
  view: undefined as never,
  directLights: undefined as never,
  tileLights: undefined as never,
  lightGrid: undefined as never,
  gridCells: 0,
  lightPagedShadowIds: undefined as never,
  sunMapIds: undefined as never,
  sunMapCount: 0,
  viewRectMin: [0, 0],
  viewSize: [0, 0],
  viewToClip: forwardZViewToClip,
  viewToShifted: new Float32Array(16),
  originShift: [0, 0, 0],
  front: undefined,
  water: undefined,
  hair: undefined,
  samples: undefined,
  frontSamples: undefined,
})

const frameScratch = (pagedShadow: EnginePagedShadow) =>
  (pagedShadow.frameScratch ??= {
    perPage: pagedShadowPerPageFrame(),
    suns: new Uint32Array(pagedShadow.directionalIds.size / 4),
    context: restingContext(),
    lightRecords: [],
    projecting: false,
    opaque: {
      depth: undefined as never,
      normalRough: undefined as never,
      flags: undefined as never,
      subsurface: undefined as never,
      lobes: undefined as never,
      deferredView: undefined,
      directLights: undefined,
      tileLights: undefined,
      gridCells: undefined,
    },
    target: {
      suns: undefined as never,
      locals: undefined,
      localFormat: 'r32uint',
      lightGrid: undefined,
      onePass: undefined,
      hairShadow: undefined,
      capsule: undefined,
    },
    variant: { format: 'r32uint', capsule: false, hair: false, suns: false },
    marking: {
      mapCount: 0,
      claimed: 0,
      singleMaps: 0,
      perPage: undefined as never,
      perspective: true,
      view: undefined,
    },
    markingView: restingMarkingView(),
    markingFront: newMarkingFront(),
    raster: [],
    atlas: { plan: undefined as never, buffer: undefined, mapCount: 0, cached: false },
    holding: { frame: undefined as never, views: undefined as never },
    frame: {
      ...{ rt: undefined as never, device: undefined as never, encoder: undefined as never },
      ...{
        cam: undefined as never,
        projection: renderProjection,
        pagedShadow,
        plan: undefined as never,
      },
      ...{ throttle: undefined, strength: 0, atlas: undefined },
    },
  })

/** The frame's statistics set from its plan, then the invalidation on the previous frame's maps,
 *  before the page addresses: the shadow changes the diff of the instances' boxes appends first, in
 *  this command buffer, then the CPU's boxes, one stale — the list, which it binds, made when no
 *  light cast yet. */
function encodePagedShadowChanges(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  pagedShadow: EnginePagedShadow,
  plan: NonNullable<EnginePagedShadow['plan']>,
  encoder: GPUCommandEncoder,
) {
  const { lights } = rt,
    { res, stats } = pagedShadow
  stats.lights = plan.lights.length
  stats.maps = plan.claimedCount
  stats.tableBlocks = plan.tableBlocks
  stats.pressureBiasStat = pagedShadow.state.cache.pressureBias
  stats.render = undefined
  stats.projectionPasses = 0
  if (pagedShadow.pendingDiff) encodeCastDiff(rt, device, steps, pagedShadow.pendingDiff, encoder)
  pagedShadow.pendingDiff = null
  const boxes = pagedShadow.pendingBoxes,
    casts = boxes ? (lights.casts ??= createCastChanges(device)) : lights.casts
  stats.invalidationThreads = casts
    ? encodeCastInvalidation(
        steps,
        res,
        device,
        pagedShadow.prevSlots,
        pagedShadow.pendingCastMaps,
        boxes,
        casts,
        pagedShadow.state.maps.shadows.shadowCacheInvalidateUseHzb,
      )
    : 0
  pagedShadow.pendingBoxes = null
  pagedShadow.pendingCastMaps = null
}

/** @internal The frame's context for a plan that draws, written into `frame` (the scratch's own, `PagedShadowFrameScratch.frame`): the stats cleared, the
 *  throttle where the settings ask it, the projection of the render, no atlas until the marking places one. */
export function pagedShadowFrameOf(
  frame: PagedShadowFrame,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  plan: NonNullable<EnginePagedShadow['plan']>,
  strength: number,
): PagedShadowFrame {
  const { res } = frame.pagedShadow
  // What the passes of the run read cleared before it: the overflow flags, cleared whatever the counters
  // say (they are read back every frame).
  encoder.clearBuffer(res.stats)
  // The overdraw view's slice, cleared whole each image: it counts the draws of this image alone.
  if (res.layout.overdraw) encoder.clearBuffer(res.pagePool[PAGED_SHADOW_POOL_SLICES]!)
  frame.rt = rt
  frame.device = device
  frame.encoder = encoder
  frame.cam = cam
  frame.projection = taaRenderProjection(rt, cam, renderProjection)
  frame.plan = plan
  // The compute throttle where the settings ask it: its buffers are cleared, and its kernels run, inside the marking.
  frame.throttle = plan.throttleReady ? pagedShadowThrottleState(device, res) : undefined
  frame.strength = strength
  frame.atlas = undefined
  return frame
}

/** The raster of the first `count` lights of `drawn`, with the tables kept for the occlusion and the pyramid built over what the view passes drew; the pyramid, none where every light was fully cached. */
function encodeRasterWork(
  frame: PagedShadowFrame,
  drawn: readonly PagedShadowLightAllocation[],
  count: number,
) {
  const { device, encoder, pagedShadow, plan } = frame
  const { res } = pagedShadow
  // Every light fully cached: no page to draw, no tables to keep, no pyramid to build. The next frame,
  // with no previous tables kept, culls once a view pass.
  if (count === 0) {
    pagedShadow.renderedStamp = plan.frameStamp
    return undefined
  }
  // The frame's tables kept for the occlusion's second cull and the next frame's first.
  keepOcclusionTables(encoder, res, { mapCount: plan.projectionCount, blocks: plan.tableBlocks })
  markPagedShadowMapsRendered(plan, drawn, count)
  encodePagedShadowRaster(frame, drawn, count)
  // The pyramid's last build of the frame, over what the view passes drew since their own build
  // between the two culls; over every held page where the settings the maps are planned with ask it
  // (`planMapSettings`: a set held for a move builds as its last plan, as its raster does).
  const pyramid = pagedShadowOcclusionContext(res, device)
  if (pyramid)
    preparePagedShadowPyramid(
      encoder,
      res,
      pyramid,
      pagedShadow.state.maps.shadows.shadowOcclusionFullUpdate,
    )
  return pyramid
}

/** What draws casters of its own into the pages a frame cleared, after the raster and before the
 *  clears' list is let go and the static layer merged (`encodePagedShadowFrame`'s `castCleared`):
 *  the pass slots' `shadowPagesCleared` point. */
export type PagedShadowClearedCasters = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  res: PagedShadowResources,
) => void

/**
 * The frame's GPU work of the paged shadow maps, after the light lists and before the lighting:
 * invalidation, page management, marking, allocation, raster and post-render; the projection, whose
 * screen rays march the depth pyramid, is held for after it (`encodeHeldPagedShadowProjection`).
 * Between the raster and the post-render, `castCleared` draws the casters the engine's raster does
 * not hold — the grass blades' — into the pages the frame cleared, its list still standing: the
 * occlusion pyramid's last build and the static layer's merge meet them as the raster's own.
 */
export function encodePagedShadowFrame(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  castCleared?: PagedShadowClearedCasters,
) {
  const { lights, gpu } = rt,
    pagedShadow = lights.pagedShadow,
    plan = pagedShadow?.plan
  if (!pagedShadow || !plan || !gpu.surfaces || !gpu.depthView || !gpu.deferred) return
  const { res, state } = pagedShadow
  const drawing = plan.projectionCount !== 0
  // Per-page dispatcher ids: every map with projection data this frame .
  const scratch = frameScratch(pagedShadow)
  const perPage = pagedShadowCachePerPageBins(state.cache, scratch.perPage)
  const pmFrame = pageManagementFrameOf(device, pagedShadow, plan, perPage)
  // The render-scale controller is given the time budget each frame, named or not.
  const strength = askPagedShadowThrottleStrength(
    rt,
    state.maps.shadows.shadowDynamicResolutionTimeBudgetMs,
  )
  const frame = drawing
    ? pagedShadowFrameOf(scratch.frame, rt, device, encoder, cam, plan, strength)
    : undefined
  const steps = frontRun.begin(encoder)
  encodePagedShadowChanges(rt, device, steps, pagedShadow, plan, encoder)
  const views = frame && encodePagedShadowMarking(steps, frame, scratch, perPage, pmFrame)
  steps.end()
  // The list the stale read, emptied once the run's passes are done.
  if (lights.casts) endCastInvalidation(encoder, lights.casts)
  if (!frame || !views) {
    pagedShadow.renderedStamp = plan.frameStamp
    return
  }
  frame.atlas = atlasFrameOf(pagedShadow, scratch, plan)
  const drawn = rasterLights(plan, scratch.raster)
  // Every light fully cached: no page to draw, no tables to keep, no pyramid to build. The next frame,
  // with no previous tables kept, culls once a view pass.
  const pyramid = encodeRasterWork(frame, scratch.raster, drawn)
  // The casters of the pass slots, read off the pages the frame cleared before their list is reset.
  castCleared?.(rt, device, encoder, cam, res)
  // The build and the post-render follow one another: one compute pass, but on a frame timed per pass.
  resetPagedShadowClearArgs(encoder, res, pmFrame)
  resetPagedShadowFilterable(encoder, res, pmFrame)
  const tail = tailRun.begin(encoder)
  if (pyramid) encodePagedShadowPyramid(tail, res, pyramid)
  encodePagedShadowAfterRaster(tail, res, pmFrame)
  tail.end()
  const { holding } = scratch
  holding.frame = frame
  holding.views = views
  scratch.held = holding
}

/** @internal The classic shadow maps' atlas of the frame: the tiles the plan placed, in the buffer the dense marking wrote — none while its pipeline
 *  compiles, the atlas's asked beside it (`beginAtlas`) —; none while the maps are virtual or no tile was placed. The scratch's own record,
 *  written again at each frame. */
export function atlasFrameOf(
  pagedShadow: Pick<EnginePagedShadow, 'marking' | 'res'>,
  scratch: Pick<PagedShadowFrameScratch, 'marking' | 'atlas'>,
  plan: Pick<NonNullable<EnginePagedShadow['plan']>, 'projectionCount'>,
): PagedShadowFrame['atlas'] {
  const dense = scratch.marking.dense
  if (!dense || dense.atlas.placed === 0) return undefined
  const { atlas } = scratch
  atlas.plan = dense.atlas
  atlas.buffer = pagedShadow.marking.atlasBuffer()
  atlas.mapCount = plan.projectionCount
  atlas.cached = pagedShadow.res.layout.cacheEnabled
  return atlas
}

/** @internal The lights of `plan` the raster draws, written from the first entry of `out`: those not fully cached
 *  (`PagedShadowLightCache.isFullyCached`), a distant light drawn once, whose pages stay; their count. Written in place by index,
 *  the list never shortened, every reader reading it to the count: a list cut by `length` — to none on a frame whose
 *  lights are all cached, by half on a large drop — gives its store back, which the next frame that draws made again.
 *  Its entries are let go at the frame's end (`endFrameScratch`). */
export function rasterLights(
  plan: NonNullable<EnginePagedShadow['plan']>,
  out: PagedShadowLightAllocation[],
) {
  const { lights } = plan
  let drawn = 0
  for (let k = 0; k < lights.length; k++)
    if (!lights[k].entry.isFullyCached()) out[drawn++] = lights[k]
  return drawn
}

/** The page management's frame: the maps of `plan` over the frame's per-page bins `perPage`, and the
 *  settings it reads. */
function pageManagementFrameOf(
  device: GPUDevice,
  pagedShadow: EnginePagedShadow,
  plan: NonNullable<EnginePagedShadow['plan']>,
  perPage: ReturnType<typeof pagedShadowCachePerPageBins>,
): PagedShadowPageManagementFrame {
  const { shadows } = pagedShadow.state.maps
  return {
    device,
    mapCount: plan.projectionCount,
    perPageBins: perPage.all,
    directionalBins: perPage.directionalOnly,
    nextMapCount: plan.nextMapCount,
    options: {
      stats: pagedShadow.countersOn,
      lruAllocation: shadows.shadowCacheAllocateViaLru,
      fullClears: shadows.shadowForceFullPageClears,
      skipDynamicInvalidation: shadows.shadowCacheDebugSkipDynamicPageInvalidation,
    },
  }
}

/** @internal The suns' ids and the light ids, up where they changed; the suns `suns` holds this frame. A light ids buffer
 *  outgrown is retired (`retire`), never destroyed while the image's encoder, still open, may name it. */
export function uploadLightIds(
  { device, pagedShadow, plan }: Pick<PagedShadowFrame, 'device' | 'pagedShadow' | 'plan'>,
  suns: Uint32Array<ArrayBuffer>,
) {
  let directional = 0
  for (const light of plan.lights)
    if (light.kind === 'directional') suns[directional++] = light.firstId
  if (directional === 0) suns[0] = 0
  writeChanged(device, pagedShadow.directionalIds, suns, 0, Math.max(directional, 1))
  if (pagedShadow.lightIds.size < pagedShadow.lightIdsData.byteLength) {
    retire(device, pagedShadow.lightIds)
    pagedShadow.lightIds = lightIdsBuffer(device, pagedShadow.lightIdsData.byteLength)
  }
  writeChanged(
    device,
    pagedShadow.lightIds,
    pagedShadow.lightIdsData,
    0,
    pagedShadow.lightIdsData.length,
  )
  return directional
}

/** The marking's view of the image: its depth, normals and flags, the light lists and grid, the size and the shifts, the front layer and the strands'. */
function fillMarkingView(
  frame: PagedShadowFrame,
  scratch: PagedShadowFrameScratch,
  views: GPUTextureView[],
  directLights: GPUBuffer,
  tileLights: GPUBuffer,
  directional: number,
  front: ReturnType<typeof markingFrontLayer>,
) {
  const { rt, device, cam, projection, pagedShadow } = frame
  const { gpu } = rt
  // Read by index: a destructured pair walks an iterator, which the frame would make.
  const width = gpu.targetSize[0],
    height = gpu.targetSize[1]
  const view = scratch.markingView
  view.depth = gpu.depthView!
  view.normalRough = views[NORMALS_VIEW]
  view.flags = views[FLAGS_VIEW]
  view.view = gpu.deferred!.uniform
  view.directLights = directLights
  view.tileLights = tileLights
  // Made before the pass, the grid the projection and the lighting read after it.
  const gridWords = rt.lights.tiles!.worldStart
  view.lightGrid = pagedShadowLightGridFor(
    device,
    pagedShadowProjectionReserve(device, pagedShadow.res),
    Math.max(gridWords, 1),
  )
  view.gridCells =
    gridWords && rt.lights.tiles!.tilesX * rt.lights.tiles!.tilesY * LIGHT_SETTINGS.gridSlices
  view.lightPagedShadowIds = pagedShadow.lightIds
  view.sunMapIds = pagedShadow.directionalIds
  view.sunMapCount = directional
  view.viewSize[0] = width
  view.viewSize[1] = height
  view.viewToClip = pagedShadowForwardZViewToClip(projection, forwardZViewToClip)
  view.originShift[0] = -cam.eye[0]
  view.originShift[1] = -cam.eye[1]
  view.originShift[2] = -cam.eye[2]
  pagedShadowViewToShifted(view.viewToShifted as Float32Array, cam.view, view.originShift)
  view.front = front
  view.water = waterDepthMarked(rt)
  view.hair = gpu.hair?.visible?.shadow
  view.samples = sampledMarkingSamples(rt)
  view.frontSamples = sampledMarkingFrontSamples(rt)
  return view
}

/** The frame the marking's throttle runs for (`throttleAfterRects`), written before the marking is encoded and let go after. */
const throttleRun: { frame: PagedShadowFrame | undefined } = frameRecord({ frame: undefined })
/** The compute throttle of `throttleRun`'s frame, encoded into the marking's pass. */
const runThrottle = (pass: GPUComputePassEncoder) =>
  encodePagedShadowThrottle(pass, throttleRun.frame!)

/** @internal What the marking runs between its page rects and its tables (`PagedShadowMarkingFrame.afterRects`): the compute throttle where the
 *  frame runs it, one hook made once (`runThrottle`), the frame written into `throttleRun`; none otherwise. Where each frame made a
 *  closure of its frame, and its context. */
export function throttleAfterRects(frame: PagedShadowFrame) {
  if (!frame.throttle) return undefined
  throttleRun.frame = frame
  return runThrottle
}

/** The page marking, a compute pass of the run `steps`: the pool page addresses remapped to this frame's ids,
 *  then the marking's clears, coarse pages and every pixel of the visibility buffer. The suns' ids
 *  and the light ids go up only where they changed. */
function encodePagedShadowMarking(
  steps: ComputeRun,
  frame: PagedShadowFrame,
  scratch: PagedShadowFrameScratch,
  perPage: ReturnType<typeof pagedShadowCachePerPageBins>,
  pmFrame: PagedShadowPageManagementFrame,
) {
  const { rt, device, cam, pagedShadow, plan, throttle } = frame
  const { lights, gpu } = rt,
    { res } = pagedShadow
  // Read by index: a destructured pair walks an iterator, which the frame would make.
  const width = gpu.targetSize[0],
    height = gpu.targetSize[1]
  const directional = uploadLightIds(frame, scratch.suns)
  const views = gpu.surfaces!.views()
  const tiles = lights.tiles?.buffer
  const markingFrame = scratch.marking
  const front = markingFrontLayer(rt, frame.encoder, cam, frontSeenOf(rt), scratch.markingFront)
  markingFrame.mapCount = plan.projectionCount
  markingFrame.claimed = plan.claimedCount
  markingFrame.singleMaps = plan.singleCount
  markingFrame.perPage = perPage
  markingFrame.perspective = cam.perspective === 1
  markingFrame.settings = pagedShadow.state.maps.shadows
  markingFrame.throttled = !!throttle
  markingFrame.dense = denseOf(
    rt,
    cam,
    plan,
    pagedShadow.state.maps.shadows,
    width,
    height,
    device.limits.maxTextureDimension2D,
  )
  if (lights.buffer && tiles) {
    markingFrame.view = fillMarkingView(
      frame,
      scratch,
      views,
      lights.buffer,
      tiles,
      directional,
      front,
    )
  } else markingFrame.view = undefined
  const marking = steps.pass(MARKING_PASS)
  // The compute throttle runs inside the marking, between the page rects' initialisation and the page tables' clear, so that the
  // marking's pixels read the bias it adds to the maps' records.
  markingFrame.afterRects = throttleAfterRects(frame)
  encodePagedShadowPageCarry(marking, res, pmFrame)
  pagedShadow.marking.encode(marking, markingFrame)
  throttleRun.frame = undefined
  encodePagedShadowPageMapping(steps, res, pmFrame)
  return views
}
