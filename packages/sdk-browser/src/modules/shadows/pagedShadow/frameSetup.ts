/**
 * Per-frame CPU setup of the paged shadow maps: the directional and local light setups, then the
 * id claims — by run of maps, the unreferenced cache entries after the lights of
 * their run (`frameLights.ts`, `mapIds.ts`) — and the tables' packing (`tableBlocks.ts`); then, once the
 * plan is kept, the entries' move to their ids and the uploads of the page marking (projection data per
 * id, uniform counts) and of the page address update (the next-map data, `frameUploads.ts`), into the
 * step-1 resources.
 *
 * Per frame:
 *   pagedShadowCastBoxes(cache, changes)                            // scene update, previous frame's ids
 *   const plan = planPagedShadowMaps(state, lights, camera, viewport)
 *   if (!plan.overflow) commitPagedShadowMaps(state, plan)
 *   ... GPU passes (page management, marking, allocation, render, projection) ...
 *   markPagedShadowMapsRendered(plan, drawn) // just before the raster draws the lights `drawn`
 *   finishPagedShadowMaps(state, plan) // extracts the frame data, swaps
 */
import { DEG2RAD } from '../../../../../math/src/constants.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import type { SunCascades } from '../../../../../sdk-core/src/contracts/sunCascades.ts'
import { PAGED_SHADOW_UNIFORMS_BYTES } from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  writePagedShadowUniforms,
  type PagedShadowFrameUniforms,
} from '../../../lighting/shadows/pagedShadow/uniforms.ts'
import { focalScale } from '../../../../../math/src/projection/camera.ts'
import type { PagedShadowCacheManager } from './cacheManager.ts'
import type { PagedShadowLightCache } from './lightCache.ts'
import type { PagedShadowCameraInput, PagedShadowClipmap, PagedShadowViewport } from './clipmap.ts'
import type { PagedShadowLocalLightSetup } from './localLight.ts'
import type { PagedShadowMapIds } from './mapIds.ts'
import type { PagedShadowTableBlocks } from './tableBlocks.ts'
import type { CompiledTiers } from '../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { dropRemovedLights, type PagedShadowFrameState } from './frameState.ts'
import { allocateFrameLights } from './frameLights.ts'
import { uploadFilterableHistory, uploadNextMaps, uploadProjectionData } from './frameUploads.ts'
import { pagedMapShadowed } from '../../../lighting/shadows/pagedShadow/seenLights.ts'
import { recordOcclusionView } from './occlusion/occlusionView.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** One scene light handed to the frame. */
export interface PagedShadowFrameLight {
  light: SceneLight
  /** False when the light is culled this frame (`pagedShadowLightSeen`): its cache entry lives on
   *  unreferenced. */
  visible?: boolean
  /** A sun's cascades this frame (`sunCascades`); absent for a light that is none. */
  cascades?: SunCascades
  /** The clipmap levels a sun's maps take at most (`pagedShadowSunLevels`, read of a sun alone); absent,
   *  the defaults'. */
  sunLevels?: number
}

/** Where each light's maps landed this frame. */
export interface PagedShadowLightAllocation {
  id: string
  kind: SceneLight['kind']
  /** The mask of the light groups the light is in (`lightGroupMaskOf`): a caster in none of
   *  them casts none into its maps. */
  channels: number
  /** First paged shadow map id; the maps are [firstId, firstId + count). */
  firstId: number
  count: number
  entry: PagedShadowLightCache
  clipmap?: PagedShadowClipmap
  local?: PagedShadowLocalLightSetup
  /** The sun's first-person clipmap (\`shadowFirstPersonClipmap\`): a map set of its own for the objects
   *  that stand for a first-person one, never a record of its own — the sun's trace reads it beside its own. */
  firstPerson: boolean
}

export interface PagedShadowFramePlan {
  frameStamp: number
  /** The slots of the frame's projection data: ids [0, projectionCount), the maps of one page from id 0 and the full maps from the end of
   *  the range reserved for the first (`PagedShadowMapIds.mapCount`); the maps the frame asked for whether the slots hold them or not. */
  projectionCount: number
  /** The maps the frame asked for (`PagedShadowMapIds.claimedCount`), the first `singleCount` of them the maps of one page, at the ids
   *  [0, singleCount); the others are at the ids from the end of the reserved range. */
  claimedCount: number
  singleCount: number
  /** The id of the first sun's first map (`PagedShadowMapIds.sunBase`). */
  sunBase: number
  /** Page-table blocks the maps' tables take (`tableBlocks.ts`). */
  tableBlocks: number
  /** Referenced lights, directional first then local, in allocation order, the suns' first-person
   *  clipmaps among the directional. */
  lights: PagedShadowLightAllocation[]
  /** The lights the projection gives a record to, in record order: \`lights\` but the first-person
   *  clipmaps, each of which is read through its sun's. */
  projected: PagedShadowLightAllocation[]
  /** The first map of each sun's first-person clipmap, by the sun's id (\`firstPerson\`). */
  firstPersonOf: ReadonlyMap<string, number>
  uniforms: PagedShadowFrameUniforms
  /** The next-map data count: entries uploaded to `resources.nextMaps`. */
  nextMapCount: number
  /** More maps than an id can name (`PAGED_SHADOW_RECORD_MAP_COUNT`): no set holds them. */
  exhausted: boolean
  /** Whether a light the raster draws, of maps that keep their pages, starts uncached or
   *  invalidated, read as the lights are marked rendered (`markPagedShadowMapsRendered`): a cause for
   *  the maps not to be settled yet. */
  uncachedDrawn: boolean
  /** Whether a distant light of the plan is kept stale, owed its turn (`PagedShadowLightCache.owesTurn`)
   *  where the schedule gives turns: a cause for the maps not to be settled yet, its turn still to
   *  draw it again. */
  distantOwed: boolean
  /** Whether the frame held the pages of its see-through surfaces over marks something moved since (`layerMarksOwed`), set as it is encoded. */
  layersOwed: boolean
  /** Map ids exceed the resources' capacity: nothing was uploaded; recreate the resources
   *  larger. */
  overflow: boolean
  /** The raster's families the frame's pipelines were compiled for, and whether the compute
   *  throttle's are too: written once the engine keeps the plan (`keepFramePlan`), none read before. */
  tiers: CompiledTiers
  throttleReady: boolean
}

// The frame's light lists of `planPagedShadowMaps`, written again by index at each call.
const castingScratch: PagedShadowFrameLight[] = frameRecord([])
// The plan's channel order and its suns' first-person clipmaps, rebuilt in place by each call.
const projectedScratch: PagedShadowLightAllocation[] = frameRecord([])
const firstPersonScratch = new Map<string, number>()

/** The frame's uniform counts and the plan `planPagedShadowMaps` hands out, written again by each call (`frameUniforms`): the plan's
 *  lists are the frame's held ones above. A plan is read within its frame, the next plan writing it again. */
const uniformsScratch: PagedShadowFrameUniforms = {
  mapCount: 0,
  frameStamp: 0,
  pressureBias: 0,
  detailPixelsStatic: 0,
  detailPixelsDynamicClusters: 0,
  includeInCoarsePages: false,
  normalBias: 0,
  screenRayLength: 0,
  pageKeepFrames: 0,
  traceConeCot: 0,
  traceReachSun: 0,
  traceSlopeCapLocal: 0,
  traceSlopeCapSun: 0,
  tracePlaneBiasCap: 0,
  traceDitherLocal: 0,
  traceDitherSun: 0,
  mipModeLocal: 0,
  deferredBudget: 0,
  lodDeltaInvalidates: 0,
  dof: undefined as unknown as PagedShadowFrameUniforms['dof'],
  subsurfaceMinSourceRadius: 0,
  onePassMaxLights: 0,
  cullBackfacing: false,
}
const planScratch: PagedShadowFramePlan = frameRecord({
  frameStamp: 0,
  projectionCount: 0,
  claimedCount: 0,
  singleCount: 0,
  sunBase: 0,
  tableBlocks: 0,
  lights: [] as PagedShadowLightAllocation[],
  projected: projectedScratch,
  firstPersonOf: firstPersonScratch,
  uniforms: uniformsScratch,
  nextMapCount: 0,
  exhausted: false,
  uncachedDrawn: false,
  distantOwed: false,
  layersOwed: false,
  overflow: false,
  tiers: undefined as unknown as CompiledTiers,
  throttleReady: false,
})

/** Packs every map's table into the page table's blocks (`tableBlocks.ts`) — the suns' first, then the
 *  lights' in their order, then the entries no light referenced —,
 *  each by its finest mip (a clipmap level's is 0), into its record's `tableOrigin`; returns the
 *  blocks taken. */
function packTables(
  state: PagedShadowFrameState,
  ids: PagedShadowMapIds,
  lights: readonly PagedShadowLightAllocation[],
) {
  const blocks = state.tableBlocks.reset()
  for (let i = 0; i < lights.length; i++) packEntry(blocks, lights[i].entry)
  for (let i = 0; i < ids.claimCount; i++)
    if (ids.claims[i].unreferenced) packEntry(blocks, ids.claims[i].entry!)
  return blocks.blocks
}

/** `entry`'s maps' tables packed into `blocks` (`packTables`). A function of its own: a closure over the blocks would be made at each
 *  frame. */
function packEntry(blocks: PagedShadowTableBlocks, entry: PagedShadowLightCache) {
  const maps = entry.mapCaches
  for (let k = 0; k < maps.length; k++)
    maps[k].projectionData.tableOrigin = blocks.take(maps[k].projectionData.finestMip)
}

/** Each map's record of the view the occlusion pyramid last held it by: a map drawn this frame with
 *  the culling on (`occlusion`) hands it on and takes this frame's as its own
 *  (`recordOcclusionView`); every other record names none. */
function recordOcclusionViews(
  cache: PagedShadowCacheManager,
  lights: readonly PagedShadowLightAllocation[],
  occlusion: boolean,
) {
  const entries = cache.entryList
  for (let e = 0; e < entries.length; e++) {
    const maps = entries[e].mapCaches
    for (let index = 0; index < maps.length; index++) maps[index].projectionData.prevMapId = -1
  }
  if (!occlusion) return
  for (let l = 0; l < lights.length; l++) {
    const light = lights[l]
    const maps = light.entry.mapCaches
    for (let index = 0; index < maps.length; index++) {
      const map = maps[index]
      recordOcclusionView(map.occlusionView, map.projectionData, light.firstId + index)
    }
  }
}

/** The frame's uniform counts, written into the held record (`uniformsScratch`). */
function frameUniforms(state: PagedShadowFrameState, ids: PagedShadowMapIds) {
  const { shadows } = state.maps
  const uniforms = uniformsScratch
  uniforms.mapCount = ids.mapCount
  uniforms.frameStamp = state.frameStamp
  uniforms.pressureBias = state.cache.pressureBias
  uniforms.detailPixelsStatic = shadows.shadowCoarsePagePixelThresholdStatic
  uniforms.detailPixelsDynamicClusters = shadows.shadowCoarsePagePixelThresholdDynamicClusters
  uniforms.includeInCoarsePages = shadows.shadowCoarsePagesIncludeNonClusterCasters
  // The option is thousandths of the distance.
  uniforms.normalBias = shadows.shadowNormalBias / 1000
  uniforms.screenRayLength = shadows.shadowScreenRayLength
  uniforms.pageKeepFrames = shadows.shadowCacheMaxPageAgeSinceLastRequest
  uniforms.traceConeCot = focalScale(shadows.shadowMarchMaxRayAngleFromLight)
  uniforms.traceReachSun = shadows.shadowMarchRayLengthScaleDirectional
  uniforms.traceSlopeCapLocal = shadows.shadowMarchExtrapolateMaxSlopeLocal
  uniforms.traceSlopeCapSun = shadows.shadowMarchExtrapolateMaxSlopeDirectional
  uniforms.tracePlaneBiasCap = shadows.shadowMarchMaxSlopeBiasLocal
  uniforms.traceDitherLocal = shadows.shadowMarchTexelDitherScaleLocal
  uniforms.traceDitherSun = shadows.shadowMarchTexelDitherScaleDirectional
  uniforms.mipModeLocal = shadows.shadowMarkPixelPagesMipModeLocal
  uniforms.deferredBudget = shadows.shadowDeferredInvalidationBudget
  uniforms.lodDeltaInvalidates = shadows.shadowInvalidateOnLodDelta ? 1 : 0
  uniforms.dof = state.maps.dof
  uniforms.subsurfaceMinSourceRadius = Math.sin(
    0.5 * shadows.shadowSubsurfaceMinSourceAngle * DEG2RAD,
  )
  uniforms.onePassMaxLights = shadows.shadowOnePassProjectionMaxLightsPerPixel
  uniforms.cullBackfacing = shadows.shadowCullBackfacingPixels
  return uniforms
}

/** The plan's first-person clipmaps (`PagedShadowFramePlan.firstPersonOf`) as the frame's `allocations` place them: the map is filled again only
 *  where they moved — another sun, another first map — as emptying it makes its table anew. */
function noteFirstPerson(allocations: readonly PagedShadowLightAllocation[]) {
  let count = 0,
    same = true
  for (let i = 0; i < allocations.length; i++) {
    const a = allocations[i]
    if (!a.firstPerson) continue
    count++
    same &&= firstPersonScratch.get(a.id) === a.firstId
  }
  if (same && count === firstPersonScratch.size) return
  firstPersonScratch.clear()
  for (let i = 0; i < allocations.length; i++) {
    const a = allocations[i]
    if (a.firstPerson) firstPersonScratch.set(a.id, a.firstId)
  }
}

/**
 * Plans this frame's paged shadow maps on the CPU: the lights set up, their ids claimed and the
 * tables packed. `lights` is every light of the scene; a light absent from it is removed. Tables past
 * the page table's blocks ask `grow` for room for that many blocks: grown, the same frame goes on in
 * the larger tables (the tables are sized per frame); otherwise the plan overflows. Nothing is
 * given an id and nothing uploaded: that is `commitPagedShadowMaps`, for a plan that is kept.
 */
export function planPagedShadowMaps(
  state: PagedShadowFrameState,
  lights: readonly PagedShadowFrameLight[],
  camera: PagedShadowCameraInput,
  viewport: PagedShadowViewport,
  grow?: (blocksAsked: number) => boolean,
): PagedShadowFramePlan {
  const { cache, resources } = state
  let layout = resources.layout
  // The removed lights go before the frame begins.
  dropRemovedLights(state, lights)
  state.frameStamp++
  cache.shadows = state.maps.shadows
  cache.beginFrame(state.frameStamp, camera.viewId)
  cache.poolPages = layout.poolPages
  const { shadows } = state.maps
  const casting = castingScratch
  let shadowed = 0
  for (let k = 0; k < lights.length; k++)
    if (pagedMapShadowed(lights[k])) casting[shadowed++] = lights[k]
  if (casting.length !== shadowed) casting.length = shadowed
  const { ids, allocations } = allocateFrameLights(state, casting, camera, viewport)
  // A light owed a turn the schedule never gives (`0`) is stale by the settings' choice: no cause.
  const turns = shadows.shadowMaxDistantUpdatePerFrame !== 0
  let distantOwed = false,
    projected = 0
  for (let k = 0; k < allocations.length; k++) {
    const a = allocations[k]
    distantOwed ||= turns && a.entry.owesTurn(cache.world.changedAt)
    if (!a.firstPerson) projectedScratch[projected++] = a
  }
  if (projectedScratch.length !== projected) projectedScratch.length = projected
  noteFirstPerson(allocations)
  const uniforms = frameUniforms(state, ids)
  const blocks = packTables(state, ids, allocations)
  if (blocks > layout.fullMapCapacity && grow?.(blocks)) layout = resources.layout
  const plan = planScratch
  plan.frameStamp = state.frameStamp
  plan.projectionCount = ids.mapCount
  plan.claimedCount = ids.claimedCount
  plan.singleCount = ids.singleCount
  plan.sunBase = ids.sunBase
  plan.tableBlocks = blocks
  plan.lights = allocations
  plan.uniforms = uniforms
  plan.nextMapCount = ids.nextMapCount
  plan.exhausted = ids.exhausted
  plan.uncachedDrawn = false
  plan.distantOwed = distantOwed
  plan.layersOwed = false
  plan.overflow =
    blocks > layout.fullMapCapacity ||
    ids.mapCount > layout.mapSlots ||
    ids.nextMapCount > layout.mapSlots
  return plan
}

/**
 * A plan that is kept (`plan.overflow` false, its frame to run): the entries move to the ids they
 * claimed, the unreferenced ones aged out go, and the projection data, the next-map data and the
 * uniforms are uploaded into `state.resources` (`current` frame buffers).
 */
export function commitPagedShadowMaps(state: PagedShadowFrameState, plan: PagedShadowFramePlan) {
  const { cache, resources, device, ids } = state
  cache.commitIds(ids)
  recordOcclusionViews(cache, plan.lights, resources.layout.occlusion)
  uploadProjectionData(state, ids)
  uploadNextMaps(state, ids)
  uploadFilterableHistory(state, ids)
  writePagedShadowUniforms(state.uniformsImage, resources.layout, plan.uniforms)
  device.queue.writeBuffer(
    resources.current.uniforms,
    0,
    state.uniformsImage,
    0,
    PAGED_SHADOW_UNIFORMS_BYTES,
  )
}

/**
 * The raster is about to draw the pages of the first `count` lights of `drawn` (lights of the plan,
 * every one by default): each is marked rendered, the frame its pages are drawn at, and
 * `plan.uncachedDrawn` says whether any of them whose maps keep their pages started the frame
 * uncached or invalidated, which the marks erase. Maps that keep nothing (`PagedShadowLightCache.keepsNothing`) are drawn so on every frame, whole, for the image that shows
 * them: no cause, or a still view would never be held.
 */
export function markPagedShadowMapsRendered(
  plan: PagedShadowFramePlan,
  drawn: readonly PagedShadowLightAllocation[],
  count = drawn.length,
) {
  plan.uncachedDrawn = false
  for (let k = 0; k < count; k++) {
    const entry = drawn[k].entry
    if (!entry.keepsNothing && (entry.isUncached || entry.isInvalidated()))
      plan.uncachedDrawn = true
    entry.markRendered(plan.frameStamp)
  }
}

/** The frame `finishPagedShadowMaps` hands the cache, written again by each call (the cache copies it). */
const keptFrame = { mapCount: 0, sunBase: 0 }

/**
 * End of frame, after the GPU work is encoded: when the raster was skipped (`rendered` false) every
 * light starts uncached next frame and the frame's view keeps no frame of it, then the frame data is
 * extracted: the frame's buffers become `resources.prev`.
 */
export function finishPagedShadowMaps(
  state: PagedShadowFrameState,
  plan: PagedShadowFramePlan,
  rendered = true,
) {
  // A frame whose raster was skipped drew none of the pages it allocated: none may be kept as
  // cached, so every light that should have rendered starts uncached next frame.
  if (!plan.overflow && !rendered)
    for (let k = 0; k < plan.lights.length; k++) plan.lights[k].entry.invalidate()
  const hasData = !plan.overflow && plan.projectionCount > 0
  keptFrame.mapCount = plan.projectionCount
  keptFrame.sunBase = plan.sunBase
  state.cache.keepFrameForNext(hasData ? keptFrame : null, rendered)
  // The buffers themselves swap in `keepPagedShadowFrame` (pageManagementEncode.ts), called after.
}
