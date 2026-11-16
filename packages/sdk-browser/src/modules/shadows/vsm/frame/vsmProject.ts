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
import { encodeVsmHairProjection, vsmHairMasks } from '../projection/hairProjectionPass.ts'
import { releaseVsmHairProjection } from '../../../../lighting/shadows/vsm/setHeld.ts'
import {
  PER_LIGHT_MASK_LAYERS,
  onePassMaskFormat,
} from '../../../../lighting/shadows/vsm/projection/maskFormat.ts'
import { beginDenoiseFrame, denoiseProjected } from '../denoise/denoisePass.ts'
import { releaseDenoise } from '../../../../lighting/shadows/vsm/denoise/denoiseHeld.ts'
import { encodeVsmVisualize, vsmVisualizeRequest } from '../projection/visualizePass.ts'
import {
  encodeFirstPersonSelfShadow,
  keepFirstPersonSelfShadow,
} from '../../firstPerson/selfShadow.ts'
import {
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
import {
  sunCount,
  VSM_PROJECTION_MAX_PASS_LIGHTS,
} from '../../../../lighting/shadows/vsm/projection/projectionView.ts'
import {
  capsuleCastsDirect,
  capsuleLightMask,
  capsuleLocalLayers,
  encodeCapsuleSunMasks,
} from '../../capsuleShadows/host.ts'
import { releaseObjectShadowDraw } from '../../../../blend/objectShadow/objectShadowDraw.ts'
import { encodeObjectShadowDepths } from '../../perObject/objectShadowDepths.ts'
import {
  objectShadowFrameOf,
  releaseObjectShadows,
  type ProjectedLight,
} from '../../perObject/objectShadowFrame.ts'
import { objectShadowsOn } from '../../perObject/objectShadowFeed.ts'
import { objectShadowContributor } from './vsmObjectShadow.ts'
import {
  contributorsHoldKey,
  perLightAfterLayer,
  type MaskContributor,
  type MaskDenoise,
} from './maskContributors.ts'
import { hairSurfaceShadow } from '../../../hair/engine.ts'
import { beginPerLightFrame, type PerLightInputs } from '../projection/perLightPass.ts'
import {
  followVsmDescentPeak,
  noteVsmRequestSet,
} from '../../../../lighting/shadows/vsm/traversal/requests.ts'
import {
  shadowPageComputeGroup,
  shadowPageComputeLayout,
  shadowPageGroup,
} from '../../../../lighting/shadows/casters/pageGroup.ts'
import { lightingPhase } from '../../../../lighting/surfaceCache/lighting/phase.ts'
import { taaRuns } from '../../../../frame/backend/state/renderScale.ts'
import { shadowEpoch } from '../../../../frame/backend/state/shadowEpoch.ts'
import { shadowsUnsettled } from '../../../../frame/backend/state/lights.ts'
import { lightGridCulled } from '../../../../lighting/tiles/cullView.ts'
import { ensureMask, type VsmPerLightMask } from '../../../../lighting/shadows/vsm/frame/vsmMask.ts'
import { vsmSunOccluders } from '../../../../lighting/shadows/vsm/frame/vsmLightMaps.ts'
import { sunPenumbraOf } from './sunPenumbra.ts'
import { vsmProjectionReserve } from '../projection/projectionStore.ts'
import { shadowsBatched, shadowsOnePass } from '../../../../lighting/shadows/vsm/frame/vsmGates.ts'
import { projectsOnePass, type OnePassVariant } from './vsmAskProjection.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { LIGHT_SETTINGS } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import type { VsmBoundLight } from '../../../../lighting/shadows/vsm/mapViews.ts'
import type { EngineVsm } from './engineVsm.ts'
import type { VsmProjectionSource, VsmProjectionTarget } from '../projection/projectionPass.ts'
import type { VsmFrameScratch } from './vsmEncode.ts'
import type { VsmThrottleState } from '../throttle.ts'
import { createProjectionLight, writeProjectionLight } from './vsmPlan.ts'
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
import type {
  SunCascadeSettings,
  Written,
} from '../../../../lighting/shadows/classic/cascadeSplits.ts'
import { encodeFieldShadowSuns } from '../../classic/fieldShadow/fieldShadow.ts'
import { idleFieldShadow, releaseFieldShadow } from '../../classic/fieldShadow/fieldShadowKit.ts'
import { vsmRasterHeld, vsmRasterScene } from './vsmRasterScene.ts'
import { vsmTraceKey } from './vsmProjectionHold.ts'
import { encodeVsmRender } from '../render/renderPass.ts'
import {
  vsmSortedExtraRecords,
  vsmViewsLaid,
} from '../../../../lighting/shadows/vsm/bytes/renderBytes.ts'
import { outOfMemoryContext } from '../../../../session/memory/outOfMemory.ts'
import { vsmShadowTessellation } from '../../../displacement/shadows/engine.ts'
import {
  bindCasterInputs,
  casterDecode,
  ensureCasterFeed,
} from '../../../../lighting/shadows/casters/casterFeed.ts'
import { cutListCaps, limitedCaps } from '../../../../geometry/dag/lists/cutListCaps.ts'
import { storageBufferCap } from '../../../../session/memory/pools.ts'
import {
  VSM_RENDER_RECORD_BYTES,
  vsmRecordCapacity,
} from '../../../../lighting/shadows/vsm/constants.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { projectionDenoise, projectionImage, type ProjectionImage } from './projectionImage.ts'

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
  /** The classic shadow maps' atlas of the frame (`shadowVirtualEnable` off), set once the plan placed the tiles, its buffer once the
   *  dense marking wrote it. */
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
 *  multiplier of the planned settings `shadows` (`vsmRecordCapacity`), within one binding of
 *  records, the sorted list's extra records for `maps` maps (`vsmSortedExtraRecords`) among them. */
const recordLimit = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  shadows: ShadowValues,
  maps: number,
) =>
  clamp(
    Math.floor(storageBufferCap(device.limits) / VSM_RENDER_RECORD_BYTES) -
      vsmSortedExtraRecords(maps, vsmViewsLaid(device)),
    1,
    vsmRecordCapacity(
      limitedCaps(cutListCaps(rt.context), device.limits).visible,
      shadows.shadowRasterIndirectionMultiplier,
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
    vsm.renderedStamp = plan.frameStamp
    return undefined
  }
  // The clusters that may cast, within the cut's cap of candidate clusters.
  const room = Math.min(candidates, cutListCaps(rt.context).candidates)
  const feed = ensureCasterFeed(rt, device, room)
  const pageGroup = shadowPageGroup(rt, device)
  // The decode of the casters compiling, or a table missing: the pages wait, none is kept as cached.
  if (!pageGroup || !casterDecode(device).ready || !bindCasterInputs(rt, feed)) return undefined
  vsm.renderedStamp = plan.frameStamp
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

/** The shadow raster of the first `count` lights of `lights`, the plan's but the fully cached ones: every resident
 *  cluster that may cast, listed and decoded as the casters of this frame, each map view selecting its own level of
 *  detail of them. Its casters, scene and frame are the ones the set holds, written again
 *  (`vsmRasterHeld`). */
export function encodeVsmRaster(f: VsmFrame, lights: readonly VsmBoundLight[], count: number) {
  const { rt, device, encoder, cam, vsm, plan, atlas } = f
  const casters = heldCasters(f)
  if (!casters) return
  const held = vsmRasterHeld(vsm, rt)
  const tessellation = vsmShadowTessellation(rt, device, vsm, casters.pageLayout)
  casters.records = recordLimit(rt, device, vsm.state.maps.shadows, vsm.res.layout.mapSlots)
  // The software half's page rows: the same entries, seen by the compute stage.
  const computeGroup = shadowPageComputeGroup(rt, device)
  if (computeGroup) {
    held.compute.layout = shadowPageComputeLayout(device)
    held.compute.group = computeGroup
  }
  casters.pageCompute = computeGroup ? held.compute : undefined
  const scene = vsmRasterScene(rt, held, cam, plan, tessellation, vsm.state.maps.shadows)
  if (atlas?.plan.leftCount) sayAtlasTooSmall(rt, vsm, atlas.plan.leftCount)
  const { frame } = held
  frame.device = device
  frame.lights = lights
  frame.lightCount = count
  frame.throttle = f.throttle
  frame.atlas = atlas
  // The streaming reads the shadow views' requests of this set (`vsmShadowRequestCuts`).
  noteVsmRequestSet(rt, vsm.res)
  const stats = encodeVsmRender(encoder, vsm.res, frame, scene)
  vsm.stats.render = stats
  if (stats?.roomLimited) sayRoomLimited(rt, vsm, stats.passes === 0 && !stats.empty)
  // The descent asked past its budget: its pages drawn again, a mark past the caps said.
  const { peak } = held
  followVsmDescentPeak(vsm.res, casters.tables.descent.caps, peak.redraw, peak.say)
  // No list within the budget's room: no page drawn, none kept as cached.
  if (stats?.passes === 0 && !stats.empty) vsm.renderedStamp = 0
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
  plan: NonNullable<EngineVsm['plan']>,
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
  const records = scratch.lightRecords
  const reads = Math.min(plan.projected.length, VSM_PROJECTION_MAX_PASS_LIGHTS)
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
  context.hizDepth = hizDepth
  context.width = gpu.targetSize[0]
  context.height = gpu.targetSize[1]
  context.camera.view = cam.view
  context.camera.projection = projection
  context.camera.perspective = cam.perspective === 1
  context.frameIndex = lightingPhase(rt)
  context.integrates = vsmFrameIntegrates(rt)
  const { shadows } = vsm.state.maps
  context.trace = shadows
  context.classic = shadows.shadowVirtualEnable
    ? undefined
    : classicOf(rt, cam, plan, shadows, device.limits.maxTextureDimension2D)
  context.visualize = vsmVisualizeRequest(rt.run.diagnostic, shadows, plan.projected)
  writeVsmProjectionFrame(vsm.res, context)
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
  frame: VsmFrame,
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
  contributors.length = 0
  if (translucent) contributors.push(objectShadowContributor(translucent))
}

/** A callback a light's layer of the mask takes once projected (`PerLightInputs.afterMask`). */
type AfterMask = PerLightInputs['afterMask']

/** The shadows other casters add to a light's layer, this frame's: the capsules', the first-person
 *  self shadow's and the rays', any absent, run in that order by one callback made with the record. */
interface AfterMasks {
  capsule: AfterMask
  self: AfterMask
  rays: AfterMask
  readonly run: NonNullable<AfterMask>
}

/** Each frame's record of what is added to the layers (`afterMasksOf`), made once a view's frame. */
const afterMasks = new WeakMap<VsmFrame, AfterMasks>()

/** @internal The record of `frame`'s added shadows, written over at each frame: their callback the
 *  one made with it, none where none adds — where each frame chained them in closures of its own. */
export function afterMasksOf(frame: VsmFrame, capsule: AfterMask, self: AfterMask, rays: AfterMask) {
  let held = afterMasks.get(frame)
  if (!held) {
    const made: AfterMasks = {
      capsule: undefined,
      self: undefined,
      rays: undefined,
      run: (encoder, light, layer, rect) => {
        made.capsule?.(encoder, light, layer, rect)
        made.self?.(encoder, light, layer, rect)
        made.rays?.(encoder, light, layer, rect)
      },
    }
    afterMasks.set(frame, (held = made))
  }
  held.capsule = capsule
  held.self = self
  held.rays = rays
  return capsule || self || rays ? held.run : undefined
}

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
  denoise: MaskDenoise | undefined,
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
      vsm.state.maps.shadows.shadowForcePerLightMaskClear ||
      !vsm.state.maps.shadows.shadowVirtualEnable,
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
    afterLayer: perLightAfterLayer(device, mask, denoise, contributors),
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
  return hairSurfaceShadow(rt, device, steps, cam, hairLightIds, normals)
}

/** The projection's target: the masks it writes, the light grid, and what the one pass `variant` binds — the strands' shadow where
 *  its `hair`, the capsules' layers where its `capsule`. */
function fillTarget(
  frame: VsmFrame,
  steps: ComputeRun,
  scratch: VsmFrameScratch,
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
  const { shadows } = vsm.state.maps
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
  hold.cullBackfacing = shadows.shadowCullBackfacingPixels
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
  field.shadowing = shadows.distanceFieldShadowing
  field.quality = shadows.distanceFieldShadowQuality
  field.fullResolution = shadows.distanceFieldShadowFullResolution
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
 *  whether an object casts a direct capsule shadow. */
function readLaidShadows(
  frame: VsmFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  views: GPUTextureView[],
) {
  const { rt, vsm } = frame
  const { context } = image
  image.suns = sunCount(context.lights)
  image.maxLights = vsm.state.maps.shadows.shadowOnePassProjectionMaxLightsPerPixel
  image.hairShadow = classicHairShadow(frame, context, steps, views[1])
  // The lights that give the first-person pixels a self shadow: their masks are projected again, not held.
  image.selfShadow = selfShadowLights(rt, vsm.state.maps.shadows, context.lights)
  image.selfLocals = image.selfShadow.locals ? views : undefined
  translucentShadows(frame, steps, context.lights)
  // The lights that cast their shadow by rays: their masks are traced again each image, not held.
  image.traced = rayTracedPlan(frame, vsm.state.maps.shadows, context.lights)
  image.capsuleDirect = capsuleCastsDirect(rt)
}

/** The one pass `variant` the image would bind — over the capsules' layers where something lays a local light's shadow there (a
 *  capsule caster, the first-person local self shadow, a light traced by rays, a translucent object's shadow), with the strands'
 *  shadow where it has one — and whether it projects in one pass: on the setting, or forced while its lights cannot be drawn from
 *  masks of their own and a one pass can (`projectsOnePass`, which turns `variant` to the plain one while its own compiles). */
function chooseProjectionPass(frame: VsmFrame, variant: OnePassVariant, image: ProjectionImage) {
  const { rt, device, vsm } = frame
  const { context, suns } = image
  variant.format = onePassMaskFormat(image.maxLights)
  variant.capsule = context.lights.length > suns && laysCapsules(image)
  variant.hair = !!image.hairShadow
  variant.suns = suns > 0
  image.onePass = projectsOnePass(rt, device, vsm.res.layout, variant)
  // Forced on the per-light path: its lights are lit by the batched loop from the packed lanes, no record of a light drawn alone made.
  image.forced = image.onePass && !shadowsOnePass(rt)
}

/** The filter passes of the shadow mask denoise (`shadowDenoise`) for a kind of light whose rays are counted by `rays`, `iterations`'
 *  count; none for off, nor for a kind that takes no ray: its filtered read holds no grain to remove. */
const denoisePasses = (
  shadows: ShadowValues,
  on: boolean,
  rays: 'shadowRayCountDirectional' | 'shadowRayCountLocal',
  iterations: 'shadowDenoiseIterationsDirectional' | 'shadowDenoiseIterations',
) => (on && shadows[rays] ? shadows[iterations] : 0)

/** @internal The image's denoise passes, the suns' and the local lights' (`shadowDenoise`, a deliberate addition beyond the
 *  reference), written in place into its record of them — where each image made it —, its frame begun, its resources let go where
 *  neither kind has passes and the suns' disk spreads no penumbra (`image.penumbra`, `sunPenumbraOf`). */
export function denoiseIterationsOf(
  { device, vsm }: { device: GPUDevice; vsm: { state: { maps: { shadows: ShadowValues } } } },
  image: Pick<ProjectionImage, 'iterations' | 'penumbra'>,
) {
  const { shadows } = vsm.state.maps
  const on = shadows.shadowDenoise
  const { iterations } = image
  iterations.suns = denoisePasses(
    shadows,
    on,
    'shadowRayCountDirectional',
    'shadowDenoiseIterationsDirectional',
  )
  iterations.locals = denoisePasses(shadows, on, 'shadowRayCountLocal', 'shadowDenoiseIterations')
  beginDenoiseFrame(device)
  if (!iterations.suns && !iterations.locals && !image.penumbra) releaseDenoise(device)
}

/** The image's masks, its opaque source, the shadowed lights' grid and the denoise over them. */
function fillProjectionInputs(
  frame: VsmFrame,
  scratch: VsmFrameScratch,
  image: ProjectionImage,
  views: GPUTextureView[],
) {
  const { rt, device, vsm } = frame
  const { context, suns } = image
  // At the targets' size, as the scene textures are at theirs: the view rect is its
  // top-left, and a dynamic-resolution step does not remake it.
  const [width, height] = rt.gpu.allocatedSize
  image.mask = ensureMask(device, vsm, width, height, {
    suns,
    occluders: vsmSunOccluders(vsm.state.maps.shadows),
    onePass: image.onePass,
    localLights: image.maxLights,
    perLightLayers: Math.min(context.lights.length - suns, PER_LIGHT_MASK_LAYERS),
    keepsPerLight: image.forced,
  })
  image.source = fillOpaqueSource(rt, scratch, views)
  // The shadowed lights' grid the marking pruned, over the light grid's view part, read before the hold
  // is asked: a grid made again runs the pass.
  image.gridWords = rt.lights.tiles?.worldStart ?? 0
  image.grid = image.gridWords ? vsmProjectionReserve(device, vsm.res).lightGrid : undefined
  image.denoise = projectionDenoise(image)
}

/** Each shadowed local light lit alone (`takePerLightPath`): from a layer of its own mask, or, with the one-pass projection and the
 *  grid's pass left out of the lighting, from its lane of the packed mask; none on a forced one pass. */
function perLightPathOf(frame: VsmFrame, image: ProjectionImage, views: GPUTextureView[]) {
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
 *  pages settled, and nothing that moves at every image laid into its masks — a capsule shadow with its object, the strands' with
 *  them, the first-person pixels' own shadow, a light traced by rays, the diagnostic view. */
function projectionStanding(frame: VsmFrame, image: ProjectionImage) {
  const { rt, vsm } = frame
  const { context, source, mask, iterations, selfShadow } = image
  writeProjectionHold(frame, context, source, image.onePass, image.maxLights, image.gridWords)
  vsm.projectionHold.inputs.denoise = iterations.locals
  vsm.projectionHold.inputs.denoiseDirectional = iterations.suns
  vsm.projectionHold.inputs.penumbra = image.penumbra ? 1 : 0
  // What the pass writes and the light grid of a new buffer run it again.
  const masks = mask.locals ?? mask.perLight?.texture
  const held = vsm.projectionHold.held(mask.suns, masks, source.tileLights, image.grid)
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
function heldWhole(frame: VsmFrame, steps: ComputeRun, image: ProjectionImage, hair: unknown) {
  const { vsm } = frame
  const { suns, context, mask } = image
  // The mask the cascade was laid into is held, but the water's kernels trace its lists again for this image.
  if (suns && context.classic)
    encodeFieldShadowSuns(frame, steps.apart(), vsm.state.maps.shadows, suns, mask.sunsView, true)
  if (!hair) releaseVsmHairProjection(vsm.res)
  return !hair || vsmHairMasks(vsm.res)
}

/** What is laid into the masks once the projection wrote them, in its order: the diagnostic view, the capsules' and the first-person
 *  pixels' and the rays' shadows of the suns, the classic suns' distance-field cascade, the denoise, then the contributors' suns. */
function encodeLaidShadows(
  frame: VsmFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  target: VsmProjectionTarget,
  views: GPUTextureView[],
) {
  const { rt, cam, vsm } = frame
  const { context, source, suns, mask, selfShadow, traced } = image
  const { shadows } = vsm.state.maps
  // The virtual shadow map view the diagnostic mode asks for, drawn from the lights just projected.
  if (context.visualize)
    encodeVsmVisualize(steps, vsm.res, context, source, target, context.visualize)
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
  { device }: VsmFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  target: VsmProjectionTarget,
) {
  const { denoise, mask, context, source } = image
  if (!denoise) return
  denoiseProjected(
    device,
    steps,
    denoise.view,
    denoise.iterations,
    {
      suns: mask.suns,
      sunsView: mask.sunsView,
      sunCount: image.suns,
      // The locals' mask only where the projection wrote it (`projectsLocals`): a frame of suns
      // alone writes none, and its tiles, marks and filters would read 19 MB for nothing.
      locals: projectsLocals(context.lights, source, target) ? mask.locals : undefined,
      localsView: mask.localsView,
      localFormat: mask.localFormat,
    },
    denoise.penumbra,
  )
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
  const { rt, vsm } = frame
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
  // The penumbra the suns' disk spreads where they trace no ray (`sunPenumbraOf`), before the denoise's resources are judged.
  image.penumbra = sunPenumbraOf(
    context.lights,
    image.suns,
    vsmSunOccluders(vsm.state.maps.shadows),
    !!context.classic,
  )
  denoiseIterationsOf(frame, image)
  fillProjectionInputs(frame, scratch, image, views)
  const perLight = perLightPathOf(frame, image, views)
  const standing = projectionStanding(frame, image)
  // The per-light path is held with the projection: its lights are traced again where it is not.
  if (!standing) perLight?.markStale()
  const hair = rt.gpu.hair?.visible?.shadow
  if (standing && heldWhole(frame, steps, image, hair)) return 0
  const target = fillTarget(frame, steps, scratch, image, scratch.variant, views)
  const hairMasks = encodeVsmHairProjection(steps, vsm.res, context, image.source, target, hair)
  if (standing) return hairMasks ? 1 : 0
  if (!encodeVirtualShadowProjection(steps, vsm.res, context, image.source, target)) return 0
  encodeLaidShadows(frame, steps, image, target, views)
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
