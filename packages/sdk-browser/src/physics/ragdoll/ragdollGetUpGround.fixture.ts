import assert from 'node:assert/strict'
import {
  PART_POSE_WORDS,
  RAGDOLL_STATE_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { centreOf, G, lineOf, STEP, type World } from './ragdollBehaviour.fixture.ts'
import type { Made } from './ragdollMade.ts'
import type { Ragdoll, RagdollPartControl } from './ragdollTypes.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** How deep a part may be in what it is over, and how far it may stand off where its ground sets
 *  it, m: two millimetres — the floats its bodies' frames come back in and the cast's tolerance; a
 *  part pressed on the ground stands on it. */
export const SINK = 0.002

/** Millimetres of `metres`, as a failure tells them. */
export const mm = (metres: number) => (metres * 1000).toFixed(1)
/** Micrometres of `metres`, as a failure tells them. */
export const microns = (metres: number) => (metres * 1e6).toFixed(1)

/** How far a body let go falls from rest in its first step, m. */
export const FIRST_FALL = G * STEP * STEP

/** A static box as the module holds it (`shapes.cpp`): its name, centre and half extents, m, and
 *  the rounding of its edges — `round` where given: none for a body of triangles, whose edges are
 *  sharp —, else the physics' convex radius, 5 cm, no more than half its thinnest half extent: a
 *  centimetre on the mat. */
export interface Surface {
  readonly name: string
  readonly centre: readonly number[]
  readonly half: readonly number[]
  readonly round: number
}
export function surfaceOf(
  name: string,
  size: readonly number[],
  at: readonly number[],
  round?: number,
): Surface {
  const half = size.map((side) => side / 2)
  return { name, centre: at, half, round: round ?? Math.min(0.05, minOf(half) / 2) }
}

/** The signed distance from the point `x, y, z` to `surface`, m: under 0 inside it. */
function distanceTo(x: number, y: number, z: number, { centre, half, round }: Surface) {
  const qx = Math.abs(x - centre[0]) - (half[0] - round)
  const qy = Math.abs(y - centre[1]) - (half[1] - round)
  const qz = Math.abs(z - centre[2]) - (half[2] - round)
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0))
  return outside + Math.min(Math.max(qx, qy, qz), 0) - round
}

/** A part's capsule where it stands: its centre, its line — a unit vector —, its half height and
 *  its radius, m. */
export interface Capsule {
  readonly centre: Vector3
  readonly line: Vector3
  readonly halfHeight: number
  readonly radius: number
}

/** Part `k`'s capsule as `ragdoll` frames it now. */
export function capsuleNow(ragdoll: Ragdoll, k: number): Capsule {
  const { halfHeight, radius } = ragdoll.asset.parts[k]
  return { centre: centreOf(ragdoll, k), line: lineOf(ragdoll, k), halfHeight, radius }
}

/** Part `k`'s capsule where its body stands in `bodies`, as the module wrote them (`bodiesOf`). */
export function capsuleIn(ragdoll: Ragdoll, bodies: Float32Array, k: number): Capsule {
  const { center, rotation, halfHeight, radius } = ragdoll.asset.parts[k]
  const o = k * PART_POSE_WORDS
  const turn = new Quaternion(bodies[o + 3], bodies[o + 4], bodies[o + 5], bodies[o + 6])
  const at = new Vector3(bodies[o], bodies[o + 1], bodies[o + 2])
  const centre = new Vector3(center[0], center[1], center[2]).applyQuaternion(turn).add(at)
  const own = new Quaternion(rotation[0], rotation[1], rotation[2], rotation[3])
  const line = new Vector3(0, 1, 0).applyQuaternion(own).applyQuaternion(turn)
  return { centre, line, halfHeight, radius }
}

/** The height of `capsule`'s lowest point, m. */
export const lowOf = ({ centre, line, halfHeight, radius }: Capsule) =>
  centre.y - Math.abs(line.y) * halfHeight - radius

/** How deep `capsule` is in `surface`, m: its radius less the least distance of its line to it —
 *  over 0, it is in it. The distance to a box is convex along a line: its least is found by
 *  thirds. */
function depthOf({ centre, line, halfHeight, radius }: Capsule, surface: Surface) {
  const at = (s: number) =>
    distanceTo(centre.x + line.x * s, centre.y + line.y * s, centre.z + line.z * s, surface)
  let [a, b] = [-halfHeight, halfHeight]
  for (let i = 0; i < 60; i++) {
    const [p, q] = [a + (b - a) / 3, b - (b - a) / 3]
    if (at(p) <= at(q)) b = q
    else a = p
  }
  return radius - at((a + b) / 2)
}

/** How deep `capsule` is in the deepest of `surfaces` it is in, m, and which: the first of them so
 *  deep. */
export function deepestIn(capsule: Capsule, surfaces: readonly Surface[]) {
  let most = { depth: -Infinity, surface: '' }
  for (const surface of surfaces) {
    const depth = depthOf(capsule, surface)
    if (depth > most.depth) most = { depth, surface: surface.name }
  }
  return most
}

/** Each part's capsule of `ragdoll`: where its body stands in `bodies` when given (`capsuleIn`),
 *  else as it stands now (`capsuleNow`). */
export const capsulesOf = (ragdoll: Ragdoll, bodies?: Float32Array) =>
  ragdoll.parts.map((_, k) => (bodies ? capsuleIn(ragdoll, bodies, k) : capsuleNow(ragdoll, k)))

/** How deep the one of `capsules` deepest in any of `surfaces` stands in it, m: about none for a
 *  body set on one of them — the part that bears it touches it, the others over it —, under 0 for
 *  a body held over them all. */
export function bearingDepth(capsules: readonly Capsule[], surfaces: readonly Surface[]) {
  let most = -Infinity
  for (const capsule of capsules) most = Math.max(most, deepestIn(capsule, surfaces).depth)
  return most
}

/** Asserts that a body its ground raised onto `what` is set on it, the part that bears it `depth`
 *  deep in it (`bearingDepth`): within `SINK` of its face, never held over it nor in it. */
export function assertSetOn(depth: number, what: string) {
  const where = depth < 0 ? `${mm(-depth)} mm over it` : `${mm(depth)} mm into it`
  assert.ok(
    depth > -SINK && depth < SINK,
    `raised onto the ${what}, the part bearing it stood ${where}`,
  )
}

/** A part as a failure tells it: its side, then its role. */
export const nameOf = ({ side, role }: RagdollPartControl) =>
  `${side < 0 ? 'left ' : side > 0 ? 'right ' : ''}${role}`

/** The reader of how many casts `world`'s module has made (`jolt_scene_cast_visits`): its sweeps of
 *  the scene and its readings of one body they met. */
export const castsOf = (world: World) =>
  world.jolt.raw.exports.jolt_scene_cast_visits as () => number

/** The first ragdoll `world` made, as its session keeps it (`ragdollSession.ts`). */
export const madeOf = (world: World) => (world.made() as readonly Made[])[0]

/** The bodies of `world`'s one ragdoll in its module's last state words — its first record —,
 *  `PART_POSE_WORDS` a part; `null` for a step that wrote none of it (at rest, its records stop).
 *  As the module wrote them: the page draws none of a ragdoll it sends plain animated. */
export function bodiesOf(world: World) {
  const words = world.jolt.ragdolls()
  if (words.length === 0) return null
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  return floats.slice(RAGDOLL_STATE_WORDS, RAGDOLL_STATE_WORDS + words[1] * PART_POSE_WORDS)
}
