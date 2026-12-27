// The frame's shadow-map raster and projection (`pagedShadowEncode.ts`).
import type { AtlasFrame } from '../../classic/atlas/atlasRaster.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { shadowCasterCount } from '../../../../geometry/cluster/clusterState.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  encodeOpaqueShadowProjection,
  projectsLocals,
  writePagedShadowProjectionFrame,
} from '../projection/projectionPass.ts'
import {
  encodePagedShadowHairProjection,
  pagedShadowHairMasks,
} from '../projection/hairProjectionPass.ts'
import { releasePagedShadowHairProjection } from '../../../../lighting/shadows/pagedShadow/setHeld.ts'
import {
  PER_LIGHT_MASK_LAYERS,
  onePassMaskFormat,
} from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { encodeSunDisks } from '../projection/sunDisksProjection.ts'
import { beginDenoiseFrame, denoiseProjected, sunTilesFor } from '../denoise/denoisePass.ts'
import { encodeFrontSunShadow } from './pagedShadowFrontShadow.ts'
import { releaseDenoise } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import {
  encodePagedShadowVisualize,
  pagedShadowVisualizeRequest,
} from '../projection/visualizePass.ts'
import {
  encodeFirstPersonSelfShadow,
  keepFirstPersonSelfShadow,
} from '../../firstPerson/selfShadow.ts'
import {
  encodeOnePassLocalSelfShadow,
  perLightSelfShadow,
  selfShadowLights,
} from './pagedShadowSelfShadow.ts'
import {
  encodeOnePassLocalRayTraced,
  encodeRayTracedSuns,
  perLightRayTraced,
  rayTracedPlan,
  idleRayTraced,
  type RayTracedPlan,
} from './pagedShadowRayTraced.ts'
import {
  sunCount,
  PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import {
  capsuleCastsDirect,
  capsuleLightMask,
  capsuleLocalLayers,
  encodeCapsuleSunMasks,
} from '../../bodyShadows/host.ts'
import { releaseObjectShadowDraw } from '../../../../blend/objectShadow/objectShadowDraw.ts'
import { encodeObjectShadowDepths } from '../../perObject/objectShadowDepths.ts'
import {
  objectShadowFrameOf,
  releaseObjectShadows,
  type ProjectedLight,
} from '../../perObject/objectShadowFrame.ts'
import { objectShadowsOn } from '../../perObject/objectShadowFeed.ts'
import { objectShadowContributor } from './pagedShadowObjectShadow.ts'
import {
  contributorsHoldKey,
  perLightAfterLayer,
  type MaskContributor,
  type MaskDenoise,
} from './maskContributors.ts'
import { hairSurfaceShadow } from '../../../hair/engine.ts'
import { planWaterCaustics } from '../../../water/caustics/engine.ts'
import { beginPerLightFrame } from '../projection/perLightPass.ts'
import {
  followPagedShadowDescentPeak,
  notePagedShadowRequestSet,
} from '../../../../lighting/shadows/pagedShadow/traversal/requests.ts'
import {
  shadowPageComputeGroup,
  shadowPageComputeLayout,
  shadowPageGroup,
} from '../../../../lighting/shadows/casters/pageGroup.ts'
import { lightingPhase } from '../../../../lighting/surfaceAtlas/lighting/phase.ts'
import { taaRuns } from '../../../../frame/backend/state/renderScale.ts'
import { shadowEpoch } from '../../../../frame/backend/state/shadowEpoch.ts'
import { shadowsUnsettled } from '../../../../frame/backend/state/lights.ts'
import { lightGridCulled } from '../../../../lighting/tiles/cullView.ts'
import {
  ensureMask,
  type PagedShadowPerLightMask,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMask.ts'
import {
  pagedShadowSunsRayless,
  writeDenoiseIterations,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import { sunPenumbraOf } from './sunPenumbra.ts'
import { pagedShadowProjectionReserve } from '../projection/projectionStore.ts'
import {
  shadowsBatched,
  shadowsOnePass,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { projectsOnePass, type OnePassVariant } from './pagedShadowAskProjection.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { LIGHT_SETTINGS } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import type { PagedShadowBoundLight } from '../../../../lighting/shadows/pagedShadow/mapViews.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import type {
  PagedShadowProjectionSource,
  PagedShadowProjectionTarget,
} from '../projection/projectionPass.ts'
import type { PagedShadowFrameScratch } from './pagedShadowEncode.ts'
import type { PagedShadowThrottleState } from '../throttle.ts'
import { createProjectionLight, writeProjectionLight } from './pagedShadowPlan.ts'
import { createSunCascades, sunCascadesOf } from './classicSunCascades.ts'
import {
  classicCascadeResolution,
  type CascadeAtlasSettings,
} from '../../classic/atlas/atlasBudget.ts'
import {
  nearInCentimetres,
  type ClassicSettings,
  type ClassicSun,
} from '../../../../lighting/shadows/classic/classicView.ts'
import type { SunCascadeSettings } from '../../../../lighting/shadows/classic/cascadeSplits.ts'
import { encodeFieldShadowSuns } from '../../classic/fieldShadow/fieldShadow.ts'
import { idleFieldShadow, releaseFieldShadow } from '../../classic/fieldShadow/fieldShadowKit.ts'
import { pagedShadowRasterHeld, pagedShadowRasterScene } from './pagedShadowRasterScene.ts'
import { pagedShadowTraceKey } from './pagedShadowProjectionHold.ts'
import { encodePagedShadowRender } from '../render/renderPass.ts'
import {
  pagedShadowSortedExtraRecords,
  pagedShadowViewsLaid,
} from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { outOfMemoryContext } from '../../../../session/memory/outOfMemory.ts'
import { pagedShadowMapTessellation } from '../../../displacement/shadows/engine.ts'
import {
  bindCasterInputs,
  casterDecode,
  ensureCasterFeed,
} from '../../../../lighting/shadows/casters/casterFeed.ts'
import { followPagedShadowCasterRoom } from '../../../../lighting/shadows/casters/casterRoom.ts'
import { cutListCaps, limitedCaps } from '../../../../geometry/dag/lists/cutListCaps.ts'
import { storageBufferCap } from '../../../../session/memory/pools.ts'
import {
  PAGED_SHADOW_RENDER_RECORD_BYTES,
  pagedShadowRecordCapacity,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { frameRecord, type Written } from '../../../../frame/frameRecord.ts'
import { FLAGS_VIEW, viewOf } from '../../../../materials/surface/surfaceOutputs.ts'
import {
  afterMasksOf,
  projectionDenoise,
  projectionImage,
  type ProjectionImage,
} from './projectionImage.ts'

/** What a frame's paged shadow map steps read: the engine, the device, the encoder, the camera, the projection
 *  the raster drew this image with (the TAA jitter in it, `taaRenderProjection`: the depth the
 *  marking and the projection reconstruct each pixel from was drawn jittered, #1363), the shadow
 *  maps and their plan. */
export interface PagedShadowFrame {
  rt: WebgpuPagesRuntime
  device: GPUDevice
  encoder: GPUCommandEncoder
  cam: EngineCamera
  projection: Float64Array
  pagedShadow: EnginePagedShadow
  plan: NonNullable<EnginePagedShadow['plan']>
  /** The compute throttle's buffers where it runs this frame (`pagedShadowThrottleState`), and the strength the
   *  render-scale controller gave it (`askPagedShadowThrottleStrength`). */
  throttle?: PagedShadowThrottleState
  strength: number
  /** The classic shadow maps' atlas of the frame (`shadowVirtualEnable` off), set once the plan placed the tiles, its buffer once the
   *  dense marking wrote it. */
  atlas?: AtlasFrame
}

/** The place of the normals in the surfaces' views; the flags' is `FLAGS_VIEW`. */
const NORMALS_VIEW = viewOf('normalRough')

/** Says once per set that the GPU budget's room held the shadow raster's records short of the room
 *  asked, or held no list at all. */
function sayRoomLimited(rt: WebgpuPagesRuntime, pagedShadow: EnginePagedShadow, skipped: boolean) {
  if (pagedShadow.said.has('raster')) return
  pagedShadow.said.add('raster')
  rt.diag.engineDiagnostic(
    'gpu-out-of-memory',
    skipped
      ? 'The GPU budget holds no shadow raster lists this frame: its pages wait'
      : 'The GPU budget holds the shadow raster to fewer records: the pages past them wait',
    outOfMemoryContext('shadow', null),
  )
}

/** Says once per set that the classic shadow maps' atlases are too small for the tile of some maps, which then draw no shadow. */
function sayAtlasTooSmall(rt: WebgpuPagesRuntime, pagedShadow: EnginePagedShadow, left: number) {
  if (pagedShadow.said.has('atlas')) return
  pagedShadow.said.add('atlas')
  rt.diag.engineDiagnostic(
    'gpu-out-of-memory',
    `${left} classic shadow maps are larger than the depth atlas the device or shadowWholeSceneCacheMb allows: they draw no shadow`,
    outOfMemoryContext('shadow', null),
  )
}

/** The records a view pass of the raster holds room for, fixed: the cut's cap of visible clusters
 *  (`cutMaxVisibleClusters`, held to the device: `limitedCaps`) times the raster's indirection
 *  multiplier of the planned settings `shadows` (`pagedShadowRecordCapacity`), within one binding of
 *  records, the sorted list's extra records for `maps` maps (`pagedShadowSortedExtraRecords`) among them. */
const recordLimit = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  shadows: ShadowValues,
  maps: number,
) =>
  clamp(
    Math.floor(storageBufferCap(device.limits) / PAGED_SHADOW_RENDER_RECORD_BYTES) -
      pagedShadowSortedExtraRecords(maps, pagedShadowViewsLaid(device)),
    1,
    pagedShadowRecordCapacity(
      limitedCaps(cutListCaps(rt.context), device.limits).visible,
      shadows.shadowRasterIndirectionMultiplier,
    ),
  )

/** The casters of this frame, written into those `pagedShadow`'s raster holds (`pagedShadowRasterHeld`) but for the
 *  records and the compute rows, which `encodePagedShadowRaster` sets after the tessellation; none where
 *  nothing resident may cast — the pages drawn empty — or where a table or the decode is missing —
 *  the pages wait, none kept as cached. */
function heldCasters({ rt, device, pagedShadow, plan }: PagedShadowFrame) {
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
    pagedShadow.renderedStamp = plan.frameStamp
    return undefined
  }
  // The room follows the casters the frames found, within the clusters that may cast, the cut's cap
  // of candidate clusters, one binding of the device for each list it sizes and what the ledger admits.
  const missed = followPagedShadowCasterRoom(rt, device)
  const room = sceneLights.casterPeak.room
  const feed = ensureCasterFeed(rt, device, room, room)
  const pageGroup = shadowPageGroup(rt, device)
  // The decode of the casters compiling, or a table missing: the pages wait, none is kept as cached.
  if (!pageGroup || !casterDecode(device).ready || !bindCasterInputs(rt, feed)) return undefined
  pagedShadow.renderedStamp = plan.frameStamp
  const { casters } = pagedShadowRasterHeld(pagedShadow, rt)
  casters.cut = cut
  casters.tables = tables
  casters.feed = feed
  casters.rootWords = rootWords
  casters.rootBoxes = rootBoxes
  casters.rows = rows
  casters.candidates = candidates
  casters.room = room
  casters.missed = missed
  casters.pageLayout = pageLayout
  casters.pageGroup = pageGroup
  return casters
}

/** The shadow raster of the first `count` lights of `lights`, the plan's but the fully cached ones: every resident
 *  cluster that may cast, listed and decoded as the casters of this frame, each map view selecting its own level of
 *  detail of them. Its casters, scene and frame are the ones the set holds, written again
 *  (`pagedShadowRasterHeld`). */
export function encodePagedShadowRaster(
  f: PagedShadowFrame,
  lights: readonly PagedShadowBoundLight[],
  count: number,
) {
  const { rt, device, encoder, cam, pagedShadow, plan, atlas } = f
  const casters = heldCasters(f)
  if (!casters) return
  const held = pagedShadowRasterHeld(pagedShadow, rt)
  const tessellation = pagedShadowMapTessellation(rt, device, pagedShadow, casters.pageLayout)
  casters.records = recordLimit(
    rt,
    device,
    pagedShadow.state.maps.shadows,
    pagedShadow.res.layout.mapSlots,
  )
  // The software half's page rows: the same entries, seen by the compute stage.
  const computeGroup = shadowPageComputeGroup(rt, device)
  if (computeGroup) {
    held.compute.layout = shadowPageComputeLayout(device)
    held.compute.group = computeGroup
  }
  casters.pageCompute = computeGroup ? held.compute : undefined
  const scene = pagedShadowRasterScene(
    rt,
    held,
    cam,
    plan,
    tessellation,
    pagedShadow.state.maps.shadows,
  )
  if (atlas?.plan.leftCount) sayAtlasTooSmall(rt, pagedShadow, atlas.plan.leftCount)
  const { frame } = held
  frame.device = device
  frame.lights = lights
  frame.lightCount = count
  frame.throttle = f.throttle
  frame.atlas = atlas
  // The streaming reads the shadow views' requests of this set (`pagedShadowMapRequestCuts`).
  notePagedShadowRequestSet(rt, pagedShadow.res)
  const stats = encodePagedShadowRender(encoder, pagedShadow.res, frame, scene)
  pagedShadow.stats.render = stats
  if (stats?.roomLimited) sayRoomLimited(rt, pagedShadow, stats.passes === 0 && !stats.empty)
  // The descent asked past its budget: its pages drawn again, a mark past the caps said.
  const { peak } = held
  followPagedShadowDescentPeak(pagedShadow.res, casters.tables.descent.caps, peak.redraw, peak.say)
  // The casters' room grew to hold casters the frames before dropped: their pages drawn again.
  if (casters.missed) peak.redraw()
  // No list within the budget's room: no page drawn, none kept as cached.
  if (stats?.passes === 0 && !stats.empty) pagedShadow.renderedStamp = 0
}

/** A sun of the classic block, kept from frame to frame and written in place: its first map's id and the cascades its light names, read
 *  into its own record (`sunCascadesOf`). */
type ClassicSlot = {
  mapId: number
  cascades: SunCascadeSettings | undefined
  readonly own: Written<SunCascadeSettings>
}
/** The slots made so far, each kept once made: a frame of fewer suns leaves the rest for the next of more. */
const classicSlots: ClassicSlot[] = frameRecord([])
const classicSuns: ClassicSun[] = []
const classicScratch = {
  suns: classicSuns,
  nearCentimetres: 0,
  cascadeResolution: 0,
  settings: undefined as unknown as ClassicSettings,
}

/** @internal The classic shadows' words of the frame's view (`shadowVirtualEnable` off): its suns, with the cascades their lights name,
 *  and the settings. Its suns are slots kept from frame to frame, walked by index: a frame makes nothing. */
export function classicOf(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  plan: NonNullable<EnginePagedShadow['plan']>,
  shadows: ClassicSettings & CascadeAtlasSettings,
  maxTextureSide: number,
) {
  const lanes = plan.projected
  let n = 0
  for (let k = 0; k < lanes.length; k++) {
    const lane = lanes[k]!
    if (!lane.clipmap || lane.firstPerson) continue
    const light = rt.lights.store.light(lane.id)
    const slot = (classicSlots[n] ??= {
      mapId: 0,
      cascades: undefined,
      own: createSunCascades(),
    })
    slot.mapId = lane.firstId
    slot.cascades = light && sunCascadesOf(light, slot.own)
    classicSuns[n++] = slot
  }
  if (classicSuns.length !== n) classicSuns.length = n
  classicScratch.nearCentimetres = nearInCentimetres(cam.near)
  classicScratch.cascadeResolution = classicCascadeResolution(shadows, maxTextureSide)
  classicScratch.settings = shadows
  return classicScratch
}

/** Whether the frame averages its rays over time (`PagedShadowProjectionFrame.integrates`): the temporal antialiasing runs (`taaRuns`, the reader every pass uses) and the temporal sequences
 *  are not frozen (`noiseFrame` draws a frozen session at phase zero, every image the same jitter). Where it does not, a trace takes at least `PAGED_SHADOW_UNFILTERED_RAYS`. */
const pagedShadowFrameIntegrates = (rt: WebgpuPagesRuntime) =>
  taaRuns(rt) && rt.context.freezeTemporalSequences !== true

/** The frame's projection context (`PagedShadowProjectionFrame`), rebuilt in place in `scratch` from the
 * plan's lights a channel reads (`planPagedShadowFrame`), the camera, the phase and the depth
 * pyramid, and written once into the view uniform (`writePagedShadowProjectionFrame`): what the opaque
 * projection and the translucent layers' traces read, whether the projection runs or is held. None when the plan
 * holds no light — every lamp culled, its cache entries still counted —: every light then reads no
 * shadow (`planPagedShadowFrame` assigns −1), so no pixel reads a mask —, nor without the pyramid. */
function projectionContext(
  { rt, device, cam, projection, pagedShadow, plan }: PagedShadowFrame,
  scratch: PagedShadowFrameScratch,
) {
  const { lights, gpu } = rt
  const store = lights.store
  const context = scratch.context
  const projected = context.lights
  const records = scratch.lightRecords
  const reads = Math.min(plan.projected.length, PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS)
  projected.length = reads
  for (let k = 0; k < reads; k++) {
    const l = plan.projected[k]
    projected[k] = writeProjectionLight(
      store.light(l.id)!,
      l.firstId,
      plan.firstPersonOf.get(l.id),
      (records[k] ??= createProjectionLight()),
    )
  }
  // The depth the screen ray marches, its pyramid complete (`encodeDepthPyramid`).
  const hizDepth = rt.vis.gpuHiz?.depth()
  if (!projected.length || !hizDepth) return undefined
  context.device = device
  context.gate = rt.run.gate
  context.hizDepth = hizDepth
  context.width = gpu.targetSize[0]
  context.height = gpu.targetSize[1]
  context.camera.view = cam.view
  context.camera.projection = projection
  context.camera.perspective = cam.perspective === 1
  context.frameIndex = lightingPhase(rt)
  context.integrates = pagedShadowFrameIntegrates(rt)
  const { shadows } = pagedShadow.state.maps
  context.trace = shadows
  context.classic = shadows.shadowVirtualEnable
    ? undefined
    : classicOf(rt, cam, plan, shadows, device.limits.maxTextureDimension2D)
  context.visualize = pagedShadowVisualizeRequest(rt.run.diagnostic, shadows, plan.projected)
  writePagedShadowProjectionFrame(pagedShadow.res, context)
  scratch.projecting = true
  return context
}

/** The names of the context's lights, in its order (`hairSurfaceShadow`). */
const hairLightIds: string[] = []

/** The lights of the context as the translucent object shadows read them, refilled by each image that has any. */
const translucentLights: { light: ProjectedLight['light']; mapId: number }[] = frameRecord([])

/** The shadows laid into the masks beside the projection (`MaskContributor`), refilled by each image. */
const contributors: MaskContributor[] = []

/** The translucent objects' shadows of `lights`, read back into their masks; none unless an object casts one (a surface that asks
 *  its shadow, or the volumetric shadows' switch with the classic maps: `objectShadowsOn`). The subjects' translucent surfaces are
 *  drawn from their lights into the atlases the masks read back, and the frame's contributors refilled with their shadow. */
function translucentShadows(
  frame: PagedShadowFrame,
  steps: ComputeRun,
  lights: NonNullable<ReturnType<typeof projectionContext>>['lights'],
) {
  const { rt, device, cam } = frame
  const objectShadows = objectShadowsOn(rt)
  if (objectShadows) {
    translucentLights.length = lights.length
    for (let k = 0; k < lights.length; k++) {
      const projected = frame.plan.projected[k]
      const light = rt.lights.store.light(projected.id)!
      const held = translucentLights[k]
      if (held) {
        held.light = light
        held.mapId = projected.firstId
      } else translucentLights[k] = { light, mapId: projected.firstId }
    }
  }
  const depth = rt.vis.gpuHiz?.depth()
  const translucent = objectShadowFrameOf(rt, device, cam, translucentLights, depth, objectShadows)
  if (translucent) encodeObjectShadowDepths(rt, device, steps.apart(), translucent)
  // The caustics of the water are the first of these suns'.
  planWaterCaustics(rt, device, cam, frame.projection, lights)
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  if (translucent) contributors[0] = objectShadowContributor(translucent)
  if (contributors.length !== (translucent ? 1 : 0)) contributors.length = translucent ? 1 : 0
}

/** The ranks, in the light buffer, of the context's lights, indexed as they are (`takePerLightPath`). */
const perLightRanks: number[] = []

/** The per-light path of the frame (`shadowOnePassProjection` or `clusteredDeferredShading` false): the shadowed local lights of the
 *  context, past its suns, each to be lit alone by the lighting (`perLightPass.ts`). With a `mask` each is projected alone into
 *  a layer of it; without (`shadowOnePassProjection`), each reads its lane of the one-pass projection's packed mask. */
function takePerLightPath(
  frame: PagedShadowFrame,
  context: NonNullable<ReturnType<typeof projectionContext>>,
  source: PagedShadowProjectionSource,
  mask: PagedShadowPerLightMask | undefined,
  hairShadow: GPUTextureView | undefined,
  selfShadow: GPUTextureView[] | undefined,
  traced: RayTracedPlan | undefined,
  views: GPUTextureView[],
  denoise: MaskDenoise | undefined,
) {
  const { rt, device, pagedShadow, plan, cam } = frame
  perLightRanks.length = context.lights.length
  for (let k = sunCount(context.lights); k < context.lights.length; k++)
    perLightRanks[k] = rt.lights.store.slotOf(plan.projected[k].id)
  return beginPerLightFrame({
    device,
    res: pagedShadow.res,
    frame: context,
    source,
    mask,
    ranks: perLightRanks,
    // The classic projection clears each light's mask layer before it draws it.
    forceClear:
      pagedShadow.state.maps.shadows.shadowForcePerLightMaskClear ||
      !pagedShadow.state.maps.shadows.shadowVirtualEnable,
    landed: rt.run.gate,
    afterMask:
      mask &&
      afterMasksOf(
        frame,
        capsuleLightMask(rt, cam),
        selfShadow && perLightSelfShadow(frame, context.lights, selfShadow),
        traced?.locals ? perLightRayTraced(frame, context.lights, traced, views) : undefined,
      ),
    hairShadow,
    // The shadow mask denoise (`shadowDenoise`): the layer filtered once its light's shadow is complete; the contributors' shadows, which need
    // none, laid after it.
    afterLayer: perLightAfterLayer(device, pagedShadow, mask, denoise, contributors),
  })
}

/** The opaque projection's inputs: the image's depth, normals and flags, the surfaces' words and the lights the lighting walks, in the cells of its grid. */
function fillOpaqueSource(
  rt: WebgpuPagesRuntime,
  scratch: PagedShadowFrameScratch,
  views: GPUTextureView[],
) {
  const { lights, gpu } = rt
  const source = scratch.opaque
  source.depth = gpu.depthView!
  source.normalRough = views[NORMALS_VIEW]
  source.flags = views[FLAGS_VIEW]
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
  { rt, device, cam, plan }: PagedShadowFrame,
  context: NonNullable<ReturnType<typeof projectionContext>>,
  steps: ComputeRun,
  normals: GPUTextureView,
) {
  if (!context.classic) return undefined
  hairLightIds.length = context.lights.length
  for (let k = 0; k < context.lights.length; k++) hairLightIds[k] = plan.projected[k].id
  return hairSurfaceShadow(rt, device, steps, cam, hairLightIds, normals)
}

/** @internal The projection's target: the masks it writes, the light grid, and what the one pass `variant` binds — the strands' shadow where
 *  its `hair`, the capsules' layers where its `capsule`. */
export function fillTarget(
  frame: PagedShadowFrame,
  steps: ComputeRun,
  scratch: PagedShadowFrameScratch,
  image: ProjectionImage,
  variant: OnePassVariant,
  views: GPUTextureView[],
) {
  const { rt, cam } = frame
  const { context, mask, onePass, selfLocals, traced } = image
  const target = scratch.target
  target.suns = mask.sunsView
  target.locals = mask.localsView
  target.localFormat = mask.localFormat
  target.lightGrid = image.grid
  // The tiles' words, where the suns' disks are read over them once projected.
  target.sunTiles = image.penumbra
    ? sunTilesFor(frame.device, frame.pagedShadow, context.width, context.height)
    : undefined
  target.onePass = onePass
  // The strands' shadow where the variant binds it: a one pass turned to the plain variant while its own compiles draws none.
  target.hairShadow = variant.hair ? image.hairShadow : undefined
  // The local lights' capsule layers, where the one pass takes a shadow into them (`variant.capsule`: a capsule caster, the first-person
  // self shadow — `selfLocals`, the surfaces' views —, a light traced by rays, a translucent object's shadow): the variant the frame
  // was read able to bind (`projectsOnePass`). A layer nothing draws into this image stays clear, lit.
  const layers =
    onePass && mask.locals && variant.capsule
      ? capsuleLocalLayers(rt, cam, steps.apart(), context.lights, image.suns, true)
      : undefined
  target.capsule = layers?.array
  if (layers && selfLocals)
    encodeOnePassLocalSelfShadow(frame, steps.apart(), context.lights, layers.each, selfLocals)
  if (layers && traced?.locals)
    encodeOnePassLocalRayTraced(frame, steps.apart(), traced, context.lights, layers.each, views)
  if (layers)
    for (const c of contributors)
      c.onePassLayer?.(frame, steps.apart(), context.lights, layers.each)
  return target
}

/** The inputs the projection hold compares to the last projection's (`pagedShadowProjectionHold.ts`). */
function writeProjectionHold(
  { rt, cam, projection, pagedShadow }: PagedShadowFrame,
  context: NonNullable<ReturnType<typeof projectionContext>>,
  source: PagedShadowProjectionSource,
  onePass: boolean,
  maxLights: number,
  gridWords: number,
) {
  const { lights, gpu } = rt
  const { shadows } = pagedShadow.state.maps
  const hold = pagedShadow.projectionHold.inputs
  hold.view = cam.view
  hold.projection = projection
  hold.revisions = rt.run.gate.revisions
  hold.lightsEpoch = lights.store.epoch
  hold.shadowEpoch = shadowEpoch(lights)
  hold.phase = context.frameIndex
  hold.trace = pagedShadowTraceKey(context.trace!, context.integrates)
  hold.size = gpu.allocatedSize
  // Zero: the one-pass projection is off, no pixel keeps a light in its mask.
  hold.maxLights = onePass ? maxLights : 0
  hold.lights = context.lights
  hold.gridCells = source.gridCells ?? 0
  hold.gridWords = gridWords
  hold.gridCulled = lightGridCulled()
  hold.cullBackfacing = shadows.shadowCullBackfacingPixels
  hold.contributors = contributorsHoldKey(contributors)
  hold.arriving = rt.services.clustersArriving?.() === true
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
  field.shadowing = shadows.fieldShadowing
  field.quality = shadows.fieldShadowQuality
  field.fullResolution = shadows.fieldShadowFullResolution
  field.distanceScale = shadows.distanceFieldDistanceScale
  field.farTransitionScale = shadows.distanceFieldFarTransitionScale
}

/** Whether a contributor lays its shadow into a local light's capsule layer in the one pass. */
const laysOnePass = (c: MaskContributor) => !!c.onePassLayer

/** Whether something lays a local light's shadow into the capsules' layers this image: a capsule caster, the first-person local
 *  self shadow, a light traced by rays, a translucent object's shadow. */
const laysCapsules = (image: ProjectionImage) =>
  image.capsuleDirect ||
  !!image.selfLocals ||
  !!image.traced?.locals ||
  contributors.some(laysOnePass)

/** The shadows laid beside the maps' this image, in the order they are made: the strands' of the classic shadows' lights (encoded
 *  now), the first-person pixels' self shadow, the translucent objects' (their depths drawn now), the lights that cast by rays, and
 *  whether an object casts a direct body shadow. */
function readLaidShadows(
  frame: PagedShadowFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  views: GPUTextureView[],
) {
  const { rt, pagedShadow } = frame
  const { context } = image
  image.suns = sunCount(context.lights)
  image.maxLights = pagedShadow.state.maps.shadows.shadowOnePassProjectionMaxLightsPerPixel
  image.hairShadow = classicHairShadow(frame, context, steps, views[NORMALS_VIEW])
  // The lights that give the first-person pixels a self shadow: their masks are projected again, not held.
  image.selfShadow = selfShadowLights(rt, pagedShadow.state.maps.shadows, context.lights)
  image.selfLocals = image.selfShadow.locals ? views : undefined
  translucentShadows(frame, steps, context.lights)
  // The lights that cast their shadow by rays: their masks are traced again each image, not held.
  image.traced = rayTracedPlan(frame, pagedShadow.state.maps.shadows, context.lights)
  image.capsuleDirect = capsuleCastsDirect(rt)
}

/** The one pass `variant` the image would bind — over the capsules' layers where something lays a local light's shadow there (a
 *  capsule caster, the first-person local self shadow, a light traced by rays, a translucent object's shadow), with the strands'
 *  shadow where it has one — and whether it projects in one pass: on the setting, or forced while its lights cannot be drawn from
 *  masks of their own and a one pass can (`projectsOnePass`, which turns `variant` to the plain one while its own compiles). */
function chooseProjectionPass(
  frame: PagedShadowFrame,
  variant: OnePassVariant,
  image: ProjectionImage,
) {
  const { rt, device, pagedShadow } = frame
  const { context, suns } = image
  variant.format = onePassMaskFormat(image.maxLights)
  variant.capsule = context.lights.length > suns && laysCapsules(image)
  variant.hair = !!image.hairShadow
  variant.suns = suns > 0
  image.onePass = projectsOnePass(rt, device, pagedShadow.res.layout, variant)
  // Forced on the per-light path: its lights are lit by the batched loop from the packed lanes, no record of a light drawn alone made.
  image.forced = image.onePass && !shadowsOnePass(rt)
}

/** @internal The image's denoise passes, the suns' and the local lights' (`shadowDenoise`), written in place into its record of them
 *  (`writeDenoiseIterations`) — where each image made it —, its frame begun, its images let go where neither kind has passes, its
 *  tile lists too unless the suns' disks are read over them (`image.penumbra`, `sunPenumbraOf`). */
export function denoiseIterationsOf(
  { device, pagedShadow }: Pick<PagedShadowFrame, 'device' | 'pagedShadow'>,
  image: Pick<ProjectionImage, 'iterations' | 'penumbra'>,
) {
  const { iterations } = image
  writeDenoiseIterations(pagedShadow.state.maps.shadows, iterations)
  beginDenoiseFrame(pagedShadow)
  if (!iterations.suns && !iterations.locals) releaseDenoise(device, pagedShadow, image.penumbra)
}

/** The image's masks, its opaque source, the shadowed lights' grid and the denoise over them. */
function fillProjectionInputs(
  frame: PagedShadowFrame,
  scratch: PagedShadowFrameScratch,
  image: ProjectionImage,
  views: GPUTextureView[],
) {
  const { rt, device, pagedShadow } = frame
  const { context, suns } = image
  // At the targets' size, as the scene textures are at theirs: the view rect is its
  // top-left, and a dynamic-resolution step does not remake it.
  const [width, height] = rt.gpu.allocatedSize
  image.mask = ensureMask(device, pagedShadow, width, height, {
    suns,
    onePass: image.onePass,
    localLights: image.maxLights,
    perLightLayers: Math.min(context.lights.length - suns, PER_LIGHT_MASK_LAYERS),
    keepsPerLight: image.forced,
  })
  image.source = fillOpaqueSource(rt, scratch, views)
  // The shadowed lights' grid the marking pruned, over the light grid's view part, read before the hold
  // is asked: a grid made again runs the pass.
  image.gridWords = rt.lights.tiles?.worldStart ?? 0
  image.grid = image.gridWords
    ? pagedShadowProjectionReserve(device, pagedShadow.res).lightGrid
    : undefined
  image.denoise = projectionDenoise(image)
}

/** Each shadowed local light lit alone (`takePerLightPath`): from a layer of its own mask, or, with the one-pass projection and the
 *  grid's pass left out of the lighting, from its lane of the packed mask; none on a forced one pass. */
function perLightPathOf(frame: PagedShadowFrame, image: ProjectionImage, views: GPUTextureView[]) {
  const { onePass, mask } = image
  const perLightMask = onePass ? undefined : mask.perLight
  const taken = image.forced ? false : onePass ? !shadowsBatched(frame.rt) : perLightMask
  if (!taken) return undefined
  const { context, source, hairShadow, selfLocals, traced, denoise } = image
  return takePerLightPath(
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
}

/** Whether the image's projection stands as the last one drew it, its hold's inputs written: the same inputs and masks, the shadow
 *  pages settled, and nothing that moves at every image laid into its masks — a body shadow with its object, the strands' with
 *  them, the first-person pixels' own shadow, a light traced by rays, the diagnostic view. */
function projectionStanding(frame: PagedShadowFrame, image: ProjectionImage) {
  const { rt, pagedShadow } = frame
  const { context, source, mask, iterations, selfShadow } = image
  writeProjectionHold(frame, context, source, image.onePass, image.maxLights, image.gridWords)
  pagedShadow.projectionHold.inputs.denoise = iterations.locals
  pagedShadow.projectionHold.inputs.denoiseDirectional = iterations.suns
  pagedShadow.projectionHold.inputs.penumbra = image.penumbra ? 1 : 0
  // What the pass writes and the light grid of a new buffer run it again.
  const masks = mask.locals ?? mask.perLight?.texture
  const held = pagedShadow.projectionHold.held(mask.suns, masks, source.tileLights, image.grid)
  return (
    held &&
    !shadowsUnsettled(rt.lights) &&
    !image.capsuleDirect &&
    !image.hairShadow &&
    !selfShadow.suns &&
    !selfShadow.locals &&
    !image.traced &&
    !context.visualize
  )
}

/** A standing projection's image: the classic suns' cascade traced again into its held mask for the water's kernels, the strands'
 *  projection let go where no strand casts. Whether nothing more is drawn: no strand casts, or its masks are held too. */
function heldWhole(
  frame: PagedShadowFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  hair: unknown,
) {
  const { pagedShadow } = frame
  const { suns, context, mask } = image
  // The mask the cascade was laid into is held, but the water's kernels trace its lists again for this image.
  if (suns && context.classic)
    encodeFieldShadowSuns(
      frame,
      steps.apart(),
      pagedShadow.state.maps.shadows,
      suns,
      mask.sunsView,
      true,
    )
  if (!hair) releasePagedShadowHairProjection(pagedShadow.res)
  return !hair || pagedShadowHairMasks(pagedShadow.res)
}

/** What is laid into the masks once the projection wrote them, in its order: the diagnostic view, the capsules' and the first-person
 *  pixels' and the rays' shadows of the suns, the classic suns' distance-field cascade, the denoise, then the contributors' suns. */
function encodeLaidShadows(
  frame: PagedShadowFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  target: PagedShadowProjectionTarget,
  views: GPUTextureView[],
) {
  const { rt, cam, pagedShadow } = frame
  const { context, source, suns, mask, selfShadow, traced } = image
  const { shadows } = pagedShadow.state.maps
  // The paged shadow map view the diagnostic mode asks for, drawn from the lights just projected.
  if (context.visualize)
    encodePagedShadowVisualize(
      steps,
      pagedShadow.res,
      context,
      source,
      target,
      context.visualize,
      rt.run.gate,
    )
  if (suns) encodeCapsuleSunMasks(rt, cam, steps.apart(), context.lights, suns, mask.sunsView)
  if (selfShadow.suns)
    encodeFirstPersonSelfShadow(
      rt,
      steps.apart(),
      shadows,
      context.lights,
      suns,
      mask.sunsView,
      views,
    )
  if (traced?.suns)
    encodeRayTracedSuns(frame, steps.apart(), shadows, traced, suns, mask.sunsView, views)
  // The classic suns' distance-field cascade, past the last shadow-mapped one, laid into the same layers by the minimum.
  if (suns && context.classic)
    encodeFieldShadowSuns(frame, steps.apart(), shadows, suns, mask.sunsView)
  else releaseFieldShadow(rt.gpu)
  denoiseMasks(frame, steps, image, target)
  // The contributors' shadows are smooth and the same at every image: laid after the denoise, which would spend itself on them.
  if (suns)
    for (const c of contributors) c.sun?.(steps.apart(), context.lights, suns, mask.sunsView)
}

/** Every shadow in the masks, they are denoised once, before the lighting reads them (a held projection keeps the result). */
function denoiseMasks(
  { device, pagedShadow }: PagedShadowFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  target: PagedShadowProjectionTarget,
) {
  const { denoise, mask, context, source } = image
  if (!denoise) return
  denoiseProjected(device, pagedShadow, steps, denoise.view, denoise.iterations, {
    suns: mask.suns,
    sunsView: mask.sunsView,
    sunCount: image.suns,
    // The locals' mask only where the projection wrote it (`projectsLocals`): a frame of suns
    // alone writes none, and its tiles, marks and filters would read 19 MB for nothing.
    locals: projectsLocals(context.lights, source, target) ? mask.locals : undefined,
    localsView: mask.localsView,
    localFormat: mask.localFormat,
  })
}

/** The suns' disks over the tiles their penumbra reaches, before any other shadow is laid over their shares; nothing where the
 *  image reads none (`image.penumbra`). */
function encodeOpaqueSunDisks(
  { pagedShadow }: PagedShadowFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  target: ReturnType<typeof fillTarget>,
) {
  if (!image.penumbra || !image.denoise) return
  encodeSunDisks(
    steps,
    pagedShadow.res,
    pagedShadow,
    image.context,
    image.denoise.view,
    image.source,
    target.suns,
    false,
  )
}

/** Projection of the opaque surfaces: one pass, every light of the frame's context, four a layer
 *  of the engine's mask. A frame whose inputs are the last projection's, the shadow pages
 *  settled, runs none: its mask is that projection's (`pagedShadowProjectionHold.ts`). The passes it ran:
 *  0 or 1. */
function encodePagedShadowProjection(
  frame: PagedShadowFrame,
  steps: ComputeRun,
  scratch: PagedShadowFrameScratch,
  views: GPUTextureView[],
) {
  const { rt, pagedShadow } = frame
  const context = projectionContext(frame, scratch)
  if (!context) {
    // The shadows stopped: the translucent object shadows' atlases, buffers and depth pass go with them (the table of the light profiles the blends read stays).
    releaseObjectShadows(rt.gpu)
    releaseObjectShadowDraw(rt, true)
    return 0
  }
  const image = projectionImage
  image.context = context
  readLaidShadows(frame, steps, image, views)
  chooseProjectionPass(frame, scratch.variant, image)
  // Whether the suns' disks are read, where they trace no ray (`sunPenumbraOf`), before the denoise's resources are judged.
  image.penumbra = sunPenumbraOf(
    context.lights,
    image.suns,
    pagedShadowSunsRayless(pagedShadow.state.maps.shadows),
    !!context.classic,
  )
  denoiseIterationsOf(frame, image)
  fillProjectionInputs(frame, scratch, image, views)
  const perLight = perLightPathOf(frame, image, views)
  const standing = (image.standing = projectionStanding(frame, image))
  // The per-light path is held with the projection: its lights are traced again where it is not.
  if (!standing) perLight?.markStale()
  const hair = rt.gpu.hair?.visible?.shadow
  if (standing && heldWhole(frame, steps, image, hair)) return 0
  const target = fillTarget(frame, steps, scratch, image, scratch.variant, views)
  const hairMasks = encodePagedShadowHairProjection(
    steps,
    pagedShadow.res,
    context,
    image.source,
    target,
    hair,
  )
  if (standing) return hairMasks ? 1 : 0
  if (!encodeOpaqueShadowProjection(steps, pagedShadow.res, context, image.source, target)) return 0
  encodeOpaqueSunDisks(frame, steps, image, target)
  encodeLaidShadows(frame, steps, image, target, views)
  pagedShadow.projectionHold.keep()
  return 1
}

/** The projection `encodePagedShadowFrame` held, encoded now that the depth pyramid holds this image's depth and
 *  its transparents' front (`encodeDepthPyramid`), which its screen rays march; none where none was held. */
export function encodeHeldPagedShadowProjection(rt: WebgpuPagesRuntime, steps: ComputeRun) {
  holdPagedShadowProjection(rt, steps)
  // A view that stopped running the classic suns' distance-field cascade (the projection ended early, or has no classic suns) lets its lists go.
  idleFieldShadow(rt.gpu, rt.run.frame)
  // Every image of the view, whether or not a light casts by rays (the projection may not run at all): what the ray traced shadow keeps idle is let go.
  idleRayTraced(rt)
  keepFirstPersonSelfShadow(rt.gpu, rt.run.frame)
}

/** The projection held for the image, encoded (`encodeHeldPagedShadowProjection`). */
function holdPagedShadowProjection(rt: WebgpuPagesRuntime, steps: ComputeRun) {
  const pagedShadow = rt.lights.pagedShadow,
    scratch = pagedShadow?.frameScratch,
    held = scratch?.held
  if (!pagedShadow || !scratch) return
  scratch.projecting = false
  // The per-light lights are those of the frame that takes the path (`takePerLightPath`).
  if (pagedShadow.res.projection?.perLight) pagedShadow.res.projection.perLight.frame = undefined
  if (!held) return
  scratch.held = undefined
  pagedShadow.stats.projectionPasses = encodePagedShadowProjection(
    held.frame,
    steps,
    scratch,
    held.views,
  )
  // The nearest translucent layer's sun shadow, each image the context was made for: held where the opaque projection is held and
  // the layer's targets are the ones it last packed from (`frontShadowStands`), projected again otherwise.
  if (scratch.projecting) encodeFrontSunShadow(held.frame, steps, projectionImage)
}
