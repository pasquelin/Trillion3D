import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { rootWorldBox } from '../../../../geometry/selection/rootWorld.ts'
import { shadowRootAt, shadowRootCount } from '../../../../lighting/shadows/casters/shadowRoots.ts'
import {
  MOBILITY_OFTEN_MOVING,
  MOBILITY_SHADOWLESS,
} from '../../../../lighting/shadows/mobilityBits.ts'
import {
  CascadeSphere,
  cascadeCount,
  cascadeSphereAt,
  createCascadeRange,
  createViewCascades,
} from '../../../../lighting/shadows/classic/cascadeSplits.ts'
import { viewCascadesAt } from '../../../../lighting/shadows/classic/classicView.ts'
import { sunLevelIndexOf } from '../../classic/denseLevels.ts'
import {
  noteCascadeLevel,
  planCascadeCaches,
  type CascadeNow,
  type CascadeRecord,
  type CascadeRoots,
} from '../../classic/atlas/csmCache.ts'
import { classicCascadeResolution } from '../../classic/atlas/atlasBudget.ts'
import { PAGED_SHADOW_UNIT_PER_CM } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { pagedShadowClipmapCascadeMap } from '../clipmap.ts'
import { pagedShadowClipmapConfig } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import type { PagedShadowLightCache } from '../lightCache.ts'
import type { PagedShadowFramePlan } from '../frameSetup.ts'
import { createSunCascades, sunCascadesOf } from './classicSunCascades.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** The cascade records of each sun's cache entry. */
const held = new WeakMap<PagedShadowLightCache, CascadeRecord[]>()
/** The clipmap level each cascade's map was last made from, by sun entry (`noteCascadeLevel`). */
const levelsHeld = new WeakMap<PagedShadowLightCache, number[]>()
/** The cascades of the sun being planned: objects kept from frame to frame and written in place, the first of them current. */
type CascadeSlot = { -readonly [K in keyof CascadeNow]: CascadeNow[K] } & {
  centre: [number, number, number]
}
const nowPool: CascadeSlot[] = []
const rootsHeld = new WeakMap<WebgpuPagesRuntime, CascadeRoots>()

/** The static casters of the layout: placements that cast shadows and are not often moving, with a world box. Read live, so one object serves every frame of a runtime. */
const rootsOf = (rt: WebgpuPagesRuntime): CascadeRoots => rootsHeld.get(rt) ?? makeRoots(rt)

/** Apart from `rootsOf`, so its getters' context over `rt` is made once per runtime, not at each frame's read of the held one. */
const makeRoots = (rt: WebgpuPagesRuntime): CascadeRoots => {
  const roots: CascadeRoots = {
    get count() {
      return shadowRootCount(rt)
    },
    objectAt: (rank) => rt.layout.selectionRoots[rank]!,
    staticBox(rank) {
      const root = shadowRootAt(rt, rank)
      if (!root || rt.lights.mobility.words[rank]! & (MOBILITY_OFTEN_MOVING | MOBILITY_SHADOWLESS))
        return undefined
      return rootWorldBox(root)
    },
  }
  rootsHeld.set(rt, roots)
  return roots
}

/** What `applyCascades` works a frame with, written at each frame: the cache settings, the view's cascades, its tangents and axis, a sun's
 *  cascade settings, a cascade's sphere and range, and the light's frame. */
const cacheSettings = { enabled: true, overlapAreaThrottle: 0, maxExtraStaticSubjects: 0 }
const view = createViewCascades()
const tan = { tanX: 0, tanY: 0 }
const forward = new Float64Array(3)
const sunCascades = createSunCascades()
const sphere = new CascadeSphere()
const range = createCascadeRange()
const lightFrame: { direction: readonly [number, number, number]; rotation: ArrayLike<number> } =
  frameRecord({ direction: [0, 0, 0], rotation: [] })

/**
 * THE CLASSIC CASCADES' MAPS AND THEIR CACHE (`shadowVirtualEnable` off): each cascade of a sun is a shadow map of its own, one past the sun's clipmap levels (`pagedShadowClipmapCascadeMap`),
 * made over the geometry of the level its sphere's texels fit and keeping its own pages and cache state. With `shadowCascadeCaching`, the mode the cache takes for each cascade this frame
 * (`planCascadeCaches`) and the cascades whose pages are not carried from the frame before (the cascade's cache is drawn again). Run once for a kept plan, before its next-map data goes up.
 * What it works with is held and written in place, the doubles handed in records: a frame makes nothing.
 */
export function applyCascades(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  plan: PagedShadowFramePlan,
  shadows: ShadowValues,
  maxTextureSide: number,
) {
  if (shadows.shadowVirtualEnable || cam.perspective <= 0.5) return
  const store = rt.lights?.store
  if (!store) return
  cacheSettings.overlapAreaThrottle = shadows.shadowCascadeScrollOverlapLimit
  cacheSettings.maxExtraStaticSubjects = shadows.shadowMaxCsmScrollingStaticSubjects
  viewCascadesAt(shadows, cam, view)
  const wpoInvalidates = pagedShadowClipmapConfig(shadows).wpoInvalidatesOnScale
  const cascadeResolution = classicCascadeResolution(shadows, maxTextureSide)
  tan.tanX = 1 / cam.projection[0]!
  tan.tanY = 1 / cam.projection[5]!
  forward[0] = -cam.world[8]!
  forward[1] = -cam.world[9]!
  forward[2] = -cam.world[10]!
  const lanes = plan.projected
  for (let i = 0; i < lanes.length; i++) {
    const lane = lanes[i]!
    const { clipmap } = lane
    const light = clipmap && !lane.firstPerson ? store.light(lane.id) : undefined
    if (!clipmap || !light) continue
    const sun = sunCascadesOf(light, sunCascades)
    const first = clipmap.levels.length
    const n = Math.min(cascadeCount(sun, view), lane.entry.mapCaches.length - first) | 0
    let levels = levelsHeld.get(lane.entry)
    if (!levels) levelsHeld.set(lane.entry, (levels = []))
    for (let k = 0; k < n; k++) {
      cascadeSphereAt(sun, view, k, tan, sphere, range)
      const along = sphere.depth * PAGED_SHADOW_UNIT_PER_CM
      const now = (nowPool[k] ??= { centre: [0, 0, 0], radius: 0, levelChanged: false })
      now.centre[0] = cam.eye[0]! + forward[0]! * along
      now.centre[1] = cam.eye[1]! + forward[1]! * along
      now.centre[2] = cam.eye[2]! + forward[2]! * along
      now.radius = sphere.radius * PAGED_SHADOW_UNIT_PER_CM
      const level = sunLevelIndexOf(sphere, cascadeResolution, clipmap.firstLevel, first)
      now.levelChanged = noteCascadeLevel(levels, k, level)
      const map = pagedShadowClipmapCascadeMap(clipmap, level, first + k, wpoInvalidates)
      if (now.levelChanged) map.dropPages()
    }
    // A slot past the cascades planned holds no level: it is noted anew when a cascade takes it again.
    if (levels.length !== n) levels.length = n
    if (!shadows.shadowCascadeCaching) continue
    let records = held.get(lane.entry)
    if (!records) held.set(lane.entry, (records = []))
    lightFrame.direction = clipmap.lightDirection
    lightFrame.rotation = clipmap.lightViewRotation
    const drops = planCascadeCaches(cacheSettings, records, nowPool, lightFrame, rootsOf(rt), n)
    for (let d = 0; d < drops.count; d++) lane.entry.mapCaches[first + drops.ranks[d]!]?.dropPages()
  }
}
