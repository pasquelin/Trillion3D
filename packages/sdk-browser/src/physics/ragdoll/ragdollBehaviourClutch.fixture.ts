/**
 * A hand laid on its own body as the module lays it (`ragdollShot.cpp` reachWound, `ragdollArms.h`
 * palmOn and folded, law 8's CLUTCH), read on the test humanoid with a person's joints — its elbows
 * bending from straight to 2.4 rad —: where the law lays a palm's middle, how near it may stand,
 * the body that clutches, and a head lying forward as a muzzle. Lengths in metres, angles in
 * radians; its front -z, its right +x.
 */
import assert from 'node:assert/strict'
import { closestBetweenSegments } from '../../../../sdk-core/src/collision/segmentPair.ts'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import {
  angleOf,
  centreOf,
  FRONT,
  G,
  lineOf,
  personJoints,
  STEP,
  UP,
  wayOf,
  withHands,
} from './ragdollBehaviour.fixture.ts'
import { deg, frames, jointOf, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { squareTo } from './ragdollEdgeBody.fixture.ts'
import { axisOf } from './ragdollGrip.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The span between a shoulder and the end of a link `b` long hinged at its elbow, its upper arm
 *  `a` long, the elbow bent `bend` from straight: the law of cosines. */
export const spanAt = (a: number, b: number, bend: number) =>
  Math.sqrt(a * a + b * b + 2 * a * b * Math.cos(bend))
/** The bend from straight at which that span is `span`. */
const bendAt = (a: number, b: number, span: number) =>
  Math.PI - Math.acos((a * a + b * b - span * span) / (2 * a * b))

/** Side `side`'s arm of `ragdoll` as its asset builds it (`capsulePart`: each capsule from its
 *  joint along its bone, its far end and radius the bone's length): its parts' ranks; its upper
 *  arm's length — shoulder to elbow — and its forearm's — elbow to wrist —; from its wrist to its
 *  palm's middle, and its hand's radius; and the most its elbow bends, about its plane axis alone
 *  (`personJoints`): its cone's middle and its half cone. */
export function armOf(ragdoll: Ragdoll, side: -1 | 1) {
  const [upper, lower, hand] = (['upperArm', 'lowerArm', 'hand'] as const).map((role) =>
    rankOf(ragdoll, role, side),
  )
  const { parts } = ragdoll.asset
  const centre = (k: number) => {
    const [x, y, z] = parts[k].center
    return Math.hypot(x, y, z)
  }
  const { planeCentre = 0, planeHalfCone } = parts[lower].joint
  return {
    upper,
    lower,
    hand,
    a: 2 * centre(upper),
    b: 2 * centre(lower),
    palm: centre(hand),
    radius: parts[hand].radius,
    limit: Math.abs(planeCentre) + planeHalfCone,
  }
}

/** The rate the clutch holds the arm at, Hz: its muscles `shot.woundTone` over the step, no
 *  stiffer than a quarter of the step's rate (`stiffestHz`) — 15 Hz. */
const HERTZ = Math.min((tuned('muscle.frequency') * tuned('shot.woundTone')) / STEP, 0.25 / STEP)
/** How far a palm laid on its body may stand from where the law lays it, m: as deep into what
 *  bears it as two capsules in contact rest — the solver pushes them apart past the penetration
 *  slop alone —, and, for each of the three joints from the chest to the palm, the sag a spring of
 *  `HERTZ` leaves under the weight it holds, g / ω² (1.1 mm). Standing, its holds carry its parts'
 *  weight: that sag bounds what is left from above. */
export const ON_PALM = DEFAULT_PENETRATION_SLOP + (3 * G) / (2 * Math.PI * HERTZ) ** 2
/** A real body's hand, its fingers counted, m: longer than its shoulder stands from the front of
 *  its chest (0.23 m on the humanoid). */
export const LONG_HAND = 0.3

/** `laid`, a palm's place on a surface whose way out is `outward` (a unit vector), kept no nearer
 *  `shoulder` than `span`, the most its arm folds: nearer, moved along that surface — in its plane
 *  through `laid`, away from the shoulder's foot on that plane — out to `span` from the shoulder
 *  (`ragdollArms.h` folded). */
function foldedOn(shoulder: Vector3, laid: Vector3, outward: Vector3, span: number) {
  const out = laid.clone().sub(shoulder)
  if (out.length() >= span) return laid.clone()
  const height = -out.dot(outward)
  const foot = shoulder.clone().addScaledVector(outward, -height)
  const away = laid.clone().sub(foot).normalize()
  return foot.addScaledVector(away, Math.sqrt(span * span - height * height))
}

/** How the palm of `ragdoll`'s arm on `side` stands to where the law lays its middle — `laid` on a
 *  surface whose way out is `outward`, kept no nearer its shoulder than its forearm and hand fold as
 *  one link (`foldedOn`), then cleared of a part of its body that holds it there (`clear`: none by
 *  default) —: that place, how far off, its elbow's bend, the bend that asks of it and the bend
 *  `ON_PALM` makes there, its limit. */
export function palmTo(
  ragdoll: Ragdoll,
  side: -1 | 1,
  laid: Vector3,
  outward: Vector3,
  clear = (place: Vector3) => place,
) {
  const arm = armOf(ragdoll, side)
  const shoulder = jointOf(ragdoll, arm.upper)
  const link = arm.b + arm.palm
  const place = clear(foldedOn(shoulder, laid, outward, spanAt(arm.a, link, arm.limit)))
  const span = place.distanceTo(shoulder)
  const asked = bendAt(arm.a, link, span)
  return {
    hand: side < 0 ? 'left' : 'right',
    place,
    off: centreOf(ragdoll, arm.hand).distanceTo(place),
    bend: angleOf(lineOf(ragdoll, arm.upper), lineOf(ragdoll, arm.lower)),
    asked,
    slack: (ON_PALM * span) / (arm.a * link * Math.sin(asked)),
    limit: arm.limit,
  }
}

/** Asserts that the palm `palmTo` read lies where the law lays it, within `ON_PALM`, its elbow bent
 *  no further than that asks. */
export function assertLaid({ hand, off, bend, asked, slack, limit }: ReturnType<typeof palmTo>) {
  assert.ok(
    off <= ON_PALM,
    `its ${hand} palm ${n(off)} m from where the law lays it, ${n(ON_PALM)} at most`,
  )
  assert.ok(
    bend <= asked + slack,
    `its ${hand} elbow bent ${deg(bend)}: ${deg(asked)} asked of its ${deg(limit)}, ${deg(slack)} more at most`,
  )
}

/** The humanoid with a person's joints and hands `length` long (`withHands`, its own by default),
 *  its trunk as `trunk` makes it (as built by default), staged standing as the clutch's row is: its
 *  world and ragdoll, and the frames of the row's time. */
export async function standing(length?: number, trunk = (a: RagdollAsset) => a) {
  const row = ragdollBehaviour('clutch')
  const { world, ragdoll } = await staged(row, (a) => withHands(personJoints(trunk(a)), length))
  return { world, ragdoll, held: frames(row.within) }
}
export type Standing = Awaited<ReturnType<typeof standing>>

/** Clutches its chest with the hand on `side` of the body `standing` staged, held for its row's
 *  time, and asserts that palm laid where the law lays it on its chest (`assertLaid`). */
export function assertClutched({ world, ragdoll, held }: Standing, side: -1 | 1) {
  ragdoll.act('clutch', { side })
  world.run(held)
  const laid = onChest(ragdoll, armOf(ragdoll, side).radius)
  assertLaid(palmTo(ragdoll, side, laid, chestFront(ragdoll)))
}

/** The body's way `local` at rest — part `k`'s bone's own, every bone unturned at rest, whatever
 *  way its capsule lies in it — made square to its capsule's axis (`squareTo`), turned with it now,
 *  as `ragdollActs.cpp` frontOfPart reads a part's way out; a ball's, with no axis, that way
 *  itself. */
export function squareOf(ragdoll: Ragdoll, k: number, local: readonly number[]) {
  const way = wayOf(ragdoll, k, local)
  return ragdoll.asset.parts[k].halfHeight ? squareTo(way, lineOf(ragdoll, k)) : way
}

/** The way out of `ragdoll`'s chest's front now (`ragdollActs.cpp` frontOfPart): the body's front
 *  made square to its axis (`squareOf`). A chest stands upright or lies across the body, never
 *  along its front: the humanoid's, upright, has its own front. */
export const chestFront = (ragdoll: Ragdoll) => squareOf(ragdoll, rankOf(ragdoll, 'chest'), FRONT)

/** Where a palm `radius` wide is laid on `ragdoll`'s chest where nothing else holds its front,
 *  before its arm's fold: its chest's front (`chestFront`), a hand's radius before it — that front
 *  itself for none. */
export function onChest(ragdoll: Ragdoll, radius: number) {
  const chest = rankOf(ragdoll, 'chest')
  const before = ragdoll.asset.parts[chest].radius + radius
  return centreOf(ragdoll, chest).addScaledVector(chestFront(ragdoll), before)
}

/** How deep part `j` and part `k` of `ragdoll` stand in each other now, m: their radii less the
 *  least distance between their capsules' axes (`axisOf`, `closestBetweenSegments`) — under 0,
 *  apart. */
export function depthIn(ragdoll: Ragdoll, j: number, k: number) {
  const ends = (i: number) => axisOf(ragdoll, i).flatMap((end) => end.toArray())
  const gap = Math.sqrt(closestBetweenSegments(new Float64Array(6), ends(j), ends(k)))
  const { parts } = ragdoll.asset
  return parts[j].radius + parts[k].radius - gap
}

/** `point` moved along `way` (a unit vector) until it leaves the ball `size` in radius about
 *  `centre`: the larger root of |point + t·way − centre| = size. */
export function leaving(point: Vector3, way: Vector3, centre: Vector3, size: number) {
  const q = point.clone().sub(centre)
  const h = q.dot(way)
  return point.clone().addScaledVector(way, Math.sqrt(h * h - q.lengthSq() + size * size) - h)
}
/** What walks a point out of the ball `size` in radius about `centre` along `way` where that ball
 *  holds it (`leaving`), as a palm is walked out of the one part of its body that holds it; a point
 *  already clear of it stays. */
export const outOf = (way: Vector3, centre: Vector3, size: number) => (point: Vector3) =>
  point.distanceTo(centre) < size ? leaving(point, way, centre, size) : point

/** A head lying forward from its neck, as a creature's muzzle: 0.3 m long, 8 cm in radius, raised
 *  `RAISED` rad above the body's front — that front runs along its axis more than across it, its up
 *  across it. The body's up made square to that axis is the muzzle's top, where its palm is laid;
 *  the body's front made square to it, its underside. On an axis level with the front, the two are
 *  one line, their sides left to rounding. */
export const MUZZLE = { length: 0.3, radius: 0.08 }
const RAISED = 0.05
/** The muzzle's way from its neck, its bone's at rest — in its own frame and its chest's alike,
 *  every bone unturned at rest. */
export const MUZZLE_AXIS = new Vector3(0, Math.sin(RAISED), -Math.cos(RAISED))
export const withMuzzle = (asset: RagdollAsset): RagdollAsset => ({
  parts: asset.parts.map((part) =>
    part.role === 'head'
      ? {
          ...part,
          center: MUZZLE_AXIS.clone()
            .multiplyScalar(MUZZLE.length / 2)
            .toArray(),
          rotation: new Quaternion().setFromUnitVectors(UP, MUZZLE_AXIS).toArray(),
          radius: MUZZLE.radius,
          halfHeight: MUZZLE.length / 2 - MUZZLE.radius,
        }
      : part,
  ),
})
