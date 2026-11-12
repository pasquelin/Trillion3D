/**
 * A ragdoll's body measured at rest (`RagdollMeasures`, `Ragdoll.measures`): what its tuning's
 * lengths are counted in (`RAGDOLL_TUNING`'s legs, arms and heights). Read from its rig's frames at
 * rest (`ragdollRig.ts`), at its root's scale, along its model's up: a leg from a hip's joint down
 * its knee's and its ankle's to the sole of its foot, an arm from a shoulder's joint down its
 * elbow's and its wrist's to its hand's tip, its height from its lowest capsule to the top of its
 * head. A leg with no foot ends at its calf's sole, an arm with no hand at its forearm's tip. A
 * limb the body lacks — no thigh with a calf, no upper arm with a forearm — is a person's share of
 * its height (`RAGDOLL_PROPORTIONS`), and a body with no head is as tall as its capsules. Once a
 * make: nothing here runs per frame.
 */
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { sum } from '../../../../math/src/scalar/quantile.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { distanceVector3, dotVector3 } from '../../../../math/src/vector/vector.ts'
import type {
  RagdollAsset,
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_PROPORTIONS,
  type RagdollMeasures,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { Frame } from './ragdollFrames.ts'

type Vec = [number, number, number]
const turned = new Float64Array(3)

/** What the measures read: the asset's parts, each one's frame at rest (`rest`, by part) at
 *  `scale`, and the model's up in those frames. */
interface Body {
  readonly parts: RagdollAsset['parts']
  readonly rest: readonly Frame[]
  readonly scale: number
  readonly up: ArrayLike<number>
}

/** `local`, in part `k`'s bone frame without its scale, where it stands in the rest frames. */
function placed({ rest, scale }: Body, k: number, local: readonly number[]): Vec {
  const { p, q } = rest[k]
  rotateByQuaternion(turned, q, local[0] * scale, local[1] * scale, local[2] * scale)
  return [p[0] + turned[0], p[1] + turned[1], p[2] + turned[2]]
}

/** Part `k`'s capsule at rest: the centres of its two caps, and its radius. */
function capsuleOf(body: Body, k: number) {
  const part = body.parts[k],
    centre = placed(body, k, part.center)
  rotateByQuaternion(turned, part.rotation, 0, part.halfHeight * body.scale, 0)
  rotateByQuaternion(turned, body.rest[k].q, turned[0], turned[1], turned[2])
  const end = (sign: number): Vec => [
    centre[0] + sign * turned[0],
    centre[1] + sign * turned[1],
    centre[2] + sign * turned[2],
  ]
  return { ends: [end(1), end(-1)] as const, radius: part.radius * body.scale }
}

/** How high part `k`'s capsule reaches along the up (`sign` 1), or how low (`sign` -1). */
function reach(body: Body, k: number, sign: 1 | -1) {
  const { ends, radius } = capsuleOf(body, k)
  const a = dotVector3(ends[0], body.up),
    b = dotVector3(ends[1], body.up)
  return sign > 0 ? Math.max(a, b) + radius : Math.min(a, b) - radius
}

/** The part of `role` that hangs from part `parent`, or -1. */
const childOf = (parts: readonly RagdollPart[], parent: number, role: RagdollRole) =>
  parts.findIndex((part) => part.parent === parent && part.role === role)

/** Each limb of the chain of `roles` — its first part's role, its child's, and its grandchild's
 *  where it has one —: its parts by rank, two or three. A first part alone is no limb. */
function limbs(
  parts: readonly RagdollPart[],
  roles: readonly [RagdollRole, RagdollRole, RagdollRole],
) {
  const found: number[][] = []
  parts.forEach((part, top) => {
    if (part.role !== roles[0]) return
    const middle = childOf(parts, top, roles[1])
    if (middle < 0) return
    const end = childOf(parts, middle, roles[2])
    found.push(end < 0 ? [top, middle] : [top, middle, end])
  })
  return found
}

/** The mean of `values`; `fallback` for none. */
const mean = (values: readonly number[], fallback: number) =>
  values.length ? sum(values) / values.length : fallback

/** The joint of part `k` at rest. */
const jointOf = (body: Body, k: number) => placed(body, k, body.parts[k].joint.position)

/** `limb` down its joints, from its first part's to its last part's. */
function jointed(body: Body, limb: readonly number[]) {
  let length = 0
  for (let k = 1; k < limb.length; k++)
    length += distanceVector3(jointOf(body, limb[k - 1]), jointOf(body, limb[k]))
  return length
}

/** A leg (its parts from the hip's): down its joints, then from its last one to the sole of the
 *  part it ends with — its foot's, its calf's with no foot. */
function legLength(body: Body, leg: readonly number[]) {
  const last = leg[leg.length - 1]
  return jointed(body, leg) + dotVector3(jointOf(body, last), body.up) - reach(body, last, -1)
}

/** An arm (its parts from the shoulder's): down its joints, then from its last one to the tip of
 *  the part it ends with — its hand's, its forearm's with no hand. */
function armLength(body: Body, arm: readonly number[]) {
  const last = arm[arm.length - 1],
    from = jointOf(body, last)
  const { ends, radius } = capsuleOf(body, last)
  const tip = Math.max(distanceVector3(from, ends[0]), distanceVector3(from, ends[1])) + radius
  return jointed(body, arm) + tip
}

/** The measures of `body` at rest, metres (`RagdollMeasures`). */
export function measureBody(body: Body): RagdollMeasures {
  const { parts } = body
  let top = -Infinity,
    head = -Infinity,
    low = Infinity
  parts.forEach((part, k) => {
    const high = reach(body, k, 1)
    top = Math.max(top, high)
    if (part.role === 'head') head = Math.max(head, high)
    low = Math.min(low, reach(body, k, -1))
  })
  const height = (head > -Infinity ? head : top) - low
  const legs = limbs(parts, ['thigh', 'calf', 'foot']).map((leg) => legLength(body, leg))
  const arms = limbs(parts, ['upperArm', 'lowerArm', 'hand']).map((arm) => armLength(body, arm))
  return {
    height,
    leg: mean(legs, RAGDOLL_PROPORTIONS.leg * height),
    arm: mean(arms, RAGDOLL_PROPORTIONS.arm * height),
  }
}

/** The least and the most a part's mass is of its parent's once Jolt evens them. */
const MASS_RATIO = [0.8, 1.2] as const

/** Each part's mass as the module runs `asset`'s, kg — evened along the chain from its root
 *  (`RagdollSettings::Stabilize`): its ratio to the root's the product of each part-to-parent
 *  ratio along its chain, each held within `MASS_RATIO`, the total mass kept. What a body's centre
 *  of mass is weighed by, as the simulation weighs it. */
export function evenedMasses(asset: RagdollAsset) {
  const { parts } = asset
  const ratios = parts.map(() => 1)
  parts.forEach((part, k) => {
    if (part.parent < 0) return
    const ratio = part.mass / parts[part.parent].mass
    ratios[k] = ratios[part.parent] * clamp(ratio, MASS_RATIO[0], MASS_RATIO[1])
  })
  const total = parts.reduce((all, part) => all + part.mass, 0)
  const unit = total / sum(ratios)
  return ratios.map((ratio) => ratio * unit)
}
