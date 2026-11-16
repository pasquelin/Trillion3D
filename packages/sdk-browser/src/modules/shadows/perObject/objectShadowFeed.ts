import { length3 } from '../../../../../math/src/vector/vector.ts'
import { boxTransform } from '../../../../../math/src/geometry/box.ts'
import { readShadowSetting } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { shadowResolutionScaleOf } from '../../../../../sdk-core/src/scene/light/fields.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { ObjectShadowView } from './objectShadowSize.ts'
import type { Bounds, ObjectShadowLight } from './objectShadowSetup.ts'
import {
  objectShadowSubjects,
  type ObjectShadowLightRecord,
  type ObjectShadowSubject,
  type ObjectShadowTableInput,
} from './objectShadowSubjects.ts'
import {
  OBJECT_SHADOW_DEFAULTS,
  type ObjectShadowSettings,
} from '../../../lighting/shadows/perObject/translucentShadowRules.ts'
import { volumetricShadowsOn } from '../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import {
  objectShadowCastersOf,
  translucentCastersOf,
  translucentNodesOf,
  type TranslucentCaster,
} from '../../../lighting/shadows/perObject/translucentCasters.ts'
import type { Written } from '../../../frame/frameRecord.ts'

/**
 * THE FEED OF THE TRANSLUCENT OBJECT SHADOWS: what the scene tells the subjects' table (`objectShadowSubjects`) each image. The objects are
 * the roots whose blended surface asks its shadow (`transparentShadow`), whatever the maps, and, with the classic maps (`shadowVirtualEnable`
 * off) and the project switch on (`translucentObjectShadows`), the roots whose nodes cast a volumetric translucent shadow
 * (`castVolumetricTranslucentShadow`), as the reference has them; found again only when the roots, any node's switches or the blend items
 * moved (`translucentCastersOf`, the lighting's: the blends' table reads them whatever the shadows draw), their bounds read from their world
 * each image. The lights are the shadowed ones the shadow plan projects. A blended surface's shadow
 * is thus its opacity filtered into the light's mask, the same at every image, where a cutout by a noise of the map's pixel left a grain the
 * held image kept. Lengths are centimetres, the unit the table is written in. A scene with no such object costs a compare and holds nothing.
 * The records the table reads are held and refilled each image.
 */

const CM = 100

/** A primitive record and a light record the table reads, held and refilled. */
interface HeldPrimitive {
  id: number
  readonly bounds: {
    origin: [number, number, number]
    extent: [number, number, number]
    radius: number
    axes?: [Vec3, Vec3, Vec3]
  }
  hasTranslucent: boolean
  asked: boolean
}
interface HeldLight {
  id: number
  light: ObjectShadowLight
  castTranslucentShadows: boolean
  resolutionScale: number
  readonly directional: { kind: 'directional'; direction: [number, number, number] }
  readonly local: { kind: 'local'; position: [number, number, number]; radius: number }
}

interface Held {
  /** The records the table is filled from, the subjects it gives and the view it is sized for, refilled each image. */
  primitives: HeldPrimitive[]
  lights: HeldLight[]
  readonly subjects: ObjectShadowSubject[]
  readonly view: ObjectShadowView & {
    origin: [number, number, number]
    projectionScale: [number, number]
  }
  readonly found: ObjectShadowFound
  /** The settings of the image (`objectShadowSettingsOf`) and what the table reads, refilled each image. */
  readonly settings: Written<ObjectShadowSettings>
  readonly input: ObjectShadowTableInput
}
const held = new WeakMap<object, Held>()

/** The frame the gate was read at, by context: it is read once an image. */
const read = new WeakMap<object, { frame: number; on: boolean }>()

/** Whether the translucent object shadows are made: the volumetric ones' switch, or a blended surface that asks its shadow casting. The one
 *  gate of the whole feature, read once an image. */
export function objectShadowsOn(rt: WebgpuPagesRuntime) {
  const frame = rt.run.frame
  const memo = read.get(rt.context)
  if (memo?.frame === frame) return memo.on
  const volumetric = volumetricShadowsOn(rt)
  const on = volumetric || translucentCastersOf(rt, false).length > 0
  if (memo) {
    memo.frame = frame
    memo.on = on
  } else read.set(rt.context, { frame, on })
  return on
}

/** What a view's translucent object shadows are made of this image (`objectShadowSubjectsOf`): the
 *  subjects, the view they are sized for and the settings they were found under. */
export interface ObjectShadowFound {
  readonly subjects: ObjectShadowSubject[]
  readonly view: ObjectShadowView
  readonly settings: ObjectShadowSettings
}

/** The settings of the table: the defaults, the feature's gate and the device's largest texture, held by the runtime and refilled:
 *  read them before the next call. */
function objectShadowSettingsOf(
  rt: WebgpuPagesRuntime,
  maxTextureSide: number,
): ObjectShadowSettings {
  const { settings } = heldOf(rt)
  settings.projectEnabled = objectShadowsOn(rt)
  settings.maxResolution = readShadowSetting(rt, 'shadowMaxCsmResolution')
  settings.maxBufferSide = maxTextureSide
  return settings
}

/** The state of a runtime, made at its first use. */
function heldOf(rt: WebgpuPagesRuntime): Held {
  let h = held.get(rt)
  if (!h) {
    const subjects: ObjectShadowSubject[] = []
    const view = {
      origin: [0, 0, 0] as [number, number, number],
      screenScale: 0,
      projectionScale: [0, 0] as [number, number],
    }
    const settings = { ...OBJECT_SHADOW_DEFAULTS }
    held.set(
      rt,
      (h = {
        primitives: [],
        lights: [],
        subjects,
        view,
        found: { subjects, view, settings },
        settings,
        input: { settings, view },
      }),
    )
  }
  return h
}

/** The box of a caster's local box under its world, held. */
const worldBox = new Float64Array(6)

/** @internal The world bounds of a caster in centimetres into `into`: the box of its local box under its node's world, the sphere round it, and its
 *  local box turned with it (`Bounds.axes`), whose edges the shadow's frame follows. */
export function casterBounds(
  caster: TranslucentCaster,
  into: {
    origin: [number, number, number]
    extent: [number, number, number]
    radius: number
    axes?: [Vec3, Vec3, Vec3]
  },
): Bounds {
  const m = caster.node.matrixWorld.elements
  const box = caster.localBox
  boxTransform(worldBox, 0, box, 0, m)
  const axes = (into.axes ??= [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ])
  for (let a = 0; a < 3; a++) {
    into.origin[a] = ((worldBox[a]! + worldBox[3 + a]!) / 2) * CM
    into.extent[a] = ((worldBox[3 + a]! - worldBox[a]!) / 2) * CM
    // The local box's half side along its axis a, carried by the node's world (a column of the matrix).
    const half = ((box[3 + a]! - box[a]!) / 2) * CM
    for (let r = 0; r < 3; r++) axes[a]![r] = m[a * 4 + r]! * half
  }
  into.radius = length3(...into.extent)
  return into
}

/** @internal The view the shadows are sized for, from the image's camera: where it stands and how large a radius looks at a distance of one. */
export function objectShadowViewOf(
  cam: Pick<EngineCamera, 'world' | 'projection'>,
  viewport: readonly [number, number],
  into: {
    origin: [number, number, number]
    screenScale: number
    projectionScale: [number, number]
  } = { origin: [0, 0, 0], screenScale: 0, projectionScale: [0, 0] },
) {
  const sx = cam.projection[0]!
  const sy = cam.projection[5]!
  into.origin[0] = cam.world[12]! * CM
  into.origin[1] = cam.world[13]! * CM
  into.origin[2] = cam.world[14]! * CM
  into.screenScale = Math.max(0.5 * viewport[0] * sx, 0.5 * viewport[1] * sy)
  into.projectionScale[0] = sx
  into.projectionScale[1] = sy
  return into
}

const createHeldLight = (): HeldLight => ({
  id: 0,
  light: undefined as never,
  castTranslucentShadows: true,
  resolutionScale: 1,
  directional: { kind: 'directional', direction: [0, -1, 0] },
  local: { kind: 'local', position: [0, 0, 0], radius: 0 },
})

/** @internal One light the shadow plan projects, as the table reads it, into `into` where one is held. `mapId` is the light's id in the plan (`PagedShadowProjectionLight.mapId`). */
export function objectShadowLightRecord(
  light: SceneLight,
  mapId: number,
  into: HeldLight = createHeldLight(),
): ObjectShadowLightRecord {
  into.id = mapId
  into.castTranslucentShadows = light.castTranslucentShadows !== false
  into.resolutionScale = shadowResolutionScaleOf(light)
  if (light.kind === 'directional') {
    const d = light.direction ?? [0, -1, 0]
    into.directional.direction[0] = d[0]
    into.directional.direction[1] = d[1]
    into.directional.direction[2] = d[2]
    into.light = into.directional
  } else {
    const p = light.position!
    into.local.position[0] = p[0]! * CM
    into.local.position[1] = p[1]! * CM
    into.local.position[2] = p[2]! * CM
    into.local.radius = light.range! * CM
    into.light = into.local
  }
  return into
}

/** A light the plan projects: its scene record and its id in the plan. */
interface ProjectedLightInput {
  readonly light: SceneLight
  readonly mapId: number
}

/**
 * The translucent object shadows of a view for this image: none unless a caster casts (`objectShadowsOn`) and draws a translucent surface (the shadow of an object
 * outside the camera's view is kept, as it may be seen next image). The subjects, the view and the settings they were found under (`objectShadowSettingsOf`, read
 * once an image) are held and refilled by the next call: read them before it.
 */
export function objectShadowSubjectsOf(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  lights: readonly ProjectedLightInput[],
  maxTextureSide: number,
): ObjectShadowFound | undefined {
  if (!objectShadowsOn(rt) || !lights.length) return undefined
  const all = objectShadowCastersOf(rt)
  if (!all.length) return undefined
  const h = heldOf(rt)
  while (h.primitives.length < all.length)
    h.primitives.push({
      id: 0,
      bounds: { origin: [0, 0, 0], extent: [0, 0, 0], radius: 0 },
      hasTranslucent: false,
      asked: false,
    })
  h.primitives.length = all.length
  const translucent = translucentNodesOf(rt)
  for (let place = 0; place < all.length; place++) {
    const caster = all[place]!
    const primitive = h.primitives[place]!
    primitive.id = caster.rank
    casterBounds(caster, primitive.bounds)
    primitive.hasTranslucent = translucent.has(caster.node)
    primitive.asked = caster.asked
  }
  while (h.lights.length < lights.length) h.lights.push(createHeldLight())
  h.lights.length = lights.length
  for (let k = 0; k < lights.length; k++)
    objectShadowLightRecord(lights[k]!.light, lights[k]!.mapId, h.lights[k])
  objectShadowSettingsOf(rt, maxTextureSide)
  objectShadowViewOf(cam, rt.gpu.targetSize, h.view)
  objectShadowSubjects(h.input, h.lights, h.primitives, h.subjects)
  return h.subjects.length ? h.found : undefined
}
