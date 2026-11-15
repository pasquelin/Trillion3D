/**
 * A ragdoll's body measured at rest (`RagdollMeasures`, `Ragdoll.measures`): what its tuning's
 * lengths are counted in (`RAGDOLL_TUNING`'s legs, arms and heights). Read from its rig's frames at
 * rest (`ragdollRig.ts`), at its root's scale, along its model's up: a leg from a hip's joint down
 * its knee's and its ankle's to the sole of its foot, an arm from a shoulder's joint down its
 * elbow's and its wrist's to its hand's tip, its height from its lowest capsule to the top of its
 * head. A leg with no foot ends at its calf's sole, an arm with no hand at its forearm's tip. A
 * limb the body lacks — no thigh with a calf, no upper arm with a forearm — is a person's share of
 * its height (`RAGDOLL_PROPORTIONS`), and a body with no head is as tall as its capsules. Where its
 * soles stand from its root part — under it (`stand`), ahead of it along its front (`toe`) — is
 * read from the same rest, and so are the pairs of its parts its make keeps apart (`pairsApart`);
 * its parts' masses as the module runs them (`partMasses`) are read from its asset alone. Once a
 * make: nothing here runs per frame.
 */
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { sum } from '../../../../math/src/scalar/quantile.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import {
  crossVector3,
  distanceVector3,
  dotVector3,
  normalizeVector3OrZero,
  subVector3,
} from '../../../../math/src/vector/vector.ts'
import type {
  RagdollAsset,
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_PROPORTIONS,
  type RagdollBodyMeasures,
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

/** A body's parts at rest, its up left out: what its capsules are placed by. */
type AtRest = Pick<Body, 'parts' | 'rest' | 'scale'>

/** `local`, in part `k`'s bone frame without its scale, where it stands in the rest frames. */
function placed({ rest, scale }: AtRest, k: number, local: readonly number[]): Vec {
  const { p, q } = rest[k]
  rotateByQuaternion(turned, q, local[0] * scale, local[1] * scale, local[2] * scale)
  return [p[0] + turned[0], p[1] + turned[1], p[2] + turned[2]]
}

/** Part `k`'s capsule at rest: the centres of its two caps, and its radius. */
function capsuleOf(body: AtRest, k: number) {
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
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : fallback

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

/** The body's front at rest, a unit way: its up across the line from its left thigh to its right
 *  one — its upper arms', with no thighs —; `null` with neither pair. */
function frontOf(body: Body): Vec | null {
  const front: Vec = [0, 0, 0]
  for (const role of ['thigh', 'upperArm'] as const) {
    const left = body.parts.findIndex((part) => part.role === role && part.side === -1),
      right = body.parts.findIndex((part) => part.role === role && part.side === 1)
    if (left < 0 || right < 0) continue
    crossVector3(front, body.up, subVector3(front, body.rest[right].p, body.rest[left].p))
    normalizeVector3OrZero(front, front, 1e-12)
    return front
  }
  return null
}

/** How far ahead of the root part's origin, along `front`, the front of the soles reaches at
 *  rest: its feet's capsules, its calves' with no foot; 0 with neither, or no front. */
function toeOf(body: Body, front: Vec | null) {
  const { parts } = body
  if (!front) return 0
  const sole = parts.some((part) => part.role === 'foot') ? 'foot' : 'calf'
  const from = dotVector3(body.rest[0].p, front)
  let toe = 0
  parts.forEach((part, k) => {
    if (part.role !== sole) return
    const { ends, radius } = capsuleOf(body, k)
    toe = Math.max(
      toe,
      Math.max(dotVector3(ends[0], front), dotVector3(ends[1], front)) + radius - from,
    )
  })
  return toe
}

/** Scratch of `segmentsDistance2`: the two segments' ways, and from the second's start to the
 *  first's. */
const way1: Vec = [0, 0, 0],
  way2: Vec = [0, 0, 0],
  apart: Vec = [0, 0, 0]
/** A segment's squared length under which it is a point, m². */
const POINT = 1e-12

/** The squared distance between the segments from `p1` to `q1` and from `p2` to `q2`, m²: between
 *  their closest points, each within its segment's ends — a segment of no length a point. */
function segmentsDistance2(p1: Vec, q1: Vec, p2: Vec, q2: Vec) {
  subVector3(way1, q1, p1)
  subVector3(way2, q2, p2)
  subVector3(apart, p1, p2)
  const a = dotVector3(way1, way1),
    e = dotVector3(way2, way2),
    f = dotVector3(way2, apart),
    c = dotVector3(way1, apart),
    b = dotVector3(way1, way2)
  let s = 0,
    t = 0
  if (a <= POINT && e > POINT) t = clamp(f / e, 0, 1)
  else if (a > POINT && e <= POINT) s = clamp(-c / a, 0, 1)
  else if (a > POINT) {
    // The closest points of their lines, each brought back within its segment in turn.
    const across = a * e - b * b
    s = across > 0 ? clamp((b * f - c * e) / across, 0, 1) : 0
    t = (b * s + f) / e
    if (t < 0 || t > 1) {
      t = clamp(t, 0, 1)
      s = clamp((b * t - c) / a, 0, 1)
    }
  }
  let sum = 0
  for (let i = 0; i < 3; i++) {
    const gap = p1[i] + way1[i] * s - (p2[i] + way2[i] * t)
    sum += gap * gap
  }
  return sum
}

/**
 * The pairs of `body`'s parts its make keeps from meeting each other (`Ragdoll.partsApart`), by
 * rank, the lower first: each part and its parent, and each two whose capsules touch or overlap at
 * rest — Jolt's `DisableParentChildCollisions` over the rest pose, as the module makes the ragdoll
 * (`ragdoll.cpp` `settle`), to its tolerance on a pair that just touches.
 */
export function pairsApart(body: AtRest) {
  const { parts } = body
  const capsules = parts.map((_, k) => capsuleOf(body, k))
  const pairs: [number, number][] = []
  for (let a = 0; a < parts.length; a++)
    for (let b = a + 1; b < parts.length; b++) {
      const [one, other] = [capsules[a], capsules[b]]
      const reach = one.radius + other.radius
      const jointed = parts[b].parent === a || parts[a].parent === b
      if (jointed || segmentsDistance2(...one.ends, ...other.ends) <= reach * reach)
        pairs.push([a, b])
    }
  return pairs
}

/** The measures of `body` at rest, metres (`RagdollBodyMeasures`). */
export function measureBody(body: Body): RagdollBodyMeasures {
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
    stand: dotVector3(body.rest[0].p, body.up) - low,
    toe: toeOf(body, frontOf(body)),
  }
}

/** @internal The parts' masses of `asset`, kg, each held within `least` and `most` times its parent's along
 *  its chain from the root — its ratio to the root's the product of each part-to-parent ratio so
 *  held —, their total kept: at 0.8 and 1.2, Jolt's own evening (`RagdollSettings::Stabilize`). */
export function chainMasses(asset: RagdollAsset, least: number, most: number) {
  const { parts } = asset
  const ratios = parts.map(() => 1)
  parts.forEach((part, k) => {
    if (part.parent < 0) return
    ratios[k] = ratios[part.parent] * clamp(part.mass / parts[part.parent].mass, least, most)
  })
  const unit = sum(parts.map((part) => part.mass)) / sum(ratios)
  return ratios.map((ratio) => ratio * unit)
}

/** @internal How many times lighter or heavier than its parent a part is simulated at most (read by
 *  `partMasses`, and by name by `ragdollStability.test.ts`): a person's own —
 *  a hand of 0.4 kg on its forearm of 1.5, its arm of 4.1 on a chest of 12 — strain the solver's
 *  joints, struck or hung, past what Jolt's own evening (each part within 0.8 and 1.2 of its
 *  parent's, a hand eight times its flesh) did at the world's solve; held within twice, at
 *  `muscle.velocitySteps` 20 and `positionSteps` 4, they strain less down stairs and struck, near
 *  it hung, at masses nearer the flesh (`ragdollStability.test.ts`). */
export const MASS_RATIO = 2

/** Each part's mass as the module runs `asset`'s, kg — the page writes it so (`ragdollRig.ts`) —:
 *  its own, held within `MASS_RATIO` of its parent's along its chain, the total kept
 *  (`chainMasses`). What its bodies move by and a body's centre of mass is weighed by. */
export const partMasses = (asset: RagdollAsset) => chainMasses(asset, 1 / MASS_RATIO, MASS_RATIO)
