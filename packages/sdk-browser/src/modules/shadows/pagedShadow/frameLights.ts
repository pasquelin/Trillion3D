/**
 * THE FRAME'S CASTING LIGHTS SET UP AND GIVEN THEIR IDS (`frameSetup.ts`): a clipmap a sun, a setup
 * a local light, then the ids by run of maps (`mapIds.ts`), the cache entries no light referenced
 * after the lights of their run. The ids are claimed here and taken by the entries once the plan is
 * kept (`commitPagedShadowMaps`).
 */
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  innerConeAngleOf,
  lightGroupMaskOf,
  mobilityOf,
  spotConesInto,
} from '../../../../../sdk-core/src/scene/light/fields.ts'
import { shadowOfLight } from '../../../../../sdk-core/src/scene/light/lightShadow.ts'
import {
  createPagedShadowClipmap,
  type PagedShadowCameraInput,
  type PagedShadowClipmap,
  type PagedShadowDirectionalLightInput,
  type PagedShadowViewport,
} from './clipmap.ts'
import {
  addPagedShadowLocalLightShadow,
  pagedShadowLocalViewData,
  type PagedShadowLocalLightInput,
  type PagedShadowLocalLightSetup,
} from './localLight.ts'
import type { PagedShadowLightCache } from './lightCache.ts'
import { giveDistantTurns } from './distantLights.ts'
import type { PagedShadowMapIds } from './mapIds.ts'
import type { PagedShadowFrameState } from './frameState.ts'
import type { PagedShadowFrameLight, PagedShadowLightAllocation } from './frameSetup.ts'
import { cascadeMapCount } from './frame/classicSunCascades.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

// The frame's suns and their clipmaps, its local lights and their setups, side by side, written by
// index at each frame.
const suns: SceneLight[] = frameRecord([])
const clipmaps: PagedShadowClipmap[] = frameRecord([])
const locals: SceneLight[] = frameRecord([])
const setups: PagedShadowLocalLightSetup[] = frameRecord([])
// The plan's lights, rebuilt in place: a plan lives until its frame ends. Its records are held
// across frames (`allocationRecords`), each rewritten whole when a light takes it.
const allocationScratch: PagedShadowLightAllocation[] = frameRecord([])
const allocationRecords: PagedShadowLightAllocation[] = frameRecord([])
const lightIds = frameRecord({
  ids: undefined as unknown as PagedShadowMapIds,
  allocations: allocationScratch,
})
// The local lights' input and views, rewritten for each light: the setup keeps neither. One input a
// kind, each holding what its kind's maps are cut by — the last light's axes, the last camera's
// view, until a session's close —, its source's sizes numbers in every kind's: a size one input
// held as a number and another as none would box at each read of it.
const localViews: ReturnType<typeof pagedShadowLocalViewData>[] = frameRecord([])
const common = {
  ...{ id: '', position: [] as ArrayLike<number>, range: 0, movable: false },
  ...{ sourceRadius: 0, softSourceRadius: 0, sourceLength: 0 },
}
const axis = [] as ArrayLike<number>
/** A local light's setup input of `kind`, every kind's in one shape — the axis, the side, the
 *  cones —, so that the setup reads each number of one shape whatever the light: an input of a
 *  shape a kind made each read of a number a polymorphic one, boxed. */
const localInput = <K extends PagedShadowLocalLightInput['kind']>(kind: K) => ({
  ...common,
  kind,
  direction: axis,
  right: axis,
  outerCone: 0,
  innerCone: 0,
})
const pointInput = frameRecord(localInput('point')),
  spotInput = frameRecord(localInput('spot')),
  rectInput = frameRecord(localInput('rect'))
/** A spot's cone half-angles, inner then outer, written at each spot (`spotConesInto`). */
const cones = new Float64Array(2)
/** A sun's clipmap input, rewritten for each clipmap: the clipmap copies what it keeps
 *  (`createPagedShadowClipmap`). */
const sunInput: PagedShadowDirectionalLightInput = frameRecord({
  id: '',
  direction: axis,
  movable: false,
  cascades: undefined,
  firstPerson: false,
  cascadeMaps: 0,
  shadow: undefined,
})

/** The frame's next allocation record, rewritten whole. */
function allocation(
  ids: PagedShadowMapIds,
  light: SceneLight,
  entry: PagedShadowLightCache,
  clipmap: PagedShadowClipmap | undefined,
  local: PagedShadowLocalLightSetup | undefined,
) {
  const at = allocationCount++
  const record = (allocationRecords[at] ??= {} as PagedShadowLightAllocation)
  record.id = light.id
  record.kind = light.kind
  record.channels = lightGroupMaskOf(light)
  record.firstId = ids.firstIdOf(entry)
  record.count = entry.mapCaches.length
  record.entry = entry
  record.clipmap = clipmap
  record.local = local
  record.firstPerson = clipmap?.light.firstPerson === true
  allocationScratch[at] = record
}

/** The allocations written so far this frame (`allocation`). */
let allocationCount = 0

/** The directional lights' shadows: one clipmap each, into `suns` and `clipmaps`. */
function setupDirectionalLights(
  state: PagedShadowFrameState,
  casting: readonly PagedShadowFrameLight[],
  camera: PagedShadowCameraInput,
  viewport: PagedShadowViewport,
) {
  const input = sunInput
  let n = 0
  for (let k = 0; k < casting.length; k++) {
    const { light, cascades } = casting[k]
    if (light.kind !== 'directional' || !light.direction) continue
    input.id = light.id
    input.direction = light.direction
    input.cascades = cascades
    input.movable = mobilityOf(light) === 'movable'
    input.cascadeMaps = cascadeMapCount(light, state.maps.shadows, camera.perspective)
    input.shadow = shadowOfLight(light)
    input.firstPerson = false
    suns[n] = light
    clipmaps[n++] = createPagedShadowClipmap(state.cache, input, camera, viewport, state.maps)
    // The sun's second clipmap, for the objects that stand for a first-person one (`firstPerson`):
    // no mobility of its own, no cascade.
    if (state.maps.firstPerson?.active) {
      input.movable = false
      input.cascadeMaps = 0
      input.firstPerson = true
      suns[n] = light
      clipmaps[n++] = createPagedShadowClipmap(state.cache, input, camera, viewport, state.maps)
    }
  }
  if (suns.length !== n) suns.length = clipmaps.length = n
}

/** `light` as its kind's setup input, rewritten in place: a spot's map is as wide as the outer cone it
 *  is lit by. */
function localInputOf(light: SceneLight): PagedShadowLocalLightInput {
  const input: PagedShadowLocalLightInput =
    light.kind === 'spot' ? spotInput : light.kind === 'rect' ? rectInput : pointInput
  input.id = light.id
  input.position = light.position!
  input.range = light.range!
  input.movable = mobilityOf(light) === 'movable'
  input.sourceRadius = light.emitterRadius ?? 0
  input.softSourceRadius = light.emitterSoftRadius ?? 0
  input.sourceLength = light.emitterLength ?? 0
  if (input.kind === 'spot') {
    input.direction = light.direction!
    spotConesInto(light, cones)
    input.outerCone = cones[1]!
    input.innerCone = innerConeAngleOf(light)
  } else if (input.kind === 'rect') {
    input.direction = light.direction!
    input.right = light.right!
  }
  return input
}

/** The local lights' shadows: one setup each, into `locals` and `setups`; the views made once a frame
 *  that has one. */
function setupLocalLights(
  state: PagedShadowFrameState,
  casting: readonly PagedShadowFrameLight[],
  camera: PagedShadowCameraInput,
  viewport: PagedShadowViewport,
) {
  let n = 0
  for (let k = 0; k < casting.length; k++) {
    const light = casting[k].light
    if (light.kind === 'directional' || !light.position || !light.range) continue
    if (n === 0) pagedShadowLocalViewData(camera, viewport, (localViews[0] ??= emptyView()))
    locals[n] = light
    setups[n++] = addPagedShadowLocalLightShadow(
      state.cache,
      localInputOf(light),
      localViews,
      state.maps,
    )
  }
  if (locals.length !== n) locals.length = setups.length = n
}

/** A local view's record before its first frame writes it (`pagedShadowLocalViewData`). */
const emptyView = (): ReturnType<typeof pagedShadowLocalViewData> => ({
  view: axis,
  clipToSizeScale: 0,
  clipToSizeBias: 0,
})

/** The id claims, by run of maps (`mapIds.ts`): the suns' clipmaps, the local lights' maps, the entries
 *  no light referenced; and the plan's records, which keep the lights' order, with where each light's
 *  maps landed. */
function allocateLightIds(state: PagedShadowFrameState) {
  const ids = state.ids.reset()
  for (let i = 0; i < clipmaps.length; i++) ids.claim(clipmaps[i].cacheEntry, 'sun')
  for (let i = 0; i < setups.length; i++) ids.claim(setups[i].cacheEntry, 'light')
  state.cache.claimUnseenLights(ids)
  ids.seal()
  allocationCount = 0
  for (let i = 0; i < suns.length; i++)
    allocation(ids, suns[i], clipmaps[i].cacheEntry, clipmaps[i], undefined)
  for (let i = 0; i < locals.length; i++)
    allocation(ids, locals[i], setups[i].cacheEntry, undefined, setups[i])
  if (allocationScratch.length !== allocationCount) allocationScratch.length = allocationCount
  lightIds.ids = ids
  return lightIds
}

/** The casting lights' maps set up, the distant ones the plan draws given their turns
 *  (`giveDistantTurns`), and their ids claimed: the allocator, and where each landed. */
export function allocateFrameLights(
  state: PagedShadowFrameState,
  casting: readonly PagedShadowFrameLight[],
  camera: PagedShadowCameraInput,
  viewport: PagedShadowViewport,
) {
  setupDirectionalLights(state, casting, camera, viewport)
  setupLocalLights(state, casting, camera, viewport)
  const { shadows, sceneFrame } = state.maps
  const turns = shadows.shadowMaxDistantUpdatePerFrame
  giveDistantTurns(state.cache, setups, turns, sceneFrame, camera.viewId ?? '')
  return allocateLightIds(state)
}
