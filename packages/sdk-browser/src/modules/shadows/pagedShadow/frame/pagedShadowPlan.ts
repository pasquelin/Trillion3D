// The frame's shadow-map plan on the CPU: the lights it reads, and each shadowed light's mask
// channel and first map, before the light buffer goes up.
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  spotConesInto,
  writeSourceRadius,
} from '../../../../../../sdk-core/src/scene/light/fields.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  commitPagedShadowMaps,
  planPagedShadowMaps,
  type PagedShadowFramePlan,
} from '../frameSetup.ts'
import type { PagedShadowCameraInput } from '../clipmap.ts'
import { viewOriginTarget } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowViewOrigin.ts'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import { pagedShadowCastBoxes } from '../invalidation/castBoxes.ts'
import { shadowsFollowCells } from '../../../../lighting/shadows/casters/followChanges.ts'
import { shadowsFollowFiner } from '../../../../lighting/shadows/casters/finerBoxes.ts'
import { shadowSelectionPixelError } from './shadowLodScale.ts'
import { assignChannels, heldPagedShadow } from './pagedShadowPlanSteps.ts'
import {
  forgetSetMove,
  noteShadowMoves,
  planMapSettings,
  pagedShadowFirstPersonActive,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import { followCacheContent } from './cacheContent.ts'
import { applyCascades } from './pagedShadowCascadeCache.ts'
import { dropEnginePagedShadowCache, type EnginePagedShadow } from './enginePagedShadow.ts'
import {
  shadowlessLights,
  unshadowLights,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowUnshadowed.ts'
import { releaseEnginePagedShadow } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowRelease.ts'
import { shadowsOn } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { releaseTranslucentCasters } from '../../../../lighting/shadows/perObject/translucentCasters.ts'
import {
  mapSlotsFor,
  wholeTableRows,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import { PAGED_SHADOW_OVERFLOW_MAP_SLOTS } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { pagedShadowCastMaps } from '../invalidation/castInvalidation.ts'
import type { CompiledTiers } from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { grantEnginePagedShadow } from './pagedShadowGrant.ts'
import { followDepthOfField } from './pagedShadowDof.ts'
import { growEnginePagedShadow } from './pagedShadowRegrow.ts'
import {
  castingLights,
  frameLights,
  sunSourceRadius,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowCastingLights.ts'
import { followRoots } from '../../../../lighting/shadows/casters/castDiff.ts'
import { followDistantWorld } from './distantFollow.ts'
import {
  firstPersonLanded,
  followMaskLights,
  framePipelinesCompiled,
  throttleOn,
} from './pagedShadowPipelines.ts'

/** A light as the projection pass reads it (`PagedShadowProjectionLight`), kept by its frame and written again at each (`writeProjectionLight`):
 *  every kind's fields in one shape, those its kind has not at rest — a sun's no position, range nor cone, a local light's no first-person
 *  map, a point's or a rectangle's no cone. */
export type ProjectionLightRecord = {
  type: PagedShadowProjectionLight['type']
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
): PagedShadowProjectionLight {
  into.type = light.kind
  into.mapId = firstId
  into.direction = light.direction ?? DOWN
  into.shadowBias = light.shadowBias
  into.shadowSlopeBias = light.shadowSlopeBias
  into.shadowSharpen = light.shadowSharpen
  if (light.kind === 'directional') {
    into.firstPersonMapId = firstPersonId
    into.sourceRadius = sunSourceRadius(light)
    into.position = NOWHERE
    into.radius = 0
    into.coneAngle = 0
    return into as PagedShadowProjectionLight
  }
  // A shadowed point, spot or rectangle holds its position and range, a spot its cone
  // (`validateSceneLight`), the outer one the lighting lights it by (`spotConesOf`).
  into.firstPersonMapId = undefined
  into.position = light.position!
  into.radius = light.range!
  writeSourceRadius(light, into)
  if (light.kind === 'spot') spotConesInto(light, cones)
  into.coneAngle = light.kind === 'spot' ? cones[1]! : 0
  return into as PagedShadowProjectionLight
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
    { pagedShadow } = lights
  forgetSetMove(lights)
  if (pagedShadow) {
    if (readShadowSetting(rt, 'shadowDynamicDeallocationMode') === 1) releaseEnginePagedShadow(rt)
    else dropEnginePagedShadowCache(pagedShadow, rt.run.frame)
  }
  if (!taking) releaseTranslucentCasters(rt)
  shadowlessLights(lights)
  return false
}

/** The maps of `list` planned from `cam` over `pagedShadow`'s state. The sun's clipmap is sized for the
 *  width this frame draws at, floored by `shadowClipmapMinCameraViewportWidth`, and an orthographic
 *  view's is centred on its target or what its line of sight meets (`viewOrigin.ts`); local lights
 *  keep the drawn size. More maps than the page table holds: twice the room, in the same frame when the
 *  tables grow in place. */
function planMaps(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  list: ReturnType<typeof frameLights>,
  pagedShadow: NonNullable<ReturnType<typeof heldPagedShadow>>,
) {
  const { gpu } = rt
  const camera: PagedShadowCameraInput = {
    view: cam.view,
    projection: cam.projection,
    eye: cam.eye,
    perspective: cam.perspective === 1,
    // An orthographic view's clipmaps are centred on its target, or what its line of sight meets.
    viewTarget: viewOriginTarget(rt, cam, list, pagedShadow.state.maps.shadows),
    // Each view keeps its suns' clipmaps, centred on its own origin.
    viewId: rt.views.active.id,
  }
  // A view parked, or one the page no longer asks, asks the pool nothing: what its feedback said holds the bias no longer.
  pagedShadow.state.cache.followParked(rt.views.persistent, rt.views.mainImages)
  return planPagedShadowMaps(
    pagedShadow.state,
    list,
    camera,
    {
      width: gpu.targetSize[0],
      height: gpu.targetSize[1],
      minScreenWidth: pagedShadow.state.maps.shadows.shadowClipmapMinCameraViewportWidth,
    },
    (maps) =>
      growEnginePagedShadow(
        device,
        list,
        pagedShadow,
        wholeTableRows(Math.max(maps, 2 * pagedShadow.res.layout.fullMapCapacity + 1)),
      ),
  )
}

/** The frame's maps past what an id or the slots name: the frame is dropped, its lights cast none, and the set is grown or granted again (`planPagedShadowFrame`). */
function handleMapOverflow(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  list: ReturnType<typeof frameLights>,
  pagedShadow: EnginePagedShadow,
  plan: ReturnType<typeof planMaps>,
  slotsShort: boolean,
) {
  const { state } = pagedShadow
  const { store } = rt.lights
  state.cache.dropFrame()
  // More maps than an id can name (`PAGED_SHADOW_RECORD_MAP_COUNT`): no set holds them, so no set is made
  // for them again each frame; the overflow is said once (the log keeps each kind once) and the
  // frame casts none.
  if (plan.exhausted) {
    unshadowLights(store)
    return
  }
  // Maps past the slots: the slots grow in place, the pages and their cache kept.
  if (
    slotsShort &&
    growEnginePagedShadow(
      device,
      list,
      pagedShadow,
      pagedShadow.res.layout.fullMapCapacity,
      mapSlotsFor(plan.projectionCount),
    )
  ) {
    unshadowLights(store)
    return
  }
  // Past the room to grow them: the slots the maps asked kept, twice the block room next frame
  // when the blocks overflowed, the cache restarts, at the pages the budget granted.
  const { fullMapCapacity, poolPages } = pagedShadow.res.layout
  const blocksShort = !slotsShort || plan.tableBlocks > fullMapCapacity
  grantEnginePagedShadow(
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
function readyPagedShadow(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera) {
  const { store } = rt.lights
  const pagedShadow = heldPagedShadow(rt, device, cam)
  if (!pagedShadow) {
    unshadowLights(store)
    return undefined
  }
  // The settings the frame plans and draws with (`planMapSettings`: a set held for a move keeps its
  // own), and the lights as the set was sized for under them: the last reading of `heldPagedShadow`.
  const list = frameLights(rt, 'plan', cam)
  // The mask's lights a pixel keeps, held at the format compiled while another's pipelines compile.
  followMaskLights(rt, device, pagedShadow)
  pagedShadow.state.maps = planMapSettings(rt)
  // What a cached page holds moved (a setting of the pages, the tessellation's capacity, the scale of the level of detail): the cache is emptied here, before any page of this frame is marked or kept.
  followCacheContent(rt, pagedShadow.state.maps.shadows)
  // The passes' pipelines compiled, or no plan: the cache advances only for a frame that runs.
  const tiers = framePipelinesCompiled(
    rt,
    device,
    pagedShadow.res.layout,
    pagedShadow.state.maps.shadows,
  )
  if (!tiers) {
    unshadowLights(store)
    return undefined
  }
  return { list, pagedShadow, tiers }
}

/** @internal `plan`, the record every plan writes again (`planPagedShadowMaps`), kept as the
 *  frame's of `pagedShadow`, the raster's families its pipelines were compiled for (`tiers`) and whether the
 *  compute throttle's are too written into it: nothing made, where each shadowed frame copied the
 *  plan into a record of its own. */
export function keepFramePlan(
  pagedShadow: Pick<EnginePagedShadow, 'plan'>,
  plan: PagedShadowFramePlan,
  tiers: CompiledTiers,
  throttleReady: boolean,
) {
  plan.tiers = tiers
  plan.throttleReady = throttleReady
  pagedShadow.plan = plan
}

/** What the world's changes invalidate in the previous frame's maps: the boxes, the placements' diff
 *  and the maps they may reach. */
function planInvalidation(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  pagedShadow: EnginePagedShadow,
) {
  const { state } = pagedShadow
  // The world's cells that switched between their placements and their HLOD actors are declared
  // here, and the clusters whose finer group came in, for the pages that wait for one.
  shadowsFollowCells(rt)
  const { shadows } = state.maps
  if (shadows.shadowInvalidateOnLodDelta)
    shadowsFollowFiner(rt, shadowSelectionPixelError(rt, shadows))
  // The placements that moved, came or went: the diff of their boxes, encoded before the stale.
  const diff = followRoots(rt, device, state.maps.shadows)
  // What the distant lights' maps are drawn from, read before the plan's stamp moves.
  followDistantWorld(rt, state.cache, cam.viewProjection, diff)
  // Read once the placements' words are written (`followRoots`): this frame's world-space stand-ins, their clipmap's programs compiled.
  if (state.maps.firstPerson)
    state.maps.firstPerson.active =
      pagedShadowFirstPersonActive(rt, state.maps.shadows) &&
      firstPersonLanded(rt, device, pagedShadow)
  // The invalidation: the world's change boxes and the diff's shadow changes against the PREVIOUS
  // frame's maps, read before the plan gives this frame its ids — the maps only when something
  // changed.
  const { changes, finer } = rt.lights
  noteShadowMoves(rt, diff)
  const boxes = pagedShadowCastBoxes(state.cache, changes, finer),
    castMaps = pagedShadowCastMaps(state.cache, boxes, rt.lights.casts)
  changes.settled()
  return { boxes, diff, castMaps }
}

/**
 * Plans the frame's paged shadow maps on the CPU and gives every shadowed light its mask
 * channel; called before the light buffer goes up. Returns false when the frame has none.
 */
export function planPagedShadowFrame(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera) {
  const taking = shadowsOn(rt)
  // A frame that tells no arrival owes none: no map is there to draw it, or its plan will.
  rt.lights.finer.owed = false
  if (!castingLights(rt, taking)) return planNoShadows(rt, taking)
  const { lights } = rt,
    { store } = lights
  const ready = readyPagedShadow(rt, device, cam)
  if (!ready) return false
  const { list, pagedShadow } = ready
  let { tiers } = ready
  const { state } = pagedShadow
  followDepthOfField(rt, cam, state.maps.shadows.shadowMaxDofResolutionBias, state.maps.dof)
  const { boxes, diff, castMaps } = planInvalidation(rt, device, cam, pagedShadow)
  const prevSlots = state.cache.prevFrame?.mapCount ?? 0
  const planned = pagedShadow.res.layout
  const plan = planMaps(rt, device, cam, list, pagedShadow)
  // The tables grown in place made the passes' pipelines anew: the frame waits for them too.
  if (pagedShadow.res.layout !== planned) {
    const grown = framePipelinesCompiled(rt, device, pagedShadow.res.layout, state.maps.shadows)
    if (!grown) {
      // The frame is dropped, its plan not committed: the entries keep the ids the GPU holds.
      state.cache.dropFrame()
      unshadowLights(store)
      return false
    }
    tiers = grown
  }
  const slotsShort = plan.projectionCount > pagedShadow.res.layout.mapSlots
  if (slotsShort) pagedShadow.overflow.note(PAGED_SHADOW_OVERFLOW_MAP_SLOTS, performance.now())
  if (plan.overflow) {
    handleMapOverflow(rt, device, list, pagedShadow, plan, slotsShort)
    return false
  }
  applyCascades(rt, cam, plan, state.maps.shadows, device.limits.maxTextureDimension2D)
  commitPagedShadowMaps(state, plan)
  // A plan dropped above leaves them for the next: named once, a waiting page would wait for good.
  lights.finer.settled()
  keepFramePlan(
    pagedShadow,
    plan,
    tiers,
    throttleOn(rt, device, pagedShadow.res.layout, state.maps),
  )
  pagedShadow.pendingBoxes = boxes
  pagedShadow.pendingDiff = diff
  pagedShadow.pendingCastMaps = castMaps
  pagedShadow.prevSlots = prevSlots
  assignChannels(store, pagedShadow, plan)
  return true
}
