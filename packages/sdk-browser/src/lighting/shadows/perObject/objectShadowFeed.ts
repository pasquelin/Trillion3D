import { length3 } from '../../../../../math/src/vector/vector.ts'
import { boxTransform } from '../../../../../math/src/geometry/box.ts'
import { readShadowSetting } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { offsetSwitchEdits } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { objectHoldsSwitches, switchesOfObject } from '../../../geometry/rows/page/offsetRow.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { shadowResolutionScaleOf } from '../../../../../sdk-core/src/scene/light/fields.ts'
import { rootSource } from '../../../placement/hidden.ts'
import { itemNode } from '../../../blend/items.ts'
import { holdRanks } from '../../../placement/ranks/rankMap.ts'
import { asksTransparentShadow } from '../../../materials/surface/transparentShadow.ts'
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
import { OBJECT_SHADOW_DEFAULTS, type ObjectShadowSettings } from './translucentShadowRules.ts'

/**
 * THE FEED OF THE TRANSLUCENT OBJECT SHADOWS: what the scene tells the subjects' table (`objectShadowSubjects`) each image. The objects are
 * the roots whose blended surface asks its shadow (`transparentShadow`), whatever the maps, and, with the classic maps (`shadowVirtualEnable`
 * off) and the project switch on (`translucentObjectShadows`), the roots whose nodes cast a volumetric translucent shadow
 * (`castVolumetricTranslucentShadow`), as the reference has them; found again only when the roots, any node's switches or the blend items
 * moved, their bounds read from their world each image. The lights are the shadowed ones the shadow plan projects. A blended surface's shadow
 * is thus its opacity filtered into the light's mask, the same at every image, where a cutout by a noise of the map's pixel left a grain the
 * held image kept. Lengths are centimetres, the unit the table is written in. A scene with no such object costs a compare and holds nothing.
 * The records the table reads are held and refilled each image.
 */

const CM = 100

/** A root that casts a translucent object shadow. */
export interface TranslucentCaster {
  /** The rank of the root in the cut. */
  readonly rank: number
  readonly node: Object3D
  /** The root's local box (min then max), in its node's space. */
  readonly localBox: ArrayLike<number>
  /** A blended surface of its node asks its shadow (`asksTransparentShadow`): it casts under any maps, the project switch off. */
  readonly asked: boolean
  /** Its node switches the volumetric translucent shadow on (`castVolumetricTranslucentShadow`): its other surfaces cast while those cast (`volumetricShadowsOn`). */
  readonly switched: boolean
}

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
  roots: unknown
  length: number
  switches: number
  /** The blend items the translucent nodes were read from: the list, its count and the class moves' parks and moves back (`retireRevision`). */
  blend: unknown
  items: number
  retires: number
  /** The volumetric shadows' switch the roots were walked under: with it off and no surface that asks, they are not walked. */
  volumetric: boolean
  /** The roots whose nodes switch the volumetric translucent shadow on and hold a box, scanned again only when the above moved. */
  candidates: TranslucentCaster[]
  /** The candidates that cast now (`castShadow`, `castsShadowMaps` read each call). */
  casters: TranslucentCaster[]
  /** The nodes that wear a translucent item, for the casters. */
  translucent: Set<Object3D>
  /** The nodes of those whose blended surface asks its shadow (`asksTransparentShadow`). */
  asking: Set<Object3D>
  /** The records the table is filled from, the subjects it gives and the view it is sized for, refilled each image. */
  primitives: HeldPrimitive[]
  lights: HeldLight[]
  readonly subjects: ObjectShadowSubject[]
  readonly view: ObjectShadowView & {
    origin: [number, number, number]
    projectionScale: [number, number]
  }
  readonly found: { subjects: ObjectShadowSubject[]; view: ObjectShadowView }
}
const held = new WeakMap<object, Held>()

/** The frame the gate was read at, by context: it is read once an image. */
const read = new WeakMap<object, { frame: number; on: boolean }>()

/** Whether the nodes that switch the volumetric translucent shadow on cast it: the project switch, with the classic maps alone. */
export const volumetricShadowsOn = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  !readShadowSetting(rt, 'shadowVirtualEnable') && readShadowSetting(rt, 'translucentObjectShadows')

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

/** The settings of the table: the defaults, the feature's gate and the device's largest texture. */
export function objectShadowSettingsOf(
  rt: WebgpuPagesRuntime,
  maxTextureSide: number,
): ObjectShadowSettings {
  return {
    ...OBJECT_SHADOW_DEFAULTS,
    projectEnabled: objectShadowsOn(rt),
    maxResolution: readShadowSetting(rt, 'shadowMaxCsmResolution'),
    maxBufferSide: maxTextureSide,
  }
}

/** Whether a candidate's node casts into the shadow maps now: the two flags it can be edited by any time, and, for a volumetric one, the
 *  switch that lets those cast (`volumetric`). */
const casts = (caster: TranslucentCaster, volumetric: boolean) =>
  (caster.asked || (caster.switched && volumetric)) &&
  caster.node.castShadow &&
  caster.node.castsShadowMaps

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
    held.set(
      rt,
      (h = {
        roots: undefined,
        length: -1,
        switches: -1,
        blend: undefined,
        items: -1,
        retires: -1,
        volumetric: false,
        candidates: [],
        casters: [],
        translucent: new Set(),
        asking: new Set(),
        primitives: [],
        lights: [],
        subjects,
        view,
        found: { subjects, view },
      }),
    )
    // The candidates name their roots by rank: a compaction of the ranks has them found again.
    const made = h
    holdRanks(rt.layout, 'objectShadowCasters', () => void (made.roots = undefined))
  }
  return h
}

/** The candidates of `roots` (`translucentCastersOf`) into `h`, found again: the roots whose
 *  blended item asks its shadow, or whose object switches the volumetric shadow on
 *  (`volumetric`) — none a class move retired, nor read off an item it retired: a node casts by
 *  the surface it wears, once. */
function findCandidates(
  h: ReturnType<typeof heldOf>,
  roots: WebgpuPagesRuntime['layout']['selectionRoots'],
  items: WebgpuPagesRuntime['blendState']['blendGpu'],
  volumetric: boolean,
) {
  h.candidates = []
  h.casters = []
  h.translucent.clear()
  h.asking.clear()
  for (const item of items) {
    const node = itemNode(item)
    if (!node || item.retired) continue
    h.translucent.add(node)
    if (asksTransparentShadow(item.surface)) h.asking.add(node)
  }
  // No surface asks and the volumetric shadows are off: no root can cast, none is walked.
  if (h.asking.size || volumetric)
    roots.forEach((root, rank) => {
      const node = rootSource(root)
      const box = root.localBox
      if (!node || !box || root.retired || !(box[3]! >= box[0]!)) return
      const asked = h.asking.has(node)
      const switched =
        objectHoldsSwitches(node) && switchesOfObject(node).castVolumetricTranslucentShadow
      if (asked || switched) h.candidates.push({ rank, node, localBox: box, asked, switched })
    })
}

/**
 * The casters of the cut: the roots whose blended surface asks its shadow or whose nodes switch the volumetric translucent shadow on,
 * found again when the roots (the list, its count, a compaction of their ranks), any node's switches or the blend items (the list, its count, a class move's park or move back) moved; of those, the ones whose node casts
 * now, chosen each call from the two flags and, for a volumetric one, `volumetric` (`volumetricShadowsOn`), a compare per candidate,
 * and handed back as the same list while the choice stands.
 */
export function translucentCastersOf(
  rt: WebgpuPagesRuntime,
  volumetric: boolean,
): readonly TranslucentCaster[] {
  const { blendGpu, retireRevision } = rt.blendState
  const h = heldOf(rt)
  const roots = rt.layout.selectionRoots
  const switches = offsetSwitchEdits()
  if (
    h.roots !== roots ||
    h.length !== roots.length ||
    h.switches !== switches ||
    h.blend !== blendGpu ||
    h.items !== blendGpu.length ||
    h.retires !== retireRevision ||
    h.volumetric !== volumetric
  ) {
    h.roots = roots
    h.length = roots.length
    h.switches = switches
    h.blend = blendGpu
    h.items = blendGpu.length
    h.retires = retireRevision
    h.volumetric = volumetric
    findCandidates(h, roots, blendGpu, volumetric)
  }
  // The held list stands while the candidates that cast are exactly its, in order.
  let at = 0
  let same = true
  for (const candidate of h.candidates)
    if (casts(candidate, volumetric)) {
      if (h.casters[at] !== candidate) same = false
      at++
    }
  if (!same || at !== h.casters.length)
    h.casters = h.candidates.filter((candidate) => casts(candidate, volumetric))
  return h.casters
}

/** The casters of the image (`translucentCastersOf`) under the volumetric shadows' switch: the one list the subjects and the depth pass
 *  both place by. */
export const objectShadowCastersOf = (rt: WebgpuPagesRuntime) =>
  translucentCastersOf(rt, volumetricShadowsOn(rt))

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

/** @internal One light the shadow plan projects, as the table reads it, into `into` where one is held. `mapId` is the light's id in the plan (`VsmProjectionLight.mapId`). */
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
 * outside the camera's view is kept, as it may be seen next image). The subjects and the view are held and refilled by the next call: read them before it.
 */
export function objectShadowSubjectsOf(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  lights: readonly ProjectedLightInput[],
  maxTextureSide: number,
): { subjects: ObjectShadowSubject[]; view: ObjectShadowView } | undefined {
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
  for (let place = 0; place < all.length; place++) {
    const caster = all[place]!
    const primitive = h.primitives[place]!
    primitive.id = caster.rank
    casterBounds(caster, primitive.bounds)
    primitive.hasTranslucent = h.translucent.has(caster.node)
    primitive.asked = caster.asked
  }
  while (h.lights.length < lights.length) h.lights.push(createHeldLight())
  h.lights.length = lights.length
  for (let k = 0; k < lights.length; k++)
    objectShadowLightRecord(lights[k]!.light, lights[k]!.mapId, h.lights[k])
  const input: ObjectShadowTableInput = {
    settings: objectShadowSettingsOf(rt, maxTextureSide),
    view: objectShadowViewOf(cam, rt.gpu.targetSize, h.view),
  }
  objectShadowSubjects(input, h.lights, h.primitives, h.subjects)
  return h.subjects.length ? h.found : undefined
}
