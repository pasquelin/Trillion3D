import { sampledMarkingFrontSamples, sampledMarkingSamples } from '../../../sampledLights/engine.ts'
import { vsmViewToShifted } from '../froxel/froxelView.ts'
import { VSM_POOL_SLICES } from '../../../../lighting/shadows/vsm/constants.ts'
import { vsmLightGridFor, vsmProjectionReserve } from '../projection/projectionStore.ts'
import { LIGHT_SETTINGS } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
// The frame's shadow-map work on the GPU, from the change boxes to the mask the lighting reads.
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  vsmCachePerPageBins,
  vsmPerPageFrame,
  vsmForwardZViewToClip,
  type VsmMarkingFrame,
  type VsmMarkingFront,
  type VsmMarkingView,
  type VsmPerPageFrame,
} from '../markingPass.ts'
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { writeChanged } from '../../../../gpu/core/writeChanged.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { taaRenderProjection } from '../../../../post/taa/frame.ts'
import {
  encodeVsmPageMapping,
  encodeVsmAfterRaster,
  encodeVsmPageCarry,
  resetVsmClearArgs,
  resetVsmFilterable,
} from '../pageManagementEncode.ts'
import type { VsmPageManagementFrame } from '../pageManagementPass.ts'
import type {
  VsmProjectionFrame,
  VsmProjectionLight,
  VsmProjectionSource,
  VsmProjectionTarget,
} from '../projection/projectionPass.ts'
import { markVirtualShadowRendered, type VsmLightAllocation } from '../frameSetup.ts'
import { encodeCastInvalidation, endCastInvalidation } from '../invalidation/castInvalidation.ts'
import { createCastChanges } from '../../../../lighting/shadows/casters/castChanges.ts'
import { encodeCastDiff } from '../../../../lighting/shadows/casters/castDiff.ts'
import { denseOf } from './vsmDense.ts'
import { lightIdsBuffer, type EngineVsm } from './engineVsm.ts'
import { VSM_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { encodeVsmRaster, type VsmFrame } from './vsmProject.ts'
import { askVsmThrottleStrength, encodeVsmThrottle, vsmThrottleState } from '../throttle.ts'
import {
  encodeVsmPyramid,
  prepareVsmPyramid,
  keepOcclusionTables,
  vsmOcclusionContext,
} from '../occlusion/occlusionPass.ts'
import { waterDepthMarked } from '../../../water/engine.ts'
import type { OnePassVariant } from './vsmAskProjection.ts'
import type { ProjectionLightRecord } from './vsmPlan.ts'
import {
  markingFrontLayer,
  newFrontSeen,
  newMarkingFront,
  type VsmFrontSeen,
} from './vsmFrontLayer.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { FLAGS_VIEW, viewOf } from '../../../../materials/surface/surfaceOutputs.ts'

/** The page marking's one compute pass (`markingPass.ts`). */
const MARKING_PASS: GPUComputePassDescriptor = { label: `${VSM_PASS_PREFIX}marking` }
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
interface VsmHeldProjection {
  frame: VsmFrame
  views: GPUTextureView[]
}

/** What a set's frames rebuild in place (`frameScratch`, kept on `EngineVsm.frameScratch`): the
 *  per-page entries and their bins, the suns' ids and the projection's context and sources. */
export interface VsmFrameScratch {
  perPage: VsmPerPageFrame
  suns: Uint32Array<ArrayBuffer>
  /** The image's projection, held until the depth pyramid holds its transparents (`encodeHeldVsmProjection`): `holding`, written
   *  again at each image that holds one, or none; let go at the frame's end (`finishVsmFrame`). */
  held?: VsmHeldProjection
  readonly holding: VsmHeldProjection
  /** The frame's context, written again at each image that draws (`vsmFrameOf`), its encoder, camera and plan let go at the
   *  frame's end. */
  readonly frame: VsmFrame
  /** The frame's projection context (`projectionContext`, `vsmProject.ts`), which the opaque
   *  projection reads; this frame's while `projecting`. */
  context: VsmProjectionFrame & { lights: VsmProjectionLight[] }
  /** The records the context's lights are written into, one a rank, kept once made (`writeProjectionLight`). */
  readonly lightRecords: ProjectionLightRecord[]
  projecting: boolean
  /** The opaque source and where its projection stores, their fields set each frame and let go at its end
   *  (`endFrameScratch`). */
  opaque: VsmProjectionSource
  target: VsmProjectionTarget
  /** The one pass the last projection would bind (`projectsOnePass`), which the frame entries start ahead (`startOnePassVariants`). */
  variant: OnePassVariant
  /** The marking's frame and its view of the engine's frame, their fields set each frame, the view's let go at its end. */
  marking: VsmMarkingFrame
  markingView: VsmMarkingView
  /** The translucent front layer the marking reads (`markingFrontLayer`) and the image it last ran for. */
  markingFront: VsmMarkingFront
  frontSeen: VsmFrontSeen
  /** The plan's lights the raster draws from its first entry, the fully cached ones left out (`rasterLights`, which
   *  counts them): never shortened. */
  raster: VsmLightAllocation[]
  /** A classic frame's atlas (`atlasFrameOf`), its fields set each frame. */
  atlas: NonNullable<VsmFrame['atlas']>
}
/** The projection's context before its first frame writes it (`projectionContext`). */
const restingContext = (): VsmFrameScratch['context'] => ({
  device: undefined as never,
  hizDepth: undefined as never,
  width: 0,
  height: 0,
  camera: { view: undefined as never, projection: undefined as never, perspective: true },
  frameIndex: 0,
  integrates: false,
  lights: [],
})

/** The marking's view of the engine's frame before its first frame writes it. */
const restingMarkingView = (): VsmFrameScratch['markingView'] => ({
  depth: undefined as never,
  normalRough: undefined as never,
  flags: undefined as never,
  view: undefined as never,
  directLights: undefined as never,
  tileLights: undefined as never,
  lightGrid: undefined as never,
  gridCells: 0,
  lightVsmIds: undefined as never,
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

const frameScratch = (vsm: EngineVsm) =>
  (vsm.frameScratch ??= {
    perPage: vsmPerPageFrame(),
    suns: new Uint32Array(vsm.directionalIds.size / 4),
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
    frontSeen: newFrontSeen(),
    raster: [],
    atlas: { plan: undefined as never, buffer: undefined, mapCount: 0, cached: false },
    holding: { frame: undefined as never, views: undefined as never },
    frame: {
      ...{ rt: undefined as never, device: undefined as never, encoder: undefined as never },
      ...{ cam: undefined as never, projection: renderProjection, vsm, plan: undefined as never },
      ...{ throttle: undefined, strength: 0, atlas: undefined },
    },
  })

/** The frame's statistics set from its plan, then the invalidation on the previous frame's maps,
 *  before the page addresses: the shadow changes the diff of the instances' boxes appends first, in
 *  this command buffer, then the CPU's boxes, one stale — the list, which it binds, made when no
 *  light cast yet. */
function encodeVsmChanges(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  vsm: EngineVsm,
  plan: NonNullable<EngineVsm['plan']>,
  encoder: GPUCommandEncoder,
) {
  const { lights } = rt,
    { res, stats } = vsm
  stats.lights = plan.lights.length
  stats.maps = plan.claimedCount
  stats.tableBlocks = plan.tableBlocks
  stats.pressureBiasStat = vsm.state.cache.pressureBias
  stats.render = undefined
  stats.projectionPasses = 0
  if (vsm.pendingDiff) encodeCastDiff(rt, device, steps, vsm.pendingDiff, encoder)
  vsm.pendingDiff = null
  const boxes = vsm.pendingBoxes,
    casts = boxes ? (lights.casts ??= createCastChanges(device)) : lights.casts
  stats.invalidationThreads = casts
    ? encodeCastInvalidation(
        steps,
        res,
        device,
        vsm.prevSlots,
        vsm.pendingCastMaps,
        boxes,
        casts,
        vsm.state.maps.shadows.shadowCacheInvalidateUseHzb,
      )
    : 0
  vsm.pendingBoxes = null
  vsm.pendingCastMaps = null
}

/** @internal The frame's context for a plan that draws, written into `frame` (the scratch's own, `VsmFrameScratch.frame`): the stats cleared, the
 *  throttle where the settings ask it, the projection of the render, no atlas until the marking places one. */
export function vsmFrameOf(
  frame: VsmFrame,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  plan: NonNullable<EngineVsm['plan']>,
  strength: number,
): VsmFrame {
  const { res } = frame.vsm
  // What the passes of the run read cleared before it: the overflow flags, cleared whatever the counters
  // say (they are read back every frame).
  encoder.clearBuffer(res.stats)
  // The overdraw view's slice, cleared whole each image: it counts the draws of this image alone.
  if (res.layout.overdraw) encoder.clearBuffer(res.pagePool[VSM_POOL_SLICES]!)
  frame.rt = rt
  frame.device = device
  frame.encoder = encoder
  frame.cam = cam
  frame.projection = taaRenderProjection(rt, cam, renderProjection)
  frame.plan = plan
  // The compute throttle where the settings ask it: its buffers are cleared, and its kernels run, inside the marking.
  frame.throttle = plan.throttleReady ? vsmThrottleState(device, res) : undefined
  frame.strength = strength
  frame.atlas = undefined
  return frame
}

/** The raster of the first `count` lights of `drawn`, with the tables kept for the occlusion and the pyramid built over what the view passes drew; the pyramid, none where every light was fully cached. */
function encodeRasterWork(frame: VsmFrame, drawn: readonly VsmLightAllocation[], count: number) {
  const { device, encoder, vsm, plan } = frame
  const { res } = vsm
  // Every light fully cached: no page to draw, no tables to keep, no pyramid to build. The next frame,
  // with no previous tables kept, culls once a view pass.
  if (count === 0) {
    vsm.renderedStamp = plan.frameStamp
    return undefined
  }
  // The frame's tables kept for the occlusion's second cull and the next frame's first.
  keepOcclusionTables(encoder, res, { mapCount: plan.projectionCount, blocks: plan.tableBlocks })
  markVirtualShadowRendered(plan, drawn, count)
  encodeVsmRaster(frame, drawn, count)
  // The pyramid's last build of the frame, over what the view passes drew since their own build
  // between the two culls; over every held page where the settings the maps are planned with ask it
  // (`planMapSettings`: a set held for a move builds as its last plan, as its raster does).
  const pyramid = vsmOcclusionContext(res, device)
  if (pyramid)
    prepareVsmPyramid(encoder, res, pyramid, vsm.state.maps.shadows.shadowOcclusionFullUpdate)
  return pyramid
}

/**
 * The frame's GPU work of the virtual shadow maps, after the light lists and before the lighting:
 * invalidation, page management, marking, allocation, raster and post-render; the projection, whose
 * screen rays march the depth pyramid, is held for after it (`encodeHeldVsmProjection`).
 */
export function encodeVsmFrame(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { lights, gpu } = rt,
    vsm = lights.vsm,
    plan = vsm?.plan
  if (!vsm || !plan || !gpu.surfaces || !gpu.depthView || !gpu.deferred) return
  const { res, state } = vsm
  const drawing = plan.projectionCount !== 0
  // Per-page dispatcher ids: every map with projection data this frame .
  const scratch = frameScratch(vsm)
  const perPage = vsmCachePerPageBins(state.cache, scratch.perPage)
  const pmFrame = pageManagementFrameOf(device, vsm, plan, perPage)
  // The render-scale controller is given the time budget each frame, named or not.
  const strength = askVsmThrottleStrength(
    rt,
    state.maps.shadows.shadowDynamicResolutionTimeBudgetMs,
  )
  const frame = drawing
    ? vsmFrameOf(scratch.frame, rt, device, encoder, cam, plan, strength)
    : undefined
  const steps = frontRun.begin(encoder)
  encodeVsmChanges(rt, device, steps, vsm, plan, encoder)
  const views = frame && encodeVsmMarking(steps, frame, scratch, perPage, pmFrame)
  steps.end()
  // The list the stale read, emptied once the run's passes are done.
  if (lights.casts) endCastInvalidation(encoder, lights.casts)
  if (!frame || !views) {
    vsm.renderedStamp = plan.frameStamp
    return
  }
  frame.atlas = atlasFrameOf(vsm, scratch, plan)
  const drawn = rasterLights(plan, scratch.raster)
  // Every light fully cached: no page to draw, no tables to keep, no pyramid to build. The next frame,
  // with no previous tables kept, culls once a view pass.
  const pyramid = encodeRasterWork(frame, scratch.raster, drawn)
  // The build and the post-render follow one another: one compute pass, but on a frame timed per pass.
  resetVsmClearArgs(encoder, res, pmFrame)
  resetVsmFilterable(encoder, res, pmFrame)
  const tail = tailRun.begin(encoder)
  if (pyramid) encodeVsmPyramid(tail, res, pyramid)
  encodeVsmAfterRaster(tail, res, pmFrame)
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
  vsm: Pick<EngineVsm, 'marking' | 'res'>,
  scratch: Pick<VsmFrameScratch, 'marking' | 'atlas'>,
  plan: Pick<NonNullable<EngineVsm['plan']>, 'projectionCount'>,
): VsmFrame['atlas'] {
  const dense = scratch.marking.dense
  if (!dense || dense.atlas.placed === 0) return undefined
  const { atlas } = scratch
  atlas.plan = dense.atlas
  atlas.buffer = vsm.marking.atlasBuffer()
  atlas.mapCount = plan.projectionCount
  atlas.cached = vsm.res.layout.cacheEnabled
  return atlas
}

/** @internal The lights of `plan` the raster draws, written from the first entry of `out`: those not fully cached
 *  (`VsmLightCache.isFullyCached`), a distant light drawn once, whose pages stay; their count. Written in place by index,
 *  the list never shortened, every reader reading it to the count: a list cut by `length` — to none on a frame whose
 *  lights are all cached, by half on a large drop — gives its store back, which the next frame that draws made again.
 *  Its entries are let go at the frame's end (`endFrameScratch`). */
export function rasterLights(plan: NonNullable<EngineVsm['plan']>, out: VsmLightAllocation[]) {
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
  vsm: EngineVsm,
  plan: NonNullable<EngineVsm['plan']>,
  perPage: ReturnType<typeof vsmCachePerPageBins>,
): VsmPageManagementFrame {
  const { shadows } = vsm.state.maps
  return {
    device,
    mapCount: plan.projectionCount,
    perPageBins: perPage.all,
    directionalBins: perPage.directionalOnly,
    nextMapCount: plan.nextMapCount,
    options: {
      stats: vsm.countersOn,
      lruAllocation: shadows.shadowCacheAllocateViaLru,
      fullClears: shadows.shadowForceFullPageClears,
      skipDynamicInvalidation: shadows.shadowCacheDebugSkipDynamicPageInvalidation,
    },
  }
}

/** @internal The suns' ids and the light ids, up where they changed; the suns `suns` holds this frame. A light ids buffer
 *  outgrown is retired (`retire`), never destroyed while the image's encoder, still open, may name it. */
export function uploadLightIds(
  { device, vsm, plan }: Pick<VsmFrame, 'device' | 'vsm' | 'plan'>,
  suns: Uint32Array<ArrayBuffer>,
) {
  let directional = 0
  for (const light of plan.lights)
    if (light.kind === 'directional') suns[directional++] = light.firstId
  if (directional === 0) suns[0] = 0
  writeChanged(device, vsm.directionalIds, suns, 0, Math.max(directional, 1))
  if (vsm.lightIds.size < vsm.lightIdsData.byteLength) {
    retire(device, vsm.lightIds)
    vsm.lightIds = lightIdsBuffer(device, vsm.lightIdsData.byteLength)
  }
  writeChanged(device, vsm.lightIds, vsm.lightIdsData, 0, vsm.lightIdsData.length)
  return directional
}

/** The marking's view of the image: its depth, normals and flags, the light lists and grid, the size and the shifts, the front layer and the strands'. */
function fillMarkingView(
  frame: VsmFrame,
  scratch: VsmFrameScratch,
  views: GPUTextureView[],
  directLights: GPUBuffer,
  tileLights: GPUBuffer,
  directional: number,
  front: ReturnType<typeof markingFrontLayer>,
) {
  const { rt, device, cam, projection, vsm } = frame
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
  view.lightGrid = vsmLightGridFor(
    device,
    vsmProjectionReserve(device, vsm.res),
    Math.max(gridWords, 1),
  )
  view.gridCells =
    gridWords && rt.lights.tiles!.tilesX * rt.lights.tiles!.tilesY * LIGHT_SETTINGS.gridSlices
  view.lightVsmIds = vsm.lightIds
  view.sunMapIds = vsm.directionalIds
  view.sunMapCount = directional
  view.viewSize[0] = width
  view.viewSize[1] = height
  view.viewToClip = vsmForwardZViewToClip(projection, forwardZViewToClip)
  view.originShift[0] = -cam.eye[0]
  view.originShift[1] = -cam.eye[1]
  view.originShift[2] = -cam.eye[2]
  vsmViewToShifted(view.viewToShifted as Float32Array, cam.view, view.originShift)
  view.front = front
  view.water = waterDepthMarked(rt)
  view.hair = gpu.hair?.visible?.shadow
  view.samples = sampledMarkingSamples(rt)
  view.frontSamples = sampledMarkingFrontSamples(rt)
  return view
}

/** The frame the marking's throttle runs for (`throttleAfterRects`), written before the marking is encoded and let go after. */
const throttleRun: { frame: VsmFrame | undefined } = frameRecord({ frame: undefined })
/** The compute throttle of `throttleRun`'s frame, encoded into the marking's pass. */
const runThrottle = (pass: GPUComputePassEncoder) => encodeVsmThrottle(pass, throttleRun.frame!)

/** @internal What the marking runs between its page rects and its tables (`VsmMarkingFrame.afterRects`): the compute throttle where the
 *  frame runs it, one hook made once (`runThrottle`), the frame written into `throttleRun`; none otherwise. Where each frame made a
 *  closure of its frame, and its context. */
export function throttleAfterRects(frame: VsmFrame) {
  if (!frame.throttle) return undefined
  throttleRun.frame = frame
  return runThrottle
}

/** The page marking, a compute pass of the run `steps`: the physical page addresses remapped to this frame's ids,
 *  then the marking's clears, coarse pages and every pixel of the visibility buffer. The suns' ids
 *  and the light ids go up only where they changed. */
function encodeVsmMarking(
  steps: ComputeRun,
  frame: VsmFrame,
  scratch: VsmFrameScratch,
  perPage: ReturnType<typeof vsmCachePerPageBins>,
  pmFrame: VsmPageManagementFrame,
) {
  const { rt, device, cam, vsm, plan, throttle } = frame
  const { lights, gpu } = rt,
    { res } = vsm
  // Read by index: a destructured pair walks an iterator, which the frame would make.
  const width = gpu.targetSize[0],
    height = gpu.targetSize[1]
  const directional = uploadLightIds(frame, scratch.suns)
  const views = gpu.surfaces!.views()
  const tiles = lights.tiles?.buffer
  const markingFrame = scratch.marking
  const front = markingFrontLayer(rt, cam, scratch.frontSeen, scratch.markingFront)
  markingFrame.mapCount = plan.projectionCount
  markingFrame.claimed = plan.claimedCount
  markingFrame.singleMaps = plan.singleCount
  markingFrame.perPage = perPage
  markingFrame.perspective = cam.perspective === 1
  markingFrame.settings = vsm.state.maps.shadows
  markingFrame.throttled = !!throttle
  markingFrame.dense = denseOf(
    rt,
    cam,
    plan,
    vsm.state.maps.shadows,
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
  encodeVsmPageCarry(marking, res, pmFrame)
  vsm.marking.encode(marking, markingFrame)
  throttleRun.frame = undefined
  encodeVsmPageMapping(steps, res, pmFrame)
  return views
}
