import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { shadowOfLight } from '../../../../../../sdk-core/src/scene/light/lightShadow.ts'
import { VSM_CM_PER_UNIT } from '../constants.ts'
import { cascadeCount, type SunCascadeSettings, type Written } from '../../classic/cascadeSplits.ts'
import { viewCascadesOf } from '../../classic/classicView.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  DENSE_ENTRY_WORDS,
  DENSE_MAX_ENTRIES,
  nearInCentimetres,
  writeDenseEntries,
  type DenseLocal,
  type DenseSun,
} from '../../classic/denseEntries.ts'
import {
  atlasBudget,
  cascadeResolutionIn,
  planAtlas,
  type AtlasMap,
} from '../../classic/atlas/atlasPlan.ts'
import {
  capResolutionChanges,
  type HeldMips,
  type HeldWaits,
} from '../../classic/atlas/resolutionBudget.ts'
import type { VsmFramePlan } from '../frameSetup.ts'
import { vsmLocalShadowResolution, type VsmGateView } from '../localGate.ts'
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

/** The maps a classic sun's entry holds past its clipmap's levels: one for each cascade its light and the view give it (`vsmClipmapCascadeMap`); none in a virtual frame or an orthographic view, which draws no cascade. */
export const cascadeMapCount = (light: SceneLight, shadows: ShadowValues, perspective: boolean) =>
  shadows.shadowVirtualEnable || !perspective
    ? 0
    : cascadeCount(sunCascadesOf(light), viewCascadesOf(shadows, 0))

const suns: DenseSun[] = []
const locals: DenseLocal[] = []
const tiles = new Map<number, AtlasMap>()
/** The mip each runtime's local lights drew in last frame (`capResolutionChanges`). */
const heldMips = new WeakMap<
  object,
  { mips: HeldMips; waits: HeldWaits; frame: number; resolved: Map<string | number, number> }
>()
const forward = [0, 0, 0]
/** The view the local lights' gate reads, aimed at each frame's camera. */
const gateView: VsmGateView = frameRecord({ projection: [], eye: [], width: 0, height: 0 })

/** The suns and the local lights of the plan's lanes, into `suns` and `locals`: a sun by the cascades its light names, a local light by the resolution its view asks. */
function collectDenseLanes(
  store: NonNullable<WebgpuPagesRuntime['lights']>['store'],
  cam: EngineCamera,
  plan: VsmFramePlan,
  shadows: ShadowValues,
  width: number,
  height: number,
) {
  suns.length = 0
  locals.length = 0
  gateView.projection = cam.projection
  gateView.eye = cam.eye
  gateView.width = width
  gateView.height = height
  for (const lane of plan.projected) {
    if (lane.firstPerson) continue
    const clipmap = lane.clipmap
    const light = store.light(lane.id)
    if (clipmap) {
      suns.push({
        firstId: lane.firstId,
        firstLevel: clipmap.firstLevel,
        levelCount: clipmap.levels.length,
        settings: light && sunCascadesOf(light),
        user: light && { bias: light.shadowBias, slope: light.shadowSlopeBias },
      })
      continue
    }
    if (!light || !light.position || !light.range) continue
    locals.push({
      key: lane.id,
      spot: light.kind === 'spot',
      firstId: lane.firstId,
      mapCount: lane.count,
      resolution: vsmLocalShadowResolution(light, gateView, shadows),
      noDynamic: !shadows.shadowCachedCastFromMovable,
      user: { bias: light.shadowBias, slope: light.shadowSlopeBias },
    })
  }
}

/**
 * THE CLASSIC SHADOW MAPS OF A FRAME (`shadowVirtualEnable` off): the entries of the pages every light draws (`denseEntries.ts`), which the marking asks for in place of the pages
 * the pixels of the view mark, and the atlas tiles they are drawn in (`atlasPlan.ts`), at most `maxTextureSide` texels a side. Rewritten in place each frame; undefined while the virtual
 * shadow maps are on, so that such a frame makes nothing of this.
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
  let held = heldMips.get(rt)
  if (!held)
    heldMips.set(rt, (held = { mips: new Map(), waits: new Map(), frame: -1, resolved: new Map() }))
  // The cap advances the held mips and waits once a frame: a second call of the frame takes what the first resolved.
  if (held.frame === rt.run.frame) {
    for (const light of locals) light.resolution = held.resolved.get(light.key) ?? light.resolution
  } else {
    capResolutionChanges(
      locals,
      held.mips,
      shadows.shadowMaxPointCacheUpdatesPerFrame,
      shadows.shadowMaxSpotCacheUpdatesPerFrame,
      held.waits,
    )
    held.frame = rt.run.frame
    held.resolved.clear()
    for (const light of locals) held.resolved.set(light.key, light.resolution)
  }
  tiles.clear()
  const budget = atlasBudget(
    maxTextureSide,
    shadows.shadowWholeSceneCacheMb,
    shadows.shadowCacheWholeScene,
  )
  // The camera looks down its world matrix's −Z.
  forward[0] = -cam.world[8]!
  forward[1] = -cam.world[9]!
  forward[2] = -cam.world[10]!
  const count = writeDenseEntries(
    words,
    floats,
    suns,
    locals,
    {
      perspective: cam.perspective > 0.5,
      forward,
      tanX: 1 / cam.projection[0]!,
      tanY: 1 / cam.projection[5]!,
    },
    viewCascadesOf(shadows, nearInCentimetres(cam.near)),
    shadows,
    tiles,
    cascadeResolutionIn(shadows.shadowMaxCsmResolution, budget.side),
  )
  const atlas = planAtlas([...tiles.values()], plan.projectionCount, budget.side, budget.pages)
  return { words, count, atlas }
}
