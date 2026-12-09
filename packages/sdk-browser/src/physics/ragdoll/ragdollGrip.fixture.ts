/**
 * Where a hand's end rests on what it grabs (`ragdollGrab.cpp` laidAt, touched): the end's capsule
 * — its axis, its far cap — and how far its surface stands from a point or from a bar's line. A
 * hand laid on a thing rests its end's surface on it; its tip lies wherever the forearm's slope puts
 * it on that cap, up to a radius off the surface. And the scenes the grip tests take hold in: a bar
 * overhead (`underBar`), a box on a table (`boxOnTable`), another body's forearm
 * (`forearmGripped`). Lengths in metres, the humanoid's front -z, its right +x.
 */
import assert from 'node:assert/strict'
import {
  RAGDOLL_HAND,
  RAGDOLL_STATUS as S,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  BAR,
  block,
  centreOf,
  dot,
  lineOf,
  made,
  minus,
  personJoints,
  target,
} from './ragdollBehaviour.fixture.ts'
import { SETTLE } from './ragdollBehaviourBodies.fixture.ts'
import { rankOf, reader, tuned } from './ragdollBehaviourBody.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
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
 *  reaches for and close on it (`tuning.grab.landTime`, and its hold's own 0.1 s). */
export const LANDS = 0.35

/** Part `k`'s capsule's axis now: the centres of its caps, the one by its joint, then the one by
 *  its tip. */
export function axisOf(ragdoll: Ragdoll, k: number): [Vector3, Vector3] {
  const part = ragdoll.asset.parts[k]
  const centre = centreOf(ragdoll, k)
  const way = lineOf(ragdoll, k)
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

/** How far `point` stands from part `k`'s capsule's surface now, metres, taken across `drop` — none,
 *  or a line's way, whose length along it does not count (`nearest`); below 0 inside it. */
export function offEnd(ragdoll: Ragdoll, k: number, point: XYZLike, drop?: XYZLike) {
  const [a, b] = axisOf(ragdoll, k)
  return nearest(a, b, point, drop) - ragdoll.asset.parts[k].radius
}

/** How far part `k`'s capsule's surface stands from the line through `bar` along `x` now, metres:
 *  for a hand laid on a bar of square section, from half its side to half its diagonal. */
export const offBar = (ragdoll: Ragdoll, k: number, bar: XYZLike) =>
  offEnd(ragdoll, k, bar, { x: 1, y: 0, z: 0 })

/** The longest a standing body's hand takes to grip what it reaches for, s. */
export const GRIP_WAIT = 1.5

/** The bar a standing body's hands reach for: across the body, 0.35 m above its shoulders and
 *  0.25 m ahead of them — 0.43 m from each, within its 0.53 m arm —, `BAR` in size. */
export const GRIP_BAR = new Vector3(0, 1.9, -0.25)

/** The humanoid standing (`standingBody` with `options`), then the bar laid at `GRIP_BAR`. */
export async function underBar(options: Parameters<typeof standingBody>[0] = {}) {
  const body = await standingBody(options)
  block(body.world, BAR, GRIP_BAR.toArray())
  return body
}

/** A table before the right side of a body standing at the origin, its top 1 m up, and a 2 kg box
 *  on it, 0.2 m: the box's top's middle 0.46 m from the right shoulder, down and ahead. */
const TABLE = { size: [0.6, 1, 0.4], at: [0.18, 0.5, -0.35] }
export const BOX = { side: 0.2, at: [0.18, 1.1, -0.3], mass: 2 }

/** The humanoid standing (`standingBody`, `tuning` over its own), then the table and a box of
 *  `mass` kg on it laid and a frame run: the body, its reader following the box, the table and the
 *  box. */
export async function boxOnTable(mass = BOX.mass, tuning?: RagdollTuningPatch) {
  const meshes: Mesh[] = []
  const body = await standingBody({ tuning, meshes })
  const table = block(body.world, TABLE.size, TABLE.at)
  const box = block(body.world, [BOX.side, BOX.side, BOX.side], BOX.at, mass)
  meshes.push(box)
  body.run.run(1)
  return { ...body, table, box }
}

/** Where another ragdoll stands, its arms out: its right forearm 0.46 m before the right shoulder
 *  of a body standing at the origin. */
const OTHER_AT = [-0.3, 0, -0.45]

/**
 * Two humanoids with a person's joints: one standing at the origin, balance on, and another at
 * `OTHER_AT` — standing too when `active`, else animated —, settled; the first's right hand then
 * asked the near side of the other's right forearm, run until it grips (`GRIP_WAIT` at most): both,
 * the first's reader and the forearm's rank.
 */
export async function forearmGripped(active: boolean) {
  const world = await ragdollWorld()
  const a = made(world, [0, 0, 0], { asset: personJoints })
  const b = made(world, OTHER_AT, { asset: personJoints })
  for (const { ragdoll } of active ? [a, b] : [a]) {
    ragdoll.reflexes = { getUp: 0 }
    ragdoll.mode = 'active'
  }
  const run = reader(world, a.id)
  run.run(SETTLE)
  const forearm = rankOf(b.ragdoll, 'lowerArm', 1)
  const side = new Vector3(0, 0, b.ragdoll.asset.parts[forearm].radius)
  const point = centreOf(b.ragdoll, forearm).add(side)
  const hands = RAGDOLL_HAND.right | RAGDOLL_HAND.on
  target(world, a.id, 'grab', hands, point.toArray(), { body: b.ragdoll.parts[forearm]._engine })
  run.until(() => run.has(S.gripping), GRIP_WAIT)
  assert.ok(run.has(S.gripping), "it never gripped the other's forearm")
  return { world, a, b, run, forearm }
}
