/**
 * A balancing body as its balance reads it at a drop's edge (`ragdollReflexes.h` laws 1, 7 and 9),
 * from its build and its tuning, never from a run: its pendulum, its soles, and what its trunk's
 * bend and its arms' circling take of its angular momentum and the lever they spend it at
 * (`ragdollBalance.cpp` momentumOf, mapMoments). The window of shoves it holds there is worked out
 * from it (`ragdollEdgeWindow.fixture.ts`). Lengths in metres along the shove, from the ankles'
 * line.
 */
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import {
  defaultTuning,
  patchTuning,
  type RagdollTuningPatch,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import {
  centreOf,
  dot,
  FRONT,
  G,
  HUMANOID,
  lineOf,
  pointOf,
  tipOf,
} from './ragdollBehaviour.fixture.ts'
import { jointOf } from './ragdollBehaviourBody.fixture.ts'
import { solesHeight, solesOf } from './ragdollBehaviourStand.fixture.ts'
import { partMasses } from './ragdollMeasures.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'
import { rodLength } from './ragdollTurning.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A body at an edge as its balance reads it (`edgeBody`). */
export type EdgeBody = ReturnType<typeof edgeBody>

/** What parts `ks` of `ragdoll` take of its angular momentum about its centre turning about `axis`
 *  through `pivot` as they stand now, kg·m², made masses: each a rod its capsule long, less what
 *  their own centre's turn leaves the rest of the body (`ragdollBalance.cpp` turnedInertia). */
function turnedInertia(ragdoll: Ragdoll, ks: readonly number[], pivot: Vector3, axis: Vector3) {
  const masses = partMasses(ragdoll.asset),
    total = masses.reduce((sum, m) => sum + m, 0)
  const sum = new Vector3()
  let inertia = 0,
    mass = 0
  for (const k of ks) {
    const arm = centreOf(ragdoll, k).sub(pivot)
    const length = rodLength(ragdoll.asset.parts[k]),
      along = dot(lineOf(ragdoll, k), axis)
    const rod = (length ** 2 * (1 - along ** 2)) / 12
    inertia += masses[k] * (arm.lengthSq() - dot(arm, axis) ** 2 + rod)
    sum.addScaledVector(arm, masses[k])
    mass += masses[k]
  }
  const centre = sum.multiplyScalar(1 / Math.max(mass, 1e-9))
  return inertia - (mass ** 2 * (centre.lengthSq() - dot(centre, axis) ** 2)) / total
}

/** The ranks of `ragdoll`'s parts whose role passes `keep`. */
export const ranks = (ragdoll: Ragdoll, keep: (role: string, side: number) => boolean) =>
  ragdoll.asset.parts.flatMap((part, k) => (keep(part.role, part.side) ? [k] : []))

/** `way` made square to the unit `line` — its part along it taken off —, a unit vector (none:
 *  zero). */
export const squareTo = (way: Vector3, line: Vector3) => {
  const across = way.clone().addScaledVector(line, -dot(way, line))
  return across.length() < 1e-6 ? across.set(0, 0, 0) : across.normalize()
}

/** What `ragdoll`'s trunk, bent about its pelvis across its hips, and its arms, each circling about
 *  its shoulder across its upper arm — about its hips' right off that line, its front for an arm
 *  held out along the right —, take of its angular momentum, kg·m². */
function inertiasOf(ragdoll: Ragdoll) {
  const legs = ['pelvis', 'thigh', 'calf', 'foot'],
    arm = ['upperArm', 'lowerArm', 'hand']
  const trunk = ranks(ragdoll, (role) => !legs.includes(role))
  const [left, right] = ([-1, 1] as const).map((side) => ragdoll.part('thigh', side).position)
  const across = new Vector3(right.x - left.x, 0, right.z - left.z).normalize()
  const front = new Vector3(...FRONT)
  const pelvis = ragdoll.part('pelvis').position.clone()
  let arms = 0
  for (const side of [-1, 1] as const) {
    const limb = ranks(ragdoll, (role, s) => s === side && arm.includes(role))
    const upper = ragdoll.part('upperArm', side).index
    const shoulder = pointOf(ragdoll, upper, ragdoll.asset.parts[upper].joint.position)
    const line = lineOf(ragdoll, upper)
    const axis = squareTo(across, line)
    const about = axis.lengthSq() > 0 ? axis : squareTo(front, line)
    arms += turnedInertia(ragdoll, limb, shoulder, about)
  }
  return { trunk: turnedInertia(ragdoll, trunk, pelvis, across), arms }
}

/** The two ends of part `k`'s capsule's line now, in the world: along its line (`lineOf`), then
 *  against it. */
export function capsuleEnds(ragdoll: Ragdoll, k: number) {
  const middle = centreOf(ragdoll, k),
    half = lineOf(ragdoll, k).multiplyScalar(ragdoll.asset.parts[k].halfHeight)
  return [middle.clone().add(half), middle.sub(half)]
}

/** How far `ragdoll`'s sole stands ahead of its ankle along `way` and behind it with its rounding
 *  — the ends within its radius of the lower one, as its support reads them (`footprint`) —, how
 *  far its capsule reaches ahead (`ahead`), both ends as its animation holds them — the fixtures'
 *  bones unturned, a part's frame the world's (`ragdoll.fixture.ts` BONES), not as its knees have
 *  given since —, as a step kept before an edge reads it (`ragdollEdge.cpp` soleReach), and its
 *  rounding: from its foot's joint, else its calf's lower end — a calf's upper end is its knee,
 *  over its sole. */
function soleOf(ragdoll: Ragdoll, way: Vector3) {
  const k = solesOf(ragdoll)[1],
    part = ragdoll.asset.parts[k]
  const ends = capsuleEnds(ragdoll, k)
  const low = minOf(ends.map((end) => end.y))
  const ankle =
    part.role === 'foot'
      ? pointOf(ragdoll, k, part.joint.position)
      : ends[ends[0].y === low ? 0 : 1]
  const along = (list: Vector3[]) => list.map((end) => dot(end.clone().sub(ankle), way))
  const standing = along(ends.filter((end) => end.y - low <= part.radius))
  const local = (p: ArrayLike<number>) => new Vector3(p[0], p[1], p[2])
  const held = new Vector3(0, part.halfHeight, 0).applyQuaternion(new Quaternion(...part.rotation))
  const clip = [held, held.clone().negate()].map((end) => end.add(local(part.center)))
  const joint =
    part.role === 'foot' ? local(part.joint.position) : clip[clip[0].y <= clip[1].y ? 0 : 1]
  const reach = clip.map((end) => dot(end.clone().sub(joint), way))
  return {
    front: maxOf(standing) + part.radius,
    heel: part.radius - minOf(standing),
    ahead: Math.max(maxOf(reach), 0) + part.radius,
    pad: part.radius,
  }
}

/** How far each of `ragdoll`'s ankles stands across `way` from the middle of the two, m, as it
 *  stands: its place across under its pose (`ragdollStep.cpp` reachOf, caughtPlace). */
function widthOf(ragdoll: Ragdoll, way: Vector3) {
  const [left, right] = ([-1, 1] as const).map((side) =>
    tipOf(ragdoll, ragdoll.part('calf', side).index),
  )
  const apart = right.clone().sub(left)
  apart.y = 0
  return apart.addScaledVector(way, -dot(apart, way)).length() / 2
}

/** The lever, m, past its soles a body's trunk spends its momentum at, bent `share` as far as
 *  forward: its torque `turned`, N·m, charged for the stop that ends its turn — its share
 *  1 − e^(−ω·T) of it, T the time its bend takes at `hipSpeed` to `hipBend` —, over its weight
 *  (`ragdollBalance.cpp` momentumOf). */
export const trunkLever = (
  body: { turned: number; omega: number; hipBend: number; hipSpeed: number; mass: number },
  share: number,
) =>
  (body.turned * share * (1 - Math.exp((-body.omega * body.hipBend * share) / body.hipSpeed))) /
  (body.mass * G)

/** How far past the ankle of the leg a step leaves `ragdoll` on its step sets its own at most, m
 *  (`ragdollStep.cpp` strideOf, standsReach, stepReach), its legs as its animation holds them: as
 *  far as that leg stands from its hip — its pelvis let down `balance.dropLost` of its legs' mean
 *  length (`legLength`), the leg reaching its ankle within `balance.legReach` of its own —, and as
 *  far again as the stepping leg reaches from its own, no farther than `step.reach` of its length;
 *  each leg stepping in turn from the other, the mean of the two. Its hip its thigh's joint, its
 *  knee its calf's (`jointOf`), its ankle its calf's far end (`tipOf`). */
function strideOf(ragdoll: Ragdoll, values: ReturnType<typeof defaultTuning>) {
  const legs = ([-1, 1] as const).map((side) => {
    const [thigh, calf] = (['thigh', 'calf'] as const).map((role) => ragdoll.part(role, side).index)
    const [hip, knee] = [jointOf(ragdoll, thigh), jointOf(ragdoll, calf)],
      ankle = tipOf(ragdoll, calf)
    return { hip, ankle, length: knee.distanceTo(hip) + ankle.distanceTo(knee) }
  })
  const drop = (values.balance.dropLost * (legs[0].length + legs[1].length)) / 2
  const reaches = legs.map(({ hip, ankle, length }) => {
    const reach = values.balance.legReach * length,
      over = hip.y - ankle.y - drop
    const stands = over > 0 ? Math.sqrt(Math.max(reach ** 2 - over ** 2, 0)) : reach
    return Math.min(values.step.reach * length, stands) + stands
  })
  return (reaches[0] + reaches[1]) / 2
}

/**
 * `ragdoll` standing, as its balance reads it shoved toward its front (`FRONT`) — its masses as the
 * module runs them, its tuning `tuning` over the defaults for a body of `leg`, its teeter and
 * windmill strengths —: its mass, kg, its pendulum's rate, 1/s, its leg, m; its soles (`soleOf`),
 * how far each ankle stands to its side of the shove's line (`widthOf`) and how far apart across
 * two soles stand at least, their roundings (`ragdollStep.cpp` ownSide), m; what its trunk's bend
 * at `hipSpeed` to `balance.hipBend` and its arms' circling at `slow` (rad/s) — its rate changing
 * at `accel`, rad/s² — take of its angular momentum, N·m·s, the trunk's torque, N·m, and the lever
 * each spends it at, m — the trunk's torque charged for the stop that ends its turn,
 * τ·(1 − e^(−ω·T)) (`trunkLever`), the arms' as they come up to speed —, the trunk bent
 * `balance.hipSide` as far to its side and `balance.hipBack` back; its reaction, s; its teeter's
 * lean back and reach past its feet, m; and the rest of its tuning its balance reads at an edge, as
 * the module reads it: the share of its soles' rounding its
 * reference may stand past them (`balance.leanWithin`); how far past what its momentum brings back
 * its capture point goes before a step (`step.slack`) and the shortest step worth taking at an edge
 * (`teeter.least`), m; how long its arms take to come to their circle there (`teeter.circle`), s;
 * its steps (`step`), and the stride they set a foot past the last at most (`strideOf`), m.
 */
export function edgeBody(
  ragdoll: Ragdoll,
  {
    leg = HUMANOID.leg,
    teeter = 1,
    windmill = 1,
    tuning = {},
  }: { leg?: number; teeter?: number; windmill?: number; tuning?: RagdollTuningPatch } = {},
) {
  const values = defaultTuning()
  patchTuning(values, tuning)
  const masses = partMasses(ragdoll.asset),
    mass = masses.reduce((sum, m) => sum + m, 0)
  const omega = Math.sqrt(G / (massCentre(ragdoll, masses).y - solesHeight(ragdoll)))
  const inertia = inertiasOf(ragdoll)
  const { hipSpeed, hipBend, hipSide, hipBack, leanWithin } = values.balance,
    { slow, accel } = values.windmill
  const trunk = inertia.trunk * hipSpeed,
    turned = (trunk * hipSpeed) / hipBend
  const way = new Vector3(...FRONT),
    sole = soleOf(ragdoll, way)
  return {
    mass,
    omega,
    leg,
    ...sole,
    width: widthOf(ragdoll, way),
    apart: 2 * sole.pad,
    trunk,
    turned,
    arms: inertia.arms * slow * windmill,
    trunkLever: trunkLever({ turned, omega, hipBend, hipSpeed, mass }, 1),
    armsLever: (inertia.arms * accel * windmill) / (mass * G),
    hipSpeed,
    hipBend,
    hipSide,
    hipBack,
    slow,
    accel,
    reaction: values.body.reaction,
    lean: values.teeter.lean * leg * teeter,
    reach: values.teeter.reach * leg * teeter,
    leanWithin,
    slack: values.step.slack * leg,
    least: values.teeter.least * leg,
    circle: values.teeter.circle,
    step: values.step,
    stride: strideOf(ragdoll, values),
  }
}
