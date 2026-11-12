// The frame's shadow-map raster and projection (`vsmEncode.ts`).
import type { AtlasFrame } from '../../classic/atlas/atlasRaster.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { shadowCasterCount } from '../../../../geometry/clusters/clusterState.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  encodeVirtualShadowProjection,
  projectsLocals,
  writeVsmProjectionFrame,
} from '../projection/projectionPass.ts'
import {
  encodeVsmHairProjection,
  releaseVsmHairProjection,
  vsmHairMasks,
} from '../projection/hairProjectionPass.ts'
import { PER_LIGHT_MASK_LAYERS } from '../projection/maskFormat.ts'
import {
  beginDenoiseFrame,
  denoiseLayer,
  denoiseProjected,
  releaseDenoise,
  type DenoiseView,
} from '../denoise/denoisePass.ts'
import { encodeVsmVisualize, vsmVisualizeRequest } from '../projection/visualizePass.ts'
import {
  encodeFirstPersonSelfShadow,
  keepFirstPersonSelfShadow,
} from '../../firstPerson/selfShadow.ts'
import {
  afterBoth,
  encodeOnePassLocalSelfShadow,
  perLightSelfShadow,
  selfShadowLights,
} from './vsmSelfShadow.ts'
import {
  encodeOnePassLocalRayTraced,
  encodeRayTracedSuns,
  perLightRayTraced,
  rayTracedPlan,
  idleRayTraced,
  type RayTracedPlan,
} from './vsmRayTraced.ts'
import { sunCount, VSM_PROJECTION_MAX_PASS_LIGHTS } from '../projection/projectionView.ts'
import {
  capsuleCastsDirect,
  capsuleLightMask,
  capsuleLocalLayers,
  encodeCapsuleSunMasks,
} from '../../../capsuleShadows/host.ts'
import {
  encodeObjectShadowDepths,
  releaseObjectShadowDraw,
} from '../../../../blend/objectShadow/objectShadowDraw.ts'
import {
  objectShadowFrameOf,
  releaseObjectShadows,
  type ProjectedLight,
} from '../../perObject/objectShadowFrame.ts'
import { objectShadowsOn } from '../../perObject/objectShadowFeed.ts'
import { objectShadowContributor } from './vsmObjectShadow.ts'
import { contributorsHoldKey, contributorsLocal, type MaskContributor } from './maskContributors.ts'
import { encodeHairSurfaceShadow } from '../../../../hair/surfaceShadowPass.ts'
import { beginPerLightFrame } from '../projection/perLightPass.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import { followVsmDescentPeak, noteVsmRequestSet } from '../traversal/requests.ts'
import {
  shadowPageComputeGroup,
  shadowPageComputeLayout,
  shadowPageGroup,
} from '../../casters/pageGroup.ts'
import { lightingPhase } from '../../../surfaceCache/lighting/phase.ts'
import { taaRuns } from '../../../../frame/backend/state/renderScale.ts'
import { shadowEpoch } from '../../../../frame/backend/state/shadowEpoch.ts'
import { shadowsUnsettled } from '../../../../frame/backend/state/lights.ts'
import { lightGridCulled } from '../../../tiles/cullView.ts'
import { ensureMask, type VsmPerLightMask } from './vsmMask.ts'
import { vsmProjectionReserve } from '../projection/projectionStore.ts'
import { shadowsBatched, shadowsOnePass } from './vsmGates.ts'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { LIGHT_SETTINGS } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import type { VsmBoundLight } from '../mapViews.ts'
import type { EngineVsm } from './engineVsm.ts'
import type { VsmProjectionSource } from '../projection/projectionPass.ts'
import type { VsmFrameScratch } from './vsmEncode.ts'
import type { VsmThrottleState } from '../throttle.ts'
import { projectionLight } from './vsmPlan.ts'
import { sunCascadesOf } from './vsmDense.ts'
import {
  classicCascadeResolution,
  type CascadeAtlasSettings,
} from '../../classic/atlas/atlasPlan.ts'
import type { ClassicSettings, ClassicSun } from '../../classic/classicView.ts'
import { nearInCentimetres } from '../../classic/denseEntries.ts'
import { encodeFieldShadowSuns } from '../../classic/fieldShadow/fieldShadow.ts'
import { idleFieldShadow, releaseFieldShadow } from '../../classic/fieldShadow/fieldShadowKit.ts'
import { vsmRasterHeld, vsmRasterScene } from './vsmRasterScene.ts'
import { vsmMapSettings } from './vsmFarShadow.ts'
import { vsmTraceKey } from './vsmProjectionHold.ts'
import { encodeVsmRender } from '../render/renderPass.ts'
import { vsmSortedExtraRecords } from '../render/renderLists.ts'
import { vsmViewsLaid } from '../render/renderParamsWgsl.ts'
import { outOfMemoryContext } from '../../../../session/memory/outOfMemory.ts'
import { vsmShadowTessellation } from '../tessellation/shadowChain.ts'
import { bindCasterInputs, casterDecode, ensureCasterFeed } from '../../casters/casterFeed.ts'
import { cutListCaps, limitedCaps } from '../../../../geometry/dag/lists/cutListCaps.ts'
import { storageBufferCap } from '../../../../session/memory/pools.ts'
import { VSM_RENDER_RECORD_BYTES, vsmRecordCapacity } from '../constants.ts'
import { listOverflowMessage } from '../../../../geometry/dag/lists/listFeedback.ts'
import type { CutListCaps } from '../../../../geometry/dag/lists/cutListCaps.ts'

/** What a frame's VSM steps read: the engine, the device, the encoder, the camera, the projection
 *  the raster drew this image with (the TAA jitter in it, `taaRenderProjection`: the depth the
 *  marking and the projection reconstruct each pixel from was drawn jittered, #1363), the shadow
 *  maps and their plan. */
export interface VsmFrame {
  rt: WebgpuPagesRuntime
  device: GPUDevice
  encoder: GPUCommandEncoder
  cam: EngineCamera
  projection: Float64Array
  vsm: EngineVsm
  plan: NonNullable<EngineVsm['plan']>
  /** The compute throttle's buffers where it runs this frame (`vsmThrottleState`), and the strength the
   *  render-scale controller gave it (`askVsmThrottleStrength`). */
  throttle?: VsmThrottleState
  strength: number
  /** The classic shadow maps' atlas of the frame (`shadowVirtualEnable` off), set once the marking has placed the tiles. */
  atlas?: AtlasFrame
}

/** Says once per set that the GPU budget's room held the shadow raster's records short of the room
 *  asked, or held no list at all. */
function sayRoomLimited(rt: WebgpuPagesRuntime, vsm: EngineVsm, skipped: boolean) {
  if (vsm.said.has('raster')) return
  vsm.said.add('raster')
  rt.diag.engineDiagnostic(
    'gpu-out-of-memory',
    skipped
      ? 'The GPU budget holds no shadow raster lists this frame: its pages wait'
      : 'The GPU budget holds the shadow raster to fewer records: the pages past them wait',
    outOfMemoryContext('shadow', null),
  )
}

/** Says once per set that the classic shadow maps' atlases are too small for the tile of some maps, which then draw no shadow. */
function sayAtlasTooSmall(rt: WebgpuPagesRuntime, vsm: EngineVsm, left: number) {
  if (vsm.said.has('atlas')) return
  vsm.said.add('atlas')
  rt.diag.engineDiagnostic(
    'gpu-out-of-memory',
    `${left} classic shadow maps are larger than the depth atlas the device or shadowWholeSceneCacheMb allows: they draw no shadow`,
    outOfMemoryContext('shadow', null),
  )
}

/** The records a view pass of the raster holds room for, fixed: the cut's cap of visible clusters
 *  (`cutMaxVisibleClusters`, held to the device: `limitedCaps`) times the raster's indirection
 *  multiplier (`vsmRecordCapacity`), within one binding of records, the sorted list's extra records
 *  for `maps` maps (`vsmSortedExtraRecords`) among them. */
const recordLimit = (rt: WebgpuPagesRuntime, device: GPUDevice, maps: number) =>
  clamp(
    Math.floor(storageBufferCap(device.limits) / VSM_RENDER_RECORD_BYTES) -
      vsmSortedExtraRecords(maps, vsmViewsLaid(device)),
    1,
    vsmRecordCapacity(
      limitedCaps(cutListCaps(rt.context), device.limits).visible,
      readShadowSetting(rt, 'shadowRasterIndirectionMultiplier'),
    ),
  )

/** The casters of this frame, written into those `vsm`'s raster holds (`vsmRasterHeld`) but for the
 *  records and the compute rows, which `encodeVsmRaster` sets after the tessellation; none where
 *  nothing resident may cast — the pages drawn empty — or where a table or the decode is missing —
 *  the pages wait, none kept as cached. */
function heldCasters({ rt, device, vsm, plan }: VsmFrame) {
  const { lights: sceneLights, layout, rootWorlds } = rt
  const cut = rt.run.gpuSelection,
    tables = cut?.cutTables()
  const { pageLayout, rootWords } = sceneLights
  const rootBoxes = rootWorlds?.boxes
  if (!cut || !tables || !pageLayout || !rootWords || !rootBoxes) return undefined
  const rows = layout.placement.packedCount,
    candidates = shadowCasterCount(layout.clusters)
  // Nothing resident that may cast: the pages are drawn empty.
  if (rows <= 0 || candidates <= 0) {
    vsm.renderedPlan = plan
    return undefined
  }
  // The clusters that may cast, within the cut's cap of candidate clusters.
  const room = Math.min(candidates, cutListCaps(rt.context).candidates)
  const feed = ensureCasterFeed(rt, device, room)
  const pageGroup = shadowPageGroup(rt, device)
  // The decode of the casters compiling, or a table missing: the pages wait, none is kept as cached.
  if (!pageGroup || !casterDecode(device).ready || !bindCasterInputs(rt, feed)) return undefined
  vsm.renderedPlan = plan
  const { casters } = vsmRasterHeld(vsm, rt)
  casters.cut = cut
  casters.tables = tables
  casters.feed = feed
  casters.rootWords = rootWords
  casters.rootBoxes = rootBoxes
  casters.rows = rows
  casters.candidates = candidates
  casters.room = room
  casters.pageLayout = pageLayout
  casters.pageGroup = pageGroup
  return casters
}

/** The shadow raster of `lights`, the plan's but the fully cached ones: every resident cluster that may
 *  cast, listed and decoded as the casters of this frame, each map view selecting its own level of
 *  detail of them. Its casters, scene and frame are the ones the set holds, written again
 *  (`vsmRasterHeld`). */
export function encodeVsmRaster(f: VsmFrame, lights: readonly VsmBoundLight[]) {
  const { rt, device, encoder, cam, vsm, plan, atlas } = f
  const casters = heldCasters(f)
  if (!casters) return
  const held = vsmRasterHeld(vsm, rt)
  const tessellation = vsmShadowTessellation(rt, device, vsm, casters.pageLayout)
  casters.records = recordLimit(rt, device, vsm.res.layout.mapSlots)
  // The software half's page rows: the same entries, seen by the compute stage.
  const computeGroup = shadowPageComputeGroup(rt, device)
  if (computeGroup) {
    held.compute.layout = shadowPageComputeLayout(device)
    held.compute.group = computeGroup
  }
  casters.pageCompute = computeGroup ? held.compute : undefined
  const scene = vsmRasterScene(rt, held, cam, plan, tessellation)
  if (atlas?.plan.left.length) sayAtlasTooSmall(rt, vsm, atlas.plan.left.length)
  const { frame } = held
  frame.device = device
  frame.lights = lights
  frame.throttle = f.throttle
  frame.atlas = atlas
  // The streaming reads the shadow views' requests of this set (`vsmShadowRequestCuts`).
  noteVsmRequestSet(rt, vsm.res)
  const stats = encodeVsmRender(encoder, vsm.res, frame, scene)
  vsm.stats.render = stats
  if (stats?.roomLimited) sayRoomLimited(rt, vsm, stats.passes === 0 && !stats.empty)
  followDescentPeak(rt, vsm, casters.tables.descent.caps)
  // No list within the budget's room: no page drawn, none kept as cached.
  if (stats?.passes === 0 && !stats.empty) vsm.renderedPlan = undefined
}

/** The shadow views' descent asked past its budget (`followVsmDescentPeak`): every light's pages drawn
 *  again under the budget its mark raised, a mark past the cut's caps `caps` said as the cut's lists say theirs. */
function followDescentPeak(rt: WebgpuPagesRuntime, vsm: EngineVsm, caps: CutListCaps) {
  followVsmDescentPeak(
    vsm.res,
    caps,
    () => {
      vsm.state.cache.invalidate()
      rt.run.gate.resourcesChanged(CAUSE.shadowNodes)
    },
    (overflow) =>
      rt.diag.engineDiagnostic('gpu-cut-lists', listOverflowMessage(overflow), {
        kind: 'warning',
        ...overflow,
      }),
  )
}

const classicSuns: ClassicSun[] = []
const classicScratch = {
  suns: classicSuns,
  nearCentimetres: 0,
  cascadeResolution: 0,
  settings: undefined as unknown as ClassicSettings,
}

/** The classic shadows' words of the frame's view (`shadowVirtualEnable` off): its suns, with the cascades their lights name, and the settings. */
function classicOf(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  plan: NonNullable<EngineVsm['plan']>,
  shadows: ClassicSettings & CascadeAtlasSettings,
  maxTextureSide: number,
) {
  classicSuns.length = 0
  for (const lane of plan.projected) {
    if (!lane.clipmap || lane.firstPerson) continue
    const light = rt.lights.store.light(lane.id)
    classicSuns.push({
      mapId: lane.firstId,
      cascades: light && sunCascadesOf(light),
    })
  }
  classicScratch.nearCentimetres = nearInCentimetres(cam.near)
  classicScratch.cascadeResolution = classicCascadeResolution(shadows, maxTextureSide)
  classicScratch.settings = shadows
  return classicScratch
}

/** Whether the frame averages its rays over time (`VsmProjectionFrame.integrates`): the temporal antialiasing runs (`taaRuns`, the reader every pass uses) and the temporal sequences
 *  are not frozen (`noiseFrame` draws a frozen session at phase zero, every image the same jitter). Where it does not, a trace takes at least `VSM_UNFILTERED_RAYS`. */
const vsmFrameIntegrates = (rt: WebgpuPagesRuntime) =>
  taaRuns(rt) && rt.context.freezeTemporalSequences !== true

/** The frame's projection context (`VsmProjectionFrame`), rebuilt in place in `scratch` from the
 * plan's lights a channel reads (`planVsmFrame`), the camera, the phase and the depth
 * pyramid, and written once into the view uniform (`writeVsmProjectionFrame`): what the opaque
 * projection and the translucent layers' traces read, whether the projection runs or is held. None when the plan
 * holds no light — every lamp culled, its cache entries still counted —: every light then reads no
 * shadow (`planVsmFrame` assigns −1), so no pixel reads a mask —, nor without the pyramid. */
function projectionContext(
  { rt, device, cam, projection, vsm, plan }: VsmFrame,
  scratch: VsmFrameScratch,
) {
  const { lights, gpu } = rt
  const store = lights.store
  const context = scratch.context
  const projected = context.lights
  const reads = Math.min(plan.projected.length, VSM_PROJECTION_MAX_PASS_LIGHTS)
  projected.length = reads
  for (let k = 0; k < reads; k++) {
    const l = plan.projected[k]
    projected[k] = projectionLight(store.light(l.id)!, l.firstId, plan.firstPersonOf.get(l.id))
  }
  // The depth the screen ray marches, its pyramid complete (`encodeDepthPyramid`).
  const hizDepth = rt.vis.gpuHiz?.depth()
  if (!projected.length || !hizDepth) return undefined
  context.device = device
  context.hizDepth = hizDepth
  context.width = gpu.targetSize[0]
  context.height = gpu.targetSize[1]
  context.camera.view = cam.view
  context.camera.projection = projection
  context.camera.perspective = cam.perspective === 1
  context.frameIndex = lightingPhase(rt)
  context.integrates = vsmFrameIntegrates(rt)
  const { shadows } = vsmMapSettings(rt)
  context.trace = shadows
  context.classic = shadows.shadowVirtualEnable
    ? undefined
    : classicOf(rt, cam, plan, shadows, device.limits.maxTextureDimension2D)
  context.visualize = vsmVisualizeRequest(rt.run.diagnostic, shadows, plan.projected)
  writeVsmProjectionFrame(vsm.res, context)
  scratch.projecting = true
  return context
}

/** The names of the context's lights, in its order (`encodeHairSurfaceShadow`). */
const hairLightIds: string[] = []

/** The lights of the context as the translucent object shadows read them, refilled by each image that has any. */
const translucentLights: { light: ProjectedLight['light']; mapId: number }[] = []

/** The shadows laid into the masks beside the projection (`MaskContributor`), refilled by each image. */
const contributors: MaskContributor[] = []

/** The ranks, in the light buffer, of the context's lights, indexed as they are (`takePerLightPath`). */
const perLightRanks: number[] = []

/** The per-light path of the frame (`shadowOnePassProjection` or `clusteredDeferredShading` false): the shadowed local lights of the
 *  context, past its suns, each to be lit alone by the lighting (`perLightPass.ts`). With a `mask` each is projected alone into
 *  a layer of it; without (`shadowOnePassProjection`), each reads its lane of the one-pass projection's packed mask. */
function takePerLightPath(
  frame: VsmFrame,
  context: NonNullable<ReturnType<typeof projectionContext>>,
  source: VsmProjectionSource,
  mask: VsmPerLightMask | undefined,
  hairShadow: GPUTextureView | undefined,
  selfShadow: GPUTextureView[] | undefined,
  traced: RayTracedPlan | undefined,
  views: GPUTextureView[],
  denoise: { view: DenoiseView; iterations: { suns: number; locals: number } } | undefined,
) {
  const { rt, device, vsm, plan, cam } = frame
  perLightRanks.length = context.lights.length
  for (let k = sunCount(context.lights); k < context.lights.length; k++)
    perLightRanks[k] = rt.lights.store.slotOf(plan.projected[k].id)
  return beginPerLightFrame({
    device,
    res: vsm.res,
    frame: context,
    source,
    mask,
    ranks: perLightRanks,
    // The classic projection clears each light's mask layer before it draws it, as the reference's classic branch does and its virtual one does not.
    forceClear:
      readShadowSetting(rt, 'shadowForcePerLightMaskClear') ||
      !readShadowSetting(rt, 'shadowVirtualEnable'),
    afterMask:
      mask &&
      afterBoth(
        afterBoth(
          capsuleLightMask(rt, cam),
          selfShadow && perLightSelfShadow(frame, context.lights, selfShadow),
        ),
        traced?.locals ? perLightRayTraced(frame, context.lights, traced, views) : undefined,
      ),
    hairShadow,
    // The shadow mask denoise (`shadowDenoise`): the layer filtered once its light's shadow is complete; the contributors' shadows, which need
    // none, laid after it.
    afterLayer:
      mask &&
      afterBoth(
        denoise?.iterations.locals
          ? (encoder, _light, layer, rect) =>
              denoiseLayer(
                device,
                encoder,
                denoise.view,
                denoise.iterations.locals,
                layer,
                [mask.texture.width, mask.texture.height],
                rect,
              )
          : undefined,
        contributors.length ? contributorsLocal(contributors) : undefined,
      ),
  })
}

/** The opaque projection's inputs: the image's depth, normals and flags, the surfaces' words and the lights the lighting walks, in the cells of its grid. */
function fillOpaqueSource(
  rt: WebgpuPagesRuntime,
  scratch: VsmFrameScratch,
  views: GPUTextureView[],
) {
  const { lights, gpu } = rt
  const source = scratch.opaque
  source.depth = gpu.depthView!
  source.normalRough = views[1]
  source.flags = views[3]
  source.subsurface = gpu.surfaces!.subsurfaceView
  source.lobes = gpu.surfaces!.lobesView
  // The local lights' pass walks the lights the lighting walks, in the cells of its grid.
  source.deferredView = gpu.deferred!.uniform
  source.directLights = lights.buffer
  source.tileLights = lights.tiles?.buffer
  source.gridCells =
    lights.tiles && lights.tiles.tilesX * lights.tiles.tilesY * LIGHT_SETTINGS.gridSlices
  return source
}

/** The classic shadows' lights are shaded by the strands too (the strands' deep shadow or voxels, laid on the maps'): a layer a light. */
function classicHairShadow(
  { rt, device, cam, plan }: VsmFrame,
  context: NonNullable<ReturnType<typeof projectionContext>>,
  steps: ComputeRun,
  normals: GPUTextureView,
) {
  if (!context.classic) return undefined
  hairLightIds.length = context.lights.length
  for (let k = 0; k < context.lights.length; k++) hairLightIds[k] = plan.projected[k].id
  return encodeHairSurfaceShadow(rt, device, steps, cam, hairLightIds, normals)
}

/** The projection's target: the masks it writes, the light grid, the strands' shadow and the capsules' layers. */
function fillTarget(
  frame: VsmFrame,
  steps: ComputeRun,
  scratch: VsmFrameScratch,
  context: NonNullable<ReturnType<typeof projectionContext>>,
  mask: ReturnType<typeof ensureMask>,
  grid: ReturnType<typeof vsmProjectionReserve>['lightGrid'] | undefined,
  onePass: boolean,
  hairShadow: GPUTextureView | undefined,
  selfShadow: GPUTextureView[] | undefined,
  traced: RayTracedPlan | undefined,
  views: GPUTextureView[],
) {
  const { rt, cam } = frame
  const target = scratch.target
  target.suns = mask.sunsView
  target.locals = mask.localsView
  target.localFormat = mask.localFormat
  target.lightGrid = grid
  target.onePass = onePass
  target.hairShadow = hairShadow
  // The layers of the local lights' capsule shadows are made too where the first-person self shadow is taken into them (`selfShadow`, the surfaces' views).
  const layers =
    onePass && mask.locals
      ? capsuleLocalLayers(
          rt,
          cam,
          steps.apart(),
          context.lights,
          sunCount(context.lights),
          !!selfShadow || !!traced?.locals || contributors.some((c) => c.onePassLayer),
        )
      : undefined
  target.capsule = layers?.array
  if (layers && selfShadow)
    encodeOnePassLocalSelfShadow(frame, steps.apart(), context.lights, layers.each, selfShadow)
  if (layers && traced?.locals)
    encodeOnePassLocalRayTraced(frame, steps.apart(), traced, context.lights, layers.each, views)
  if (layers)
    for (const c of contributors)
      c.onePassLayer?.(frame, steps.apart(), context.lights, layers.each)
  return target
}

/** The inputs the projection hold compares to the last projection's (`vsmProjectionHold.ts`). */
function writeProjectionHold(
  { rt, cam, projection, vsm }: VsmFrame,
  context: NonNullable<ReturnType<typeof projectionContext>>,
  source: VsmProjectionSource,
  onePass: boolean,
  maxLights: number,
  gridWords: number,
) {
  const { lights, gpu } = rt
  const hold = vsm.projectionHold.inputs
  hold.view = cam.view
  hold.projection = projection
  hold.revisions = rt.run.gate.revisions
  hold.lightsEpoch = lights.store.epoch
  hold.shadowEpoch = shadowEpoch(lights)
  hold.phase = context.frameIndex
  hold.trace = vsmTraceKey(context.trace!, context.integrates)
  hold.size = gpu.allocatedSize
  // Zero: the one-pass projection is off, no pixel keeps a light in its mask.
  hold.maxLights = onePass ? maxLights : 0
  hold.lights = context.lights
  hold.gridCells = source.gridCells ?? 0
  hold.gridWords = gridWords
  hold.gridCulled = lightGridCulled()
  hold.cullBackfacing = readShadowSetting(rt, 'shadowCullBackfacingPixels')
  hold.contributors = contributorsHoldKey(contributors)
  const { field } = hold
  // The cascade of the distance fields is the classic suns' alone: the virtual maps' projection reads none of its settings, which then stay at their idle values.
  if (!context.classic) {
    field.generation = field.revision = 0
    field.shadowing = field.fullResolution = false
    field.quality = 0
    field.distanceScale = field.farTransitionScale = 1
    return
  }
  field.generation = rt.distanceFields?.scene?.meshes.generation ?? 0
  field.revision = rt.distanceFields?.scene?.meshes.revision ?? 0
  field.shadowing = readShadowSetting(rt, 'distanceFieldShadowing')
  field.quality = readShadowSetting(rt, 'distanceFieldShadowQuality')
  field.fullResolution = readShadowSetting(rt, 'distanceFieldShadowFullResolution')
  field.distanceScale = readShadowSetting(rt, 'distanceFieldDistanceScale')
  field.farTransitionScale = readShadowSetting(rt, 'distanceFieldFarTransitionScale')
}

/** Projection of the opaque surfaces: one pass, every light of the frame's context, four a layer
 *  of the engine's mask. A frame whose inputs are the last projection's, the shadow pages
 *  settled, runs none: its mask is that projection's (`vsmProjectionHold.ts`). The passes it ran:
 *  0 or 1. */
function encodeVsmProjection(
  frame: VsmFrame,
  steps: ComputeRun,
  scratch: VsmFrameScratch,
  views: GPUTextureView[],
) {
  const { rt, device, cam, vsm } = frame
  const context = projectionContext(frame, scratch)
  if (!context) {
    // The shadows stopped: the translucent object shadows' atlases, buffers and depth pass go with them (the table of the light profiles the blends read stays).
    releaseObjectShadows(rt.gpu)
    releaseObjectShadowDraw(rt, true)
    return 0
  }
  const { lights, gpu } = rt
  // At the targets' size, as the scene textures are at theirs: the view rect is its
  // top-left, and a dynamic-resolution step does not remake it.
  const [width, height] = gpu.allocatedSize
  const suns = sunCount(context.lights)
  const maxLights = readShadowSetting(rt, 'shadowOnePassProjectionMaxLightsPerPixel')
  // The one-pass projection, or each shadowed local light alone, lit after the others.
  const onePass = shadowsOnePass(rt)
  // The shadow mask denoise (`shadowDenoise`, a deliberate addition beyond the reference): its filter passes, none for off,
  // nor for a kind of light that takes no ray: its filtered read holds no grain to remove.
  const denoiseOn = readShadowSetting(rt, 'shadowDenoise')
  const passes = (
    rays: 'shadowRayCountDirectional' | 'shadowRayCountLocal',
    iterations: 'shadowDenoiseIterationsDirectional' | 'shadowDenoiseIterations',
  ) => (denoiseOn && readShadowSetting(rt, rays) ? readShadowSetting(rt, iterations) : 0)
  const denoiseIterations = {
    suns: passes('shadowRayCountDirectional', 'shadowDenoiseIterationsDirectional'),
    locals: passes('shadowRayCountLocal', 'shadowDenoiseIterations'),
  }
  beginDenoiseFrame(device)
  if (!denoiseIterations.suns && !denoiseIterations.locals) releaseDenoise(device)
  const mask = ensureMask(device, vsm, width, height, {
    suns,
    onePass,
    localLights: maxLights,
    perLightLayers: Math.min(context.lights.length - suns, PER_LIGHT_MASK_LAYERS),
  })
  const source = fillOpaqueSource(rt, scratch, views)
  // The shadowed lights' grid the marking pruned, over the light grid's view part, read before the hold
  // is asked: a grid made again runs the pass.
  const gridWords = lights.tiles?.worldStart ?? 0
  const grid = gridWords ? vsmProjectionReserve(device, vsm.res).lightGrid : undefined
  const hairShadow = classicHairShadow(frame, context, steps, views[1])
  // The lights that give the first-person pixels a self shadow: their masks are projected again, not held.
  const selfShadow = selfShadowLights(rt, vsm.state.maps.shadows, context.lights)
  const selfLocals = selfShadow.locals ? views : undefined
  // The translucent objects' shadows of the lights, read back into their masks; none unless an object casts one (a surface that asks its shadow,
  // or the volumetric shadows' switch with the classic maps: `objectShadowsOn`).
  const objectShadows = objectShadowsOn(rt)
  if (objectShadows) {
    translucentLights.length = context.lights.length
    for (let k = 0; k < context.lights.length; k++) {
      const projected = frame.plan.projected[k]
      const light = lights.store.light(projected.id)!
      const held = translucentLights[k]
      if (held) {
        held.light = light
        held.mapId = projected.firstId
      } else translucentLights[k] = { light, mapId: projected.firstId }
    }
  }
  const translucent = objectShadowFrameOf(
    rt,
    device,
    cam,
    translucentLights,
    rt.vis.gpuHiz?.depth(),
    objectShadows,
  )
  // The subjects' translucent surfaces drawn from their lights into the atlases the masks read back.
  if (translucent) encodeObjectShadowDepths(rt, device, steps.apart(), translucent)
  contributors.length = 0
  if (translucent) contributors.push(objectShadowContributor(translucent))
  // The lights that cast their shadow by rays: their masks are traced again each image, not held.
  const traced = rayTracedPlan(frame, vsm.state.maps.shadows, context.lights)
  // Each shadowed local light lit alone: from a layer of its own mask, or, with the one-pass projection and the grid's pass left out
  // of the lighting, from its lane of the packed mask.
  const perLightMask = onePass ? undefined : mask.perLight
  const denoise =
    denoiseIterations.suns || denoiseIterations.locals
      ? {
          view: {
            view: context.camera.view,
            projection: context.camera.projection,
            width: context.width,
            height: context.height,
            depth: source.depth,
            normals: source.normalRough,
          },
          iterations: denoiseIterations,
        }
      : undefined
  const perLight = (onePass ? !shadowsBatched(rt) : perLightMask)
    ? takePerLightPath(
        frame,
        context,
        source,
        perLightMask,
        hairShadow,
        selfLocals,
        traced,
        views,
        denoise,
      )
    : undefined
  writeProjectionHold(frame, context, source, onePass, maxLights, gridWords)
  vsm.projectionHold.inputs.denoise = denoiseIterations.locals
  vsm.projectionHold.inputs.denoiseDirectional = denoiseIterations.suns
  // What the pass writes and the light grid of a new buffer run it again.
  const held = vsm.projectionHold.held(
    mask.suns,
    mask.locals ?? mask.perLight?.texture,
    source.tileLights,
    grid,
  )
  // A capsule shadow moves with its object, and the strands' with them: the masks they are taken into are projected again, not held.
  // The first-person pixels' own shadow follows the first-person objects: the masks are projected again, not held.
  const standing =
    held &&
    !shadowsUnsettled(lights) &&
    !capsuleCastsDirect(rt) &&
    !hairShadow &&
    !selfShadow.suns &&
    !selfShadow.locals &&
    !traced &&
    !context.visualize
  // The per-light path is held with the projection: its lights are traced again where it is not.
  if (!standing) perLight?.markStale()
  const hair = gpu.hair?.visible?.shadow
  // The mask the cascade was laid into is held, but the water's kernels trace its lists again for this image.
  if (standing && suns && context.classic)
    encodeFieldShadowSuns(frame, steps.apart(), vsm.state.maps.shadows, suns, mask.sunsView, true)
  if (standing && !hair) releaseVsmHairProjection(vsm.res)
  if (standing && (!hair || vsmHairMasks(vsm.res))) return 0
  const target = fillTarget(
    frame,
    steps,
    scratch,
    context,
    mask,
    grid,
    onePass,
    hairShadow,
    selfLocals,
    traced,
    views,
  )
  const hairMasks = encodeVsmHairProjection(steps, vsm.res, context, source, target, hair)
  if (standing) return hairMasks ? 1 : 0
  if (!encodeVirtualShadowProjection(steps, vsm.res, context, source, target)) return 0
  // The virtual shadow map view the diagnostic mode asks for, drawn from the lights just projected.
  if (context.visualize)
    encodeVsmVisualize(steps, vsm.res, context, source, target, context.visualize)
  if (suns) encodeCapsuleSunMasks(rt, cam, steps.apart(), context.lights, suns, mask.sunsView)
  if (selfShadow.suns)
    encodeFirstPersonSelfShadow(
      rt,
      steps.apart(),
      vsm.state.maps.shadows,
      context.lights,
      suns,
      mask.sunsView,
      views,
    )
  if (traced?.suns)
    encodeRayTracedSuns(
      frame,
      steps.apart(),
      vsm.state.maps.shadows,
      traced,
      suns,
      mask.sunsView,
      views,
    )
  // The classic suns' distance-field cascade, past the last shadow-mapped one, laid into the same layers by the minimum.
  if (suns && context.classic)
    encodeFieldShadowSuns(frame, steps.apart(), vsm.state.maps.shadows, suns, mask.sunsView)
  else releaseFieldShadow(rt.gpu)
  // Every shadow is in the masks: they are denoised once, before the lighting reads them (a held projection keeps the result).
  if (denoise)
    denoiseProjected(device, steps, denoise.view, denoise.iterations, {
      suns: mask.suns,
      sunsView: mask.sunsView,
      sunCount: suns,
      // The locals' mask only where the projection wrote it (`projectsLocals`): a frame of suns
      // alone writes none, and its tiles, marks and filters would read 19 MB for nothing.
      locals: projectsLocals(context.lights, source, target) ? mask.locals : undefined,
      localsView: mask.localsView,
      localFormat: mask.localFormat,
    })
  // The contributors' shadows are smooth and the same at every image: laid after the denoise, which would spend itself on them.
  if (suns)
    for (const c of contributors) c.sun?.(steps.apart(), context.lights, suns, mask.sunsView)
  vsm.projectionHold.keep()
  return 1
}

/** The projection `encodeVsmFrame` held, encoded now that the depth pyramid holds this image's depth and
 *  its transparents' front (`encodeDepthPyramid`), which its screen rays march; none where none was held. */
export function encodeHeldVsmProjection(rt: WebgpuPagesRuntime, steps: ComputeRun) {
  holdVsmProjection(rt, steps)
  // A view that stopped running the classic suns' distance-field cascade (the projection ended early, or has no classic suns) lets its lists go.
  idleFieldShadow(rt.gpu, rt.run.frame)
  // Every image of the view, whether or not a light casts by rays (the projection may not run at all): what the ray traced shadow keeps idle is let go.
  idleRayTraced(rt)
  keepFirstPersonSelfShadow(rt.gpu, rt.run.frame)
}

/** The projection held for the image, encoded (`encodeHeldVsmProjection`). */
function holdVsmProjection(rt: WebgpuPagesRuntime, steps: ComputeRun) {
  const vsm = rt.lights.vsm,
    scratch = vsm?.frameScratch,
    held = scratch?.held
  if (!vsm || !scratch) return
  scratch.projecting = false
  // The per-light lights are those of the frame that takes the path (`takePerLightPath`).
  if (vsm.res.projection?.perLight) vsm.res.projection.perLight.frame = undefined
  if (!held) return
  scratch.held = undefined
  vsm.stats.projectionPasses = encodeVsmProjection(held.frame, steps, scratch, held.views)
}
