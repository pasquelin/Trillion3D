// The frame's shadow-map plan on the CPU: the lights it reads, and each shadowed light's mask
// channel and first map, before the light buffer goes up.
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { LIGHT_SETTINGS } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  spotConesInto,
  writeSourceRadius,
} from '../../../../../../sdk-core/src/scene/light/fields.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  commitVirtualShadowFrame,
  planVirtualShadowFrame,
  type VsmFramePlan,
} from '../frameSetup.ts'
import type { VsmCameraInput } from '../clipmap.ts'
import { viewOriginTarget } from '../../../../lighting/shadows/vsm/frame/vsmViewOrigin.ts'
import type { VsmProjectionLight } from '../projection/projectionPass.ts'
import { vsmCastBoxes } from '../invalidation/castBoxes.ts'
import { shadowsFollowCells } from '../../../../lighting/shadows/casters/followChanges.ts'
import { assignChannels, heldVsm } from './vsmPlanSteps.ts'
import {
  forgetSetMove,
  noteShadowMoves,
  planMapSettings,
  vsmFirstPersonActive,
} from '../../../../lighting/shadows/vsm/frame/vsmMapSettings.ts'
import { followCacheContent } from './cacheContent.ts'
import { applyCascades } from './vsmCascadeCache.ts'
import { dropEngineVsmCache, type EngineVsm } from './engineVsm.ts'
import {
  shadowlessLights,
  unshadowLights,
} from '../../../../lighting/shadows/vsm/frame/vsmUnshadowed.ts'
import { releaseEngineVsm } from '../../../../lighting/shadows/vsm/frame/vsmRelease.ts'
import { shadowsOn } from '../../../../lighting/shadows/vsm/frame/vsmGates.ts'
import { releaseTranslucentCasters } from '../../../../lighting/shadows/perObject/translucentCasters.ts'
import { mapSlotsFor, wholeTableRows } from '../../../../lighting/shadows/vsm/frame/vsmLightMaps.ts'
import { VSM_OVERFLOW_MAP_SLOTS } from '../../../../lighting/shadows/vsm/constants.ts'
import { vsmCastMaps } from '../invalidation/castInvalidation.ts'
import type { CompiledTiers } from '../../../../lighting/shadows/vsm/bytes/renderBytes.ts'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { grantEngineVsm } from './vsmGrant.ts'
import { followDepthOfField } from './vsmDof.ts'
import { growEngineVsm } from './vsmRegrow.ts'
import {
  castingLights,
  frameLights,
} from '../../../../lighting/shadows/vsm/frame/vsmCastingLights.ts'
import { followRoots } from '../../../../lighting/shadows/casters/castDiff.ts'
import { followDistantWorld } from './distantFollow.ts'
import { followMaskLights, framePipelinesCompiled, throttleOn } from './vsmPipelines.ts'

/** A light as the projection pass reads it (`VsmProjectionLight`), kept by its frame and written again at each (`writeProjectionLight`):
 *  every kind's fields in one shape, those its kind has not at rest — a sun's no position, range nor cone, a local light's no first-person
 *  map, a point's or a rectangle's no cone. */
export type ProjectionLightRecord = {
  type: VsmProjectionLight['type']
  mapId: number
  firstPersonMapId: number | undefined
  direction: ArrayLike<number>
  sourceRadius: number
  shadowBias: number | undefined
  shadowSlopeBias: number | undefined
  shadowSharpen: number | undefined
  position: ArrayLike<number>
  radius: number
  coneAngle: number
}

/** Where a light that names no direction points: down. */
const DOWN = [0, -1, 0]
/** The position a sun's record holds: none it is read by. */
const NOWHERE = [0, 0, 0]
/** A spot's cone half-angles, inner then outer, written at each light (`spotConesInto`). */
const cones = new Float64Array(2)

/** A record for `writeProjectionLight`, at rest. */
export const createProjectionLight = (): ProjectionLightRecord => ({
  type: 'directional',
  mapId: 0,
  firstPersonMapId: undefined,
  direction: DOWN,
  sourceRadius: 0,
  shadowBias: undefined,
  shadowSlopeBias: undefined,
  shadowSharpen: undefined,
  position: NOWHERE,
  radius: 0,
  coneAngle: 0,
})

/** The light as the projection pass reads it, written into `into`, which it returns: a frame that keeps a record a light writes it again,
 *  with nothing made. */
export function writeProjectionLight(
  light: SceneLight,
  firstId: number,
  firstPersonId: number | undefined,
  into: ProjectionLightRecord,
): VsmProjectionLight {
  into.type = light.kind
  into.mapId = firstId
  into.direction = light.direction ?? DOWN
  into.shadowBias = light.shadowBias
  into.shadowSlopeBias = light.shadowSlopeBias
  into.shadowSharpen = light.shadowSharpen
  if (light.kind === 'directional') {
    into.firstPersonMapId = firstPersonId
    // A sun without its own disk takes the engine's published one, each branch written apart: the
    // light's angle merged with the setting was boxed.
    if (light.angularRadius === undefined)
      into.sourceRadius = Math.sin(LIGHT_SETTINGS.sunAngularRadius)
    else into.sourceRadius = Math.sin(light.angularRadius)
    into.position = NOWHERE
    into.radius = 0
    into.coneAngle = 0
    return into as VsmProjectionLight
  }
  // A shadowed point, spot or rectangle holds its position and range, a spot its cone
  // (`validateSceneLight`), the outer one the lighting lights it by (`spotConesOf`).
  into.firstPersonMapId = undefined
  into.position = light.position!
  into.radius = light.range!
  writeSourceRadius(light, into)
  if (light.kind === 'spot') spotConesInto(light, cones)
  into.coneAngle = light.kind === 'spot' ? cones[1]! : 0
  return into as VsmProjectionLight
}

/**
 * A frame in which no light takes a shadow (`castingLights`: the shadows off, no light that casts,
 * nothing that casts into the maps): no set is made; one held is freed
 * (`shadowDynamicDeallocationMode` 1) or kept with its cache dropped (the casters change
 * unseen, and a later plan draws every light uncached), a move of it forgotten (`setMoveHeld`), the
 * world's change boxes are dropped with the cache they would stale, and no light reads a shadow.
 * With no light taking a shadow at all (`taking`, `shadowsOn`: `shadowQuality` 0), nothing reads
 * the translucent casters (`translucentCastersOf`): their state is let go, so no node removed
 * meanwhile stays held by it (`releaseTranslucentCasters`). Always false: the frame has no plan.
 */
function planNoShadows(rt: WebgpuPagesRuntime, taking: boolean) {
  const { lights } = rt,
    { vsm } = lights
  forgetSetMove(lights)
  if (vsm) {
    if (readShadowSetting(rt, 'shadowDynamicDeallocationMode') === 1) releaseEngineVsm(rt)
    else dropEngineVsmCache(vsm, rt.run.frame)
  }
  if (!taking) releaseTranslucentCasters(rt)
  shadowlessLights(lights)
  return false
}

/** The maps of `list` planned from `cam` over `vsm`'s state. The sun's clipmap is sized for the
 *  width this frame draws at, floored by `shadowClipmapMinCameraViewportWidth`, and an orthographic
 *  view's is centred on its target or what its line of sight meets (`viewOrigin.ts`); local lights
 *  keep the drawn size. More maps than the page table holds: twice the room, in the same frame when the
 *  tables grow in place. */
function planMaps(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  list: ReturnType<typeof frameLights>,
  vsm: NonNullable<ReturnType<typeof heldVsm>>,
) {
  const { gpu } = rt
  const camera: VsmCameraInput = {
    view: cam.view,
    projection: cam.projection,
    eye: cam.eye,
    perspective: cam.perspective === 1,
    // An orthographic view's clipmaps are centred on its target, or what its line of sight meets.
    viewTarget: viewOriginTarget(rt, cam, list, vsm.state.maps.shadows),
    // Each view keeps its suns' clipmaps, centred on its own origin.
    viewId: rt.views.active.id,
  }
  // A view parked, or one the page no longer asks, asks the pool nothing: what its feedback said holds the bias no longer.
  vsm.state.cache.followParked(rt.views.persistent, rt.views.mainImages)
  return planVirtualShadowFrame(
    vsm.state,
    list,
    camera,
    {
      width: gpu.targetSize[0],
      height: gpu.targetSize[1],
      minScreenWidth: vsm.state.maps.shadows.shadowClipmapMinCameraViewportWidth,
    },
    (maps) =>
      growEngineVsm(
        device,
        list,
        vsm,
        wholeTableRows(Math.max(maps, 2 * vsm.res.layout.fullMapCapacity + 1)),
      ),
  )
}

/** The frame's maps past what an id or the slots name: the frame is dropped, its lights cast none, and the set is grown or granted again (`planVsmFrame`). */
function handleMapOverflow(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  list: ReturnType<typeof frameLights>,
  vsm: EngineVsm,
  plan: ReturnType<typeof planMaps>,
  slotsShort: boolean,
) {
  const { state } = vsm
  const { store } = rt.lights
  state.cache.dropFrame()
  // More maps than an id can name (`VSM_RECORD_MAP_COUNT`): no set holds them, so no set is made
  // for them again each frame; the overflow is said once (the log keeps each kind once) and the
  // frame casts none.
  if (plan.exhausted) {
    unshadowLights(store)
    return
  }
  // Maps past the slots: the slots grow in place, the pages and their cache kept.
  if (
    slotsShort &&
    growEngineVsm(
      device,
      list,
      vsm,
      vsm.res.layout.fullMapCapacity,
      mapSlotsFor(plan.projectionCount),
    )
  ) {
    unshadowLights(store)
    return
  }
  // Past the room to grow them: the slots the maps asked kept, twice the block room next frame
  // when the blocks overflowed, the cache restarts, at the pages the budget granted.
  const { fullMapCapacity, poolPages } = vsm.res.layout
  const blocksShort = !slotsShort || plan.tableBlocks > fullMapCapacity
  grantEngineVsm(
    rt,
    device,
    list,
    blocksShort ? wholeTableRows(2 * fullMapCapacity + 1) : fullMapCapacity,
    poolPages,
    0,
    mapSlotsFor(plan.projectionCount),
  )
  unshadowLights(store)
}

/** The lights, the set and the pipelines the frame plans over; none, the lights unshadowed, where the set is not held or a pipeline compiles. */
function readyVsm(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera) {
  const { store } = rt.lights
  const vsm = heldVsm(rt, device, cam)
  if (!vsm) {
    unshadowLights(store)
    return undefined
  }
  // The settings the frame plans and draws with (`planMapSettings`: a set held for a move keeps its
  // own), and the lights as the set was sized for under them: the last reading of `heldVsm`.
  const list = frameLights(rt, 'plan', cam)
  // The mask's lights a pixel keeps, held at the format compiled while another's pipelines compile.
  followMaskLights(rt, device, vsm)
  vsm.state.maps = planMapSettings(rt)
  // What a cached page holds moved (a setting of the pages, the tessellation's capacity, the scale of the level of detail): the cache is emptied here, before any page of this frame is marked or kept.
  followCacheContent(rt, vsm.state.maps.shadows)
  // The passes' pipelines compiled, or no plan: the cache advances only for a frame that runs.
  const tiers = framePipelinesCompiled(rt, device, vsm.res.layout, vsm.state.maps.shadows)
  if (!tiers) {
    unshadowLights(store)
    return undefined
  }
  return { list, vsm, tiers }
}

/** @internal `plan`, the record every plan writes again (`planVirtualShadowFrame`), kept as the
 *  frame's of `vsm`, the raster's families its pipelines were compiled for (`tiers`) and whether the
 *  compute throttle's are too written into it: nothing made, where each shadowed frame copied the
 *  plan into a record of its own. */
export function keepFramePlan(
  vsm: Pick<EngineVsm, 'plan'>,
  plan: VsmFramePlan,
  tiers: CompiledTiers,
  throttleReady: boolean,
) {
  plan.tiers = tiers
  plan.throttleReady = throttleReady
  vsm.plan = plan
}

/**
 * Plans the frame's virtual shadow maps on the CPU and gives every shadowed light its mask
 * channel; called before the light buffer goes up. Returns false when the frame has none.
 */
export function planVsmFrame(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera) {
  const taking = shadowsOn(rt)
  if (!castingLights(rt, taking)) return planNoShadows(rt, taking)
  const { lights } = rt,
    { store } = lights
  const ready = readyVsm(rt, device, cam)
  if (!ready) return false
  const { list, vsm } = ready
  let { tiers } = ready
  const { state } = vsm
  followDepthOfField(rt, cam, state.maps.shadows.shadowMaxDofResolutionBias, state.maps.dof)
  // The world's cells that switched between their placements and their HLOD actors are declared
  // here; a cluster entering or leaving residency is the cull's (`lodDeltaInvalidates`).
  shadowsFollowCells(rt)
  // The placements that moved, came or went: the diff of their boxes, encoded before the stale.
  const diff = followRoots(rt, device, state.maps.shadows)
  // What the distant lights' maps are drawn from, read before the plan's stamp moves.
  followDistantWorld(rt, state.cache, cam.viewProjection, diff)
  // Read once the placements' words are written (`followRoots`): this frame's world-space stand-ins.
  if (state.maps.firstPerson)
    state.maps.firstPerson.active = vsmFirstPersonActive(rt, state.maps.shadows)
  // The invalidation: the world's change boxes and the diff's shadow changes against the PREVIOUS
  // frame's maps, read before the plan gives this frame its ids — the maps only when something
  // changed.
  const changes = lights.changes
  noteShadowMoves(rt, diff)
  const boxes = vsmCastBoxes(state.cache, changes),
    castMaps = vsmCastMaps(state.cache, boxes, lights.casts)
  changes.settled()
  const prevSlots = state.cache.prevFrame?.mapCount ?? 0
  const planned = vsm.res.layout
  const plan = planMaps(rt, device, cam, list, vsm)
  // The tables grown in place made the passes' pipelines anew: the frame waits for them too.
  if (vsm.res.layout !== planned) {
    const grown = framePipelinesCompiled(rt, device, vsm.res.layout, state.maps.shadows)
    if (!grown) {
      // The frame is dropped, its plan not committed: the entries keep the ids the GPU holds.
      state.cache.dropFrame()
      unshadowLights(store)
      return false
    }
    tiers = grown
  }
  const slotsShort = plan.projectionCount > vsm.res.layout.mapSlots
  if (slotsShort) vsm.overflow.note(VSM_OVERFLOW_MAP_SLOTS, performance.now())
  if (plan.overflow) {
    handleMapOverflow(rt, device, list, vsm, plan, slotsShort)
    return false
  }
  applyCascades(rt, cam, plan, state.maps.shadows, device.limits.maxTextureDimension2D)
  commitVirtualShadowFrame(state, plan)
  keepFramePlan(vsm, plan, tiers, throttleOn(rt, device, vsm.res.layout, state.maps))
  vsm.pendingBoxes = boxes
  vsm.pendingDiff = diff
  vsm.pendingCastMaps = castMaps
  vsm.prevSlots = prevSlots
  assignChannels(store, vsm, plan)
  return true
}
