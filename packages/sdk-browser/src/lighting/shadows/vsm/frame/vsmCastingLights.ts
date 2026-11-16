// The lights a frame shadows, read from the light store as the plan and the funding see them: which
// cast, which take a map from the view, and a sun's cascades — what the frame's plan, the GPU
// memory plan and the strands read whatever the maps draw. No pass.
import { FRUSTUM_PLANE_VALUES } from '../../../../../../math/src/geometry/frustum/frustum.ts'
import { settingsRevision } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  sunCascades,
  type SunCascades,
} from '../../../../../../sdk-core/src/contracts/sunCascades.ts'
import {
  LIGHT_SETTINGS,
  type SceneLight,
} from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { shadowOfLight } from '../../../../../../sdk-core/src/scene/light/lightShadow.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { createViewFingerprint } from '../../../../frame/view/viewFingerprint.ts'
import { hasDistanceFields } from '../../../distanceField/frame.ts'
import { lightDrawViewOf, type LightDrawView } from '../../../lightDrawRange.ts'
import type { VsmFrameLight } from '../../../../modules/shadows/engine.ts'
import { vsmLocalShadowGate, type VsmGateView } from '../localGate.ts'
import { vsmSunLevels } from '../mapSettings.ts'
import { vsmLightSeen, vsmSeenPlanes } from '../seenLights.ts'
import { planMapSettings } from './vsmMapSettings.ts'
import { castsIntoMaps } from './vsmCasters.ts'
import { shadowsOn } from './vsmGates.ts'

/** What a light that is no sun has of cascades: none. */
const NO_CASCADES: SunCascades = Object.freeze({ edge: 0 })

/** The sine of the angular radius of the sun `light` (`VsmProjectionLight.sourceRadius`): its own disk's, else the engine's
 *  published one; 0 for a sun of no disk. What the projection's record and the funding's penumbra read alike. */
export function sunSourceRadius(light: SceneLight) {
  // Each branch written apart: the light's angle merged with the setting was boxed.
  if (light.angularRadius === undefined) return Math.sin(LIGHT_SETTINGS.sunAngularRadius)
  return Math.sin(light.angularRadius)
}

/**
 * @internal The cascades of the sun `light` seen from a view whose near plane is `near`, under the view's
 * settings `shadows` (`sunCascades`): the edge of its near cascade — 0, none, when the culling is
 * off, the light has no near level or it is not a sun. The shadow maps take every cluster caster, whatever its distance: the
 * far-shadow test reaches the subjects gathered on the CPU alone, none of which is a cluster.
 */
export const sunCascadesOf = (
  rt: Pick<WebgpuPagesRuntime, 'context' | 'layout' | 'distanceFields'>,
  light: SceneLight,
  near: number,
  shadows: ShadowValues,
) =>
  light.kind === 'directional'
    ? sunCascades(shadowOfLight(light), near, shadows, hasDistanceFields(rt))
    : NO_CASCADES

const seenPlanes = new Float64Array(FRUSTUM_PLANE_VALUES)
/** The view the local lights' shadow gate reads (`vsmLocalShadowGate`), rewritten by each call. */
const gateView: VsmGateView = frameRecord({ projection: [], eye: [], width: 0, height: 0 })

/** What a frame's lights are read from besides the view: the store's revision, the shadow settings' revision, the settings read
 *  (`planMapSettings`: the session's, or those a set held for a move keeps) and whether the scene has distance fields. */
type ReadKey = { epoch: number; settings: number; read: ShadowValues | undefined; fields: boolean }
/** What a frame's lights were last read from, by list: the key and the view; the same asks the same lights again. */
type LightsRead = {
  key: ReadKey
  seen: ReturnType<typeof createViewFingerprint> | undefined
}
const lightsRead = new WeakMap<object, LightsRead>()
/** The key the current call asks, rewritten by each; the settings it names let go at a session's close. */
const asked: ReadKey = frameRecord({ epoch: 0, settings: 0, read: undefined, fields: false })

/** Whether the lights last read (`read`) are those the key `asked` and the view ask for now. */
function readStands(
  read: LightsRead | undefined,
  cam: EngineCamera | undefined,
  size: readonly number[],
) {
  if (
    !read ||
    read.key.epoch !== asked.epoch ||
    read.key.settings !== asked.settings ||
    read.key.read !== asked.read ||
    read.key.fields !== asked.fields
  )
    return false
  return cam ? !!read.seen?.same(cam, size[0], size[1]) : !read.seen
}

/** Holds what `lights` were read from (`readStands`), in `read` or in a record made for them. */
function keepRead(
  lights: VsmFrameLight[],
  read: LightsRead | undefined,
  cam: EngineCamera | undefined,
  size: readonly number[],
) {
  const kept = read ?? { key: { ...asked }, seen: undefined }
  Object.assign(kept.key, asked)
  if (cam) (kept.seen ??= createViewFingerprint()).keep(cam, size[0], size[1])
  else kept.seen = undefined
  if (!read) lightsRead.set(lights, kept)
}

/** Points the local lights' gate at the view `cam` of a picture of `size` pixels. */
function aimGate(cam: EngineCamera, size: readonly number[]) {
  gateView.projection = cam.projection
  gateView.eye = cam.eye
  gateView.width = size[0]
  gateView.height = size[1]
}

/** Whether `light`, which casts, takes a map this frame: seen from a
 *  view (`planes`), it is in reach of it and passes the local lights' gates (`gateView`); before any
 *  view, a sun alone does. */
const takesMap = (
  light: SceneLight,
  slot: number,
  planes: Float64Array | undefined,
  draw: LightDrawView | undefined,
  shadows: ShadowValues,
) =>
  planes
    ? vsmLightSeen(light, slot, planes, draw) && vsmLocalShadowGate(light, gateView, shadows)
    : light.kind === 'directional'

/** The light store as the frame plan reads it, into `lights`: every declared light, at its slot.
 *  Seen from `cam` — the plan's, else the last image's —, a local light no lit point of the frame
 *  is in reach of, or whose shadow the local lights' gates take away (`vsmLocalShadowGate`), is
 *  not `visible` (`vsmLightSeen`): it costs no map, no page, no projection and no
 *  room in the tables or the mask, and its cache waits unreferenced. Before any image no local
 *  light is seen yet: the first plan grows the set for those its camera sees. A light that casts
 *  no shadow is none of that: the gate and the cascades are asked of the lights that cast alone. */
export function frameLights(
  rt: WebgpuPagesRuntime,
  which: 'plan' | 'reserve',
  cam = rt.run.lastCamera ? rt.run.gate.cam : undefined,
) {
  const lights = (rt.lights.vsmLights ??= { plan: [], reserve: [] })[which]
  const { store } = rt.lights,
    size = rt.gpu.targetSize
  // The settings the frame's maps are planned with: a set held for a move reads its own.
  const { shadows } = planMapSettings(rt)
  // The reading is of the store, the settings, the view and the scene's fields alone: none moved,
  // the entries stand as they were.
  asked.epoch = store.epoch
  asked.settings = settingsRevision(rt.context)
  asked.read = shadows
  asked.fields = hasDistanceFields(rt)
  const read = lightsRead.get(lights)
  if (readStands(read, cam, size)) return lights
  const planes = cam && vsmSeenPlanes(seenPlanes, cam.view, cam.projection, size[0], size[1])
  // A perspective view leaves out the lights too small on its screen or past their draw distance.
  const draw = cam ? lightDrawViewOf(cam, store, shadows) : undefined
  if (cam) aimGate(cam, size)
  let count = 0
  for (let slot = 0; slot < store.count; slot++) {
    const light = store.light(store.ids[slot])
    if (!light) continue
    const entry = (lights[count++] ??= { light, visible: true })
    entry.light = light
    const casts = light.castsShadow
    entry.visible = casts && takesMap(light, slot, planes, draw, shadows)
    // The reserve sizes the set only: it takes no cascades.
    if (which === 'plan' && casts) {
      entry.cascades = sunCascadesOf(rt, light, cam?.near ?? 0, shadows)
    }
    entry.sunLevels = vsmSunLevels(shadows)
  }
  lights.length = count
  keepRead(lights, read, cam, size)
  return lights
}

/** Lights the store holds that cast: none while it is unlit, no light takes a shadow (`taking`,
 *  the frame's gate `shadowsOn` unless the caller reads another) or nothing casts into the maps
 *  (`castsIntoMaps`), no set made for them then. */
export function castingLights(rt: WebgpuPagesRuntime, taking = shadowsOn(rt)) {
  const { store } = rt.lights
  let count = 0
  if (!store.unlit && taking && castsIntoMaps(rt))
    for (let slot = 0; slot < store.count; slot++)
      if (store.light(store.ids[slot])?.castsShadow) count++
  return count
}
