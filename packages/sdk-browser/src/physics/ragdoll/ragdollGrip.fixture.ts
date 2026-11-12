/**
 * Where a hand's end rests on what it grabs (`ragdollGrab.cpp` laidAt, touched): the end's capsule
 * — its axis, its far cap — and how far its surface stands from a point or from a bar's line. A
 * hand laid on a thing rests its end's surface on it; its tip lies wherever the forearm's slope puts
 * it on that cap, up to a radius off the surface. Lengths in metres.
 */
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { centreOf, dot, minus } from './ragdollBehaviour.fixture.ts'
import { tuned } from './ragdollBehaviourBody.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far apart the module still counts an end touching what it grabs (`ragdollGrab.cpp`
 *  TOUCH). */
export const TOUCH = 0.01

/** Seconds an arm takes to sweep `angle` rad about its shoulder to what it reaches for
 *  (`ragdollAim.cpp` sweepArm): its speed comes up to `aim.speed` over `aim.rise` and slows as
 *  fast. */
export function sweepTime(angle: number) {
  const [speed, rise] = [tuned('aim.speed'), tuned('aim.rise')]
  const ramps = speed * rise
  return angle >= ramps ? 2 * rise + (angle - ramps) / speed : 2 * Math.sqrt((angle * rise) / speed)
}
/** Seconds a standing body's end takes at most, its arm swept there, to come down on what it
 *  reaches for and close on it (`ragdollGrab.cpp` LAND_TIME, and its hold's own 0.1 s). */
export const LANDS = 0.35

/** Part `k`'s capsule's axis now: the centres of its caps, the one by its joint, then the one by
 *  its tip. */
export function axisOf(ragdoll: Ragdoll, k: number): [Vector3, Vector3] {
  const part = ragdoll.asset.parts[k]
  const centre = centreOf(ragdoll, k)
  const way = new Vector3(0, 1, 0)
    .applyQuaternion(new Quaternion(...part.rotation))
    .applyQuaternion(ragdoll.parts[k].quaternion)
  if (dot(way, minus(centre, ragdoll.parts[k].position)) < 0) way.multiplyScalar(-1)
  return [
    centre.clone().addScaledVector(way, -part.halfHeight),
    centre.clone().addScaledVector(way, part.halfHeight),
  ]
}

/** The centre of part `k`'s cap by its tip now: where its end rests from what it lies on, a
 *  radius off. */
export const capOf = (ragdoll: Ragdoll, k: number) => axisOf(ragdoll, k)[1]

/** The nearest point to `origin` of the segment from `a` to `b`, taken across `drop` — none, or a
 *  line's way, whose length along it does not count. */
function nearest(a: Vector3, b: Vector3, origin: XYZLike, drop?: XYZLike) {
  const across = (v: Vector3) => (drop ? v.addScaledVector(drop, -dot(v, drop)) : v)
  const from = across(minus(a, origin)),
    way = across(minus(b, a))
  const s = Math.min(Math.max(-dot(from, way) / Math.max(dot(way, way), 1e-12), 0), 1)
  return from.addScaledVector(way, s).length()
}

/** How far `point` stands from part `k`'s capsule's surface now, metres; below 0 inside it. */
export function offEnd(ragdoll: Ragdoll, k: number, point: XYZLike) {
  const [a, b] = axisOf(ragdoll, k)
  return nearest(a, b, point) - ragdoll.asset.parts[k].radius
}

/** How far part `k`'s capsule's surface stands from the line through `bar` along `x` now, metres:
 *  for a hand laid on a bar of square section, from half its side to half its diagonal. */
export function offBar(ragdoll: Ragdoll, k: number, bar: XYZLike) {
  const [a, b] = axisOf(ragdoll, k)
  return nearest(a, b, bar, { x: 1, y: 0, z: 0 }) - ragdoll.asset.parts[k].radius
}
