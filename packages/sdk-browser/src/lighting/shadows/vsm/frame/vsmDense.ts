import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { shadowOfLight } from '../../../../../../sdk-core/src/scene/light/lightShadow.ts'
import { DEFAULT_SHADOW_BIAS } from '../../../../../../sdk-core/src/scene/light/fields.ts'
import { VSM_CM_PER_UNIT } from '../constants.ts'
import {
  cascadeCount,
  type SunCascadeSettings,
  type ViewCascadeSettings,
  type Written,
} from '../../classic/cascadeSplits.ts'
import { viewCascadesAt, viewCascadesOf } from '../../classic/classicView.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  DENSE_ENTRY_WORDS,
  DENSE_MAX_ENTRIES,
  createDenseTiles,
  writeDenseEntries,
  type DenseCamera,
  type DenseLocal,
  type DenseSun,
  type DenseTiles,
} from '../../classic/denseEntries.ts'
import {
  atlasBudget,
  cascadeResolutionIn,
  createAtlasPlan,
  planAtlasIn,
  type AtlasLimits,
  type AtlasPlan,
  type HeldAtlasPlan,
} from '../../classic/atlas/atlasPlan.ts'
import type { UserBias } from '../../classic/atlas/drawBias.ts'
import {
  capResolutionChanges,
  type HeldMips,
  type HeldWaits,
} from '../../classic/atlas/resolutionBudget.ts'
import type { VsmFramePlan } from '../frameSetup.ts'
import { writeLocalShadowResolution, type VsmGateView } from '../localGate.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

const data = new ArrayBuffer(DENSE_MAX_ENTRIES * DENSE_ENTRY_WORDS * 4)
const words = new Uint32Array(data)
const floats = new Float32Array(data)
/** Cascade settings to write a sun's into (`sunCascadesOf`). */
export const createSunCascades = (): Written<SunCascadeSettings> => ({
  cascades: 0,
  exponent: 0,
  transitionFraction: 0,
  distance: 0,
  fadeoutFraction: 0,
  fieldDistance: 0,
})

/** A sun's cascade settings: its own near levels (`shadowOfLight`, each its default where the
 *  record names none), its distance in centimetres, the share it fades out over and its distance-field cascade's end,
 *  written into `into`. */
export function sunCascadesOf(
  light: SceneLight,
  into: Written<SunCascadeSettings> = createSunCascades(),
): SunCascadeSettings {
  const own = shadowOfLight(light)
  into.cascades = own.shadowCascades
  into.exponent = own.shadowCascadeExponent
  into.transitionFraction = own.shadowCascadeTransition
  into.distance = own.shadowDistance * VSM_CM_PER_UNIT
  into.fadeoutFraction = own.shadowDistanceFadeoutFraction
  into.fieldDistance = own.distanceFieldShadows
    ? own.distanceFieldShadowDistance * VSM_CM_PER_UNIT
    : 0
  return into
}

/** The cascade settings and the view `cascadeMapCount` counts with, written at each call. */
const countedSun = createSunCascades()
const countedView: Written<ViewCascadeSettings> = {
  distanceScale: 0,
  maxCascades: 0,
  transitionScale: 0,
  near: 0,
}

/** The maps a classic sun's entry holds past its clipmap's levels: one for each cascade its light and the view give it (`vsmClipmapCascadeMap`); none in a virtual frame or an
 *  orthographic view, which draws no cascade. Counted into held records, with nothing made. */
export const cascadeMapCount = (light: SceneLight, shadows: ShadowValues, perspective: boolean) =>
  shadows.shadowVirtualEnable || !perspective
    ? 0
    : cascadeCount(sunCascadesOf(light, countedSun), viewCascadesOf(shadows, 0, countedView))

const suns: DenseSun[] = []
const locals: DenseLocal[] = []
/** A sun's record of `suns`, held from frame to frame with the cascade settings and the bias it carries while its light is found. */
interface HeldDenseSun {
  readonly sun: Written<DenseSun>
  readonly settings: Written<SunCascadeSettings>
  readonly user: Written<UserBias>
}
/** A local light's record of `locals`, held from frame to frame with the bias it carries. */
interface HeldDenseLocal {
  readonly local: Written<DenseLocal>
  readonly user: Written<UserBias>
}
/** The records of `suns` and `locals` by their rank, written again at each frame. */
const sunRecords: HeldDenseSun[] = frameRecord([])
const localRecords: HeldDenseLocal[] = frameRecord([])

/**
 * What each runtime's classic frame holds from frame to frame: the mip each local light drew in last frame and how long it waited (`capResolutionChanges`), the frame the cap last
 * ran for and the resolution it gave each light (`keys`, `resolutions`, of the rank of `locals`) for a second call of that frame, the atlas's tiles and the plan made of them
 * (`planAtlas`, made again only once they change), and the record `denseOf` hands out.
 */
interface DenseHeld {
  readonly mips: HeldMips
  readonly waits: HeldWaits
  frame: number
  readonly keys: (string | number)[]
  readonly resolutions: number[]
  readonly tiles: DenseTiles
  readonly plan: HeldAtlasPlan
  readonly dense: { readonly words: Uint32Array<ArrayBuffer>; count: number; atlas: AtlasPlan }
}
const denseHeld = new WeakMap<object, DenseHeld>()

const forward = [0, 0, 0]
/** The view the local lights' gate reads, aimed at each frame's camera. */
const gateView: VsmGateView = frameRecord({ projection: [], eye: [], width: 0, height: 0 })
/** The view's axes, the cascades' view settings and the atlases' size, written again at each frame. */
const camera: Written<DenseCamera> = { perspective: false, forward, tanX: 0, tanY: 0 }
const viewCascades: Written<ViewCascadeSettings> = {
  distanceScale: 0,
  maxCascades: 0,
  transitionScale: 0,
  near: 0,
}
const budget: Written<AtlasLimits> = { side: 0, pages: 0 }
/** What `budget` was made from (`atlasBudget`), made again only once one moves: the device's side, the memory and whether the static depths are kept. */
const budgetAsked = { side: -1, megabytes: -1, cached: false }

/** The suns and the local lights of the plan's lanes, into `suns` and `locals`: a sun by the cascades its light names, a local light by the resolution its view asks. Their
 *  records are held (`sunRecords`, `localRecords`). */
function collectDenseLanes(
  store: NonNullable<WebgpuPagesRuntime['lights']>['store'],
  cam: EngineCamera,
  plan: VsmFramePlan,
  shadows: ShadowValues,
  width: number,
  height: number,
) {
  let sunCount = 0
  let localCount = 0
  gateView.projection = cam.projection
  gateView.eye = cam.eye
  gateView.width = width
  gateView.height = height
  const lanes = plan.projected
  for (let i = 0; i < lanes.length; i++) {
    const lane = lanes[i]!
    if (lane.firstPerson) continue
    const light = store.light(lane.id)
    if (lane.clipmap) {
      suns[sunCount] = writeSunLane(sunCount, lane, lane.clipmap, light)
      sunCount++
    } else if (light && light.position && light.range) {
      locals[localCount] = writeLocalLane(localCount, lane, light, shadows)
      localCount++
    }
  }
  if (suns.length !== sunCount) suns.length = sunCount
  if (locals.length !== localCount) locals.length = localCount
}

type Lane = VsmFramePlan['projected'][number]

/** The sun of `lane` written into its held record of rank `at` (`sunRecords`): its first map, its levels, the cascades and the bias
 *  factors its `light` names. */
function writeSunLane(
  at: number,
  lane: Lane,
  clipmap: NonNullable<Lane['clipmap']>,
  light: SceneLight | undefined,
) {
  const held = (sunRecords[at] ??= {
    sun: { firstId: 0, firstLevel: 0, levelCount: 0, settings: undefined, user: undefined },
    settings: createSunCascades(),
    user: { bias: DEFAULT_SHADOW_BIAS, slope: DEFAULT_SHADOW_BIAS },
  })
  const { sun, user } = held
  sun.firstId = lane.firstId
  sun.firstLevel = clipmap.firstLevel
  sun.levelCount = clipmap.levels.length
  sun.settings = light && sunCascadesOf(light, held.settings)
  // A factor the light names none of is the default it is drawn with: the record holds numbers alone, written in place.
  user.bias = light?.shadowBias ?? DEFAULT_SHADOW_BIAS
  user.slope = light?.shadowSlopeBias ?? DEFAULT_SHADOW_BIAS
  sun.user = light && user
  return sun
}

/** The local light of `lane` written into its held record of rank `at` (`localRecords`): its maps, the resolution its view asks
 *  (`writeLocalShadowResolution`) and the bias factors `light` names. */
function writeLocalLane(at: number, lane: Lane, light: SceneLight, shadows: ShadowValues) {
  const held = (localRecords[at] ??= {
    local: {
      key: '',
      spot: false,
      firstId: 0,
      mapCount: 0,
      resolution: 0,
      noDynamic: false,
      user: undefined,
    },
    user: { bias: DEFAULT_SHADOW_BIAS, slope: DEFAULT_SHADOW_BIAS },
  })
  const { local, user } = held
  local.key = lane.id
  local.spot = light.kind === 'spot'
  local.firstId = lane.firstId
  local.mapCount = lane.count
  writeLocalShadowResolution(light, gateView, shadows, local)
  local.noDynamic = !shadows.shadowCachedCastFromMovable
  user.bias = light.shadowBias ?? DEFAULT_SHADOW_BIAS
  user.slope = light.shadowSlopeBias ?? DEFAULT_SHADOW_BIAS
  local.user = user
  return local
}

/** The local lights' resolutions capped (`capResolutionChanges`), which advances the held mips and waits once a frame `frame`: a second
 *  call of the frame takes what the first resolved. */
function capLocals(held: DenseHeld, frame: number, shadows: ShadowValues) {
  if (held.frame === frame) {
    for (let i = 0; i < locals.length; i++) {
      const light = locals[i]!
      light.resolution = resolvedOf(held, light.key, i) ?? light.resolution
    }
    return
  }
  capResolutionChanges(
    locals,
    held.mips,
    shadows.shadowMaxPointCacheUpdatesPerFrame,
    shadows.shadowMaxSpotCacheUpdatesPerFrame,
    held.waits,
  )
  held.frame = frame
  for (let i = 0; i < locals.length; i++) {
    held.keys[i] = locals[i]!.key
    held.resolutions[i] = locals[i]!.resolution
  }
  if (held.keys.length !== locals.length) held.keys.length = held.resolutions.length = locals.length
}

/** The resolution the frame's cap gave the light `key` of rank `at` of `locals`, looked up by its key where the ranks moved; none where the cap did not see it. */
function resolvedOf(held: DenseHeld, key: string | number, at: number) {
  const rank = held.keys[at] === key ? at : held.keys.indexOf(key)
  return rank < 0 ? undefined : held.resolutions[rank]
}

/** The runtime's held record (`DenseHeld`), made at its first classic frame. */
function denseHeldOf(rt: WebgpuPagesRuntime) {
  let held = denseHeld.get(rt)
  if (held) return held
  const plan = createAtlasPlan()
  held = {
    mips: new Map(),
    waits: new Map(),
    frame: -1,
    keys: [],
    resolutions: [],
    tiles: createDenseTiles(),
    plan,
    dense: { words, count: 0, atlas: plan },
  }
  denseHeld.set(rt, held)
  return held
}

/**
 * THE CLASSIC SHADOW MAPS OF A FRAME (`shadowVirtualEnable` off): the entries of the pages every light draws (`denseEntries.ts`), which the marking asks for in place of the pages
 * the pixels of the view mark, and the atlas tiles they are drawn in (`atlasPlan.ts`), at most `maxTextureSide` texels a side. The runtime's own record, rewritten in place each
 * frame, its plan made again only once the tiles or the atlases' size change; undefined while the virtual shadow maps are on, so that such a frame makes nothing of this.
 */
export function denseOf(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  plan: VsmFramePlan,
  shadows: ShadowValues,
  width: number,
  height: number,
  maxTextureSide: number,
) {
  if (shadows.shadowVirtualEnable) return undefined
  const store = rt.lights?.store
  if (!store) return undefined
  collectDenseLanes(store, cam, plan, shadows, width, height)
  const held = denseHeldOf(rt)
  capLocals(held, rt.run.frame, shadows)
  if (
    budgetAsked.side !== maxTextureSide ||
    budgetAsked.megabytes !== shadows.shadowWholeSceneCacheMb ||
    budgetAsked.cached !== shadows.shadowCacheWholeScene
  ) {
    budgetAsked.side = maxTextureSide
    budgetAsked.megabytes = shadows.shadowWholeSceneCacheMb
    budgetAsked.cached = shadows.shadowCacheWholeScene
    atlasBudget(maxTextureSide, budgetAsked.megabytes, budgetAsked.cached, budget)
  }
  // The camera looks down its world matrix's −Z.
  forward[0] = -cam.world[8]!
  forward[1] = -cam.world[9]!
  forward[2] = -cam.world[10]!
  camera.perspective = cam.perspective > 0.5
  camera.tanX = 1 / cam.projection[0]!
  camera.tanY = 1 / cam.projection[5]!
  const { tiles, dense } = held
  dense.count = writeDenseEntries(
    words,
    floats,
    suns,
    locals,
    camera,
    viewCascadesAt(shadows, cam, viewCascades),
    shadows,
    tiles,
    cascadeResolutionIn(shadows.shadowMaxCsmResolution, budget.side),
  )
  dense.atlas = planAtlasIn(tiles.maps, tiles.count, plan.projectionCount, budget, held.plan)
  return dense
}
