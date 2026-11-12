/**
 * A light as `KHR_lights_punctual`'s: a point, a spot or a directional light, its linear colour,
 * its intensity in glTF's photometric units — candelas for a point or a spot, lux for a
 * directional light — as the engine's light store turns the page's number and unit into them
 * (`brightnessOf`, the reading the compiler gives a glTF light back), a lamp's `distance` as its
 * range and a spot's cones as it is lit (`spotAnglesOf`). glTF aims a light down its node's `-z`;
 * the engine aims a spot or a sun at its `target`: the node is turned to face it, or, where turning
 * it would move what hangs below it or a clip moves it, a child node holds the light, turned.
 */
import type { Light } from '../../../../../sdk-core/src/world/light/light.ts'
import { lampRecord } from '../../../../../sdk-core/src/world/light/lightRecord.ts'
import { brightnessOf } from '../../../../../sdk-core/src/scene/light/fields.ts'
import { spotAnglesOf } from '../../../../../sdk-core/src/scene/light/spotAngles.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { Quaternion } from '../../../../../sdk-core/src/world/math/quaternion.ts'
import { HALF_PI } from '../../../../../math/src/constants.ts'
import type { GltfNode } from './document.ts'
import { skip, type ExportContext } from './context.ts'

/** The kinds `KHR_lights_punctual` holds. */
const PUNCTUAL = new Set(['point', 'spot', 'directional'])
/** Where a glTF light shines in its node's frame. */
const FORWARD = new Vector3(0, 0, -1)
/** How close to its node's `-z` a light's aim is taken as it: a float's turn. */
const ALIGNED = 1 - 1e-12
const eye = new Vector3(),
  aim = new Vector3()

/** `light`'s entry: its kind, colour, photometric intensity, range and cones. */
function punctual(light: Light) {
  const record = lampRecord(light, light.name, () => 0)
  const entry: Record<string, unknown> = {
    ...(light.name && { name: light.name }),
    type: light.kind,
    color: light.color.toArray(),
    intensity: record ? brightnessOf(record) : 0,
  }
  if (light.kind !== 'directional' && light.distance > 0) entry.range = light.distance
  if (light.kind === 'spot') {
    const [inner, outer] = spotAnglesOf(light.innerConeAngle, light.outerConeAngle)
    entry.spot = { innerConeAngle: inner, outerConeAngle: Math.min(outer, HALF_PI) }
  }
  return entry
}

/** The way `light` shines in its own frame: toward its target, straight down the world where the
 *  two stand together. */
function localAim(light: Light) {
  light.getWorldPosition(eye)
  light.target.getWorldPosition(aim).sub(eye)
  if (!(aim.lengthSq() > 0)) aim.set(0, -1, 0)
  return light.worldToLocal(aim.add(eye)).normalize()
}

/** Whether `light`'s node may be turned to aim it: nothing exported below it, no clip moving it
 *  (a channel's rotation would lose the aim), a pose written by its parts, and one scale on every
 *  axis (a turn then aims the light where it points). */
const turnable = (context: ExportContext, light: Light, node: GltfNode, children: number) =>
  children === 0 &&
  !context.animated.has(light) &&
  !node.matrix &&
  light.scale.x > 0 &&
  light.scale.x === light.scale.y &&
  light.scale.y === light.scale.z

/**
 * Writes `light` on its `node`, which has `children` nodes below it: the light listed, and cited
 * by the node, turned to aim it, or by a child of it (returned, for the caller to place). A kind
 * glTF has not is told (`light-kind`) and leaves the node bare.
 */
export function writeLight(context: ExportContext, light: Light, node: GltfNode, children: number) {
  if (!PUNCTUAL.has(light.kind)) return void skip(context, light, 'light-kind')
  const list = context.writer.extension('KHR_lights_punctual', () => ({ lights: [] as unknown[] }))
  const cited = { KHR_lights_punctual: { light: list.lights.push(punctual(light)) - 1 } }
  const local = light.kind === 'point' ? FORWARD : localAim(light)
  if (local.dot(FORWARD) >= ALIGNED) {
    node.extensions = { ...node.extensions, ...cited }
    return undefined
  }
  const turn = new Quaternion().setFromUnitVectors(FORWARD, local)
  if (!turnable(context, light, node, children)) {
    const aimed: GltfNode = { rotation: turn.toArray(), extensions: cited }
    return { ...(light.name && { name: light.name }), ...aimed }
  }
  node.rotation = light.quaternion.clone().multiply(turn).toArray()
  node.extensions = { ...node.extensions, ...cited }
  return undefined
}
