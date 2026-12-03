/**
 * Bodies that are no person, built as `ragdollHumanoid.fixture.ts` builds its humanoid
 * (`ragdollModel.fixture.ts`), their parts the roles the asset compiler gives a creature's
 * (`roles/topology/animal.rs`) and their joints its kind's ranges (`anatomy.rs`): a quadruped with
 * a tail, its stifles bending back, its hocks and elbows forward, its carpi back, its tail a chain
 * of cones; and a bird on two legs, its tail behind it, its wings folding at the elbow forward and
 * at the wrist back. Every bone unturned: each joint's frame is its part's own at rest, its cone's
 * middle turned about its plane axis alone (`planeCentre`). Facing -z, its right +x; metres,
 * kilograms, radians.
 */
import { DEG2RAD as DEG } from '../../../../math/src/constants.ts'
import type { RagdollRole } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { capsulePart, modelOf, POINTING, treeOf, type Limits } from './ragdollModel.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A cone of `half` every way, its twist `twist` each way: a trunk's, a tail's, a wing's root. */
const cone = (half: number, twist = 10 * DEG): Limits => ({
  normalHalfCone: half,
  planeHalfCone: half,
  twistMin: -twist,
  twistMax: twist,
})
/** A hinge about its plane axis from `from` to `to`, degrees: its cone's middle turned about that
 *  axis, 5° aside, 10° of twist. */
const hinge = (from: number, to: number): Limits => ({
  ...cone(5 * DEG),
  planeHalfCone: ((to - from) / 2) * DEG,
  planeCentre: ((from + to) / 2) * DEG,
})
/** `limits` on the other side: its hinge's middle the other way about the same plane axis. */
const mirrored = (limits: Limits): Limits =>
  limits.planeCentre === undefined ? limits : { ...limits, planeCentre: -limits.planeCentre }

/** A bone: its name, its parent's, its place in its parent's frame, and its part: its role and
 *  side, the way it points, its length, radius and mass, and its joint's limits. */
type Bone = readonly [
  string,
  string | null,
  readonly [number, number, number],
  readonly [RagdollRole, -1 | 0 | 1, keyof typeof POINTING, number, number, number, Limits],
]

/** A trunk's joint: 30° every way, 15° of twist, as `anatomy.rs` holds a part of no role's. */
const TRUNK = cone(30 * DEG, 15 * DEG)
/** A hind leg's joints: its hip forward 70° and back 50°, its stifle bending back to 140°, its
 *  hock forward to 140°. */
const HIND_JOINTS = [hinge(-50, 70), hinge(-140, 1), hinge(-1, 140)]

/** A pair of limbs of three parts of `role`, the left then the right, from the bone `from`: the
 *  first part's joint `first` from `from`'s, each next one `next` from the one before — `x` out to
 *  its side —, each part `length` long pointing `way` (`across`: out to its side), of `masses` and
 *  `radii`, held by the joints `joints`, a part pointing right its hinges' middles turned the other
 *  way about the same plane axis. */
function limbs(
  [from, role, way]: readonly [string, 'foreLeg' | 'hindLeg' | 'wing', 'down' | 'across'],
  [first, next, length]: readonly [Bone[2], Bone[2], number],
  [masses, radii]: readonly [readonly number[], readonly number[]],
  joints: readonly Limits[],
): Bone[] {
  return ([-1, 1] as const).flatMap((side) => {
    const name = (k: number) => `${role}${k}${side < 0 ? 'L' : 'R'}`
    const points = way === 'down' ? 'down' : side < 0 ? 'left' : 'right'
    return [0, 1, 2].map((k): Bone => {
      const [x, y, z] = k ? next : first
      const limits = points === 'right' ? mirrored(joints[k]) : joints[k]
      return [
        name(k),
        k ? name(k - 1) : from,
        [x ? side * x : 0, y, z],
        [role, side, points, length, radii[k], masses[k], limits],
      ]
    })
  })
}

/** A quadruped of some 25 kg, its hips 0.56 m high, its paws on the ground: a dog's build, its
 *  legs' joints as a Labrador's move (Jaegger, Marcellin-Little and Levine 2002) and its tail of
 *  three cones. */
const QUADRUPED: readonly Bone[] = [
  ['hips', null, [0, 0.56, 0.25], ['other', 0, 'front', 0.25, 0.09, 5, TRUNK]],
  ['spine', 'hips', [0, 0, -0.25], ['other', 0, 'front', 0.25, 0.1, 5, TRUNK]],
  ['chest', 'spine', [0, 0, -0.25], ['other', 0, 'front', 0.15, 0.11, 5, TRUNK]],
  ['neck', 'chest', [0, 0.05, -0.15], ['other', 0, 'front', 0.15, 0.05, 1, TRUNK]],
  ['head', 'neck', [0, 0.05, -0.15], ['other', 0, 'front', 0.2, 0.07, 1.5, TRUNK]],
  ['tail0', 'hips', [0, 0.02, 0.12], ['tail', 0, 'back', 0.12, 0.025, 0.15, cone(30 * DEG)]],
  ['tail1', 'tail0', [0, 0, 0.12], ['tail', 0, 'back', 0.12, 0.02, 0.1, cone(30 * DEG)]],
  ['tail2', 'tail1', [0, 0, 0.12], ['tail', 0, 'back', 0.12, 0.015, 0.05, cone(30 * DEG)]],
  ...limbs(
    ['hips', 'hindLeg', 'down'],
    [[0.08, -0.05, 0], [0, -0.17, 0], 0.17],
    [
      [1.2, 0.6, 0.3],
      [0.045, 0.035, 0.03],
    ],
    HIND_JOINTS,
  ),
  // Shoulder forward 50° and back 60°, the elbow bending forward to 145°, the carpus back.
  ...limbs(
    ['chest', 'foreLeg', 'down'],
    [[0.08, -0.05, 0], [0, -0.17, 0], 0.17],
    [
      [1, 0.5, 0.25],
      [0.045, 0.035, 0.03],
    ],
    [hinge(-60, 50), hinge(-1, 145), hinge(-145, 15)],
  ),
]

/** A bird of some 2 kg on two legs of the quadruped's hind leg's joints, its hips 0.3 m high, its
 *  wings spread: each its root a wide cone, its elbow folding forward to 150°, its wrist back to
 *  150° — about a plane axis up, a turn of a left part swings it back. */
const BIRD: readonly Bone[] = [
  ['hips', null, [0, 0.3, 0.05], ['other', 0, 'front', 0.12, 0.05, 0.6, TRUNK]],
  ['chest', 'hips', [0, 0.02, -0.12], ['other', 0, 'front', 0.1, 0.06, 0.6, TRUNK]],
  ['neck', 'chest', [0, 0.04, -0.1], ['other', 0, 'up', 0.1, 0.02, 0.1, TRUNK]],
  ['head', 'neck', [0, 0.1, 0], ['other', 0, 'front', 0.06, 0.03, 0.08, TRUNK]],
  ['tail0', 'hips', [0, 0.01, 0.06], ['tail', 0, 'back', 0.1, 0.02, 0.05, cone(35 * DEG)]],
  ...limbs(
    ['hips', 'hindLeg', 'down'],
    [[0.04, -0.03, 0], [0, -0.09, 0], 0.09],
    [
      [0.08, 0.05, 0.03],
      [0.02, 0.015, 0.01],
    ],
    HIND_JOINTS,
  ),
  ...limbs(
    ['chest', 'wing', 'across'],
    [[0.05, 0.02, 0], [0.1, 0, 0], 0.1],
    [
      [0.04, 0.03, 0.02],
      [0.015, 0.013, 0.011],
    ],
    [cone(60 * DEG, 40 * DEG), hinge(-150, 1), hinge(-1, 150)],
  ),
]

/** The model of `bones` named `name` (`modelOf`), its ragdoll asset a part a bone. */
function creature(name: string, bones: readonly Bone[]) {
  const { root, nodes } = treeOf(bones)
  const parts = bones.map(([, parent, , [role, side, way, length, radius, mass, limits]], k) => {
    const at = [k, parent ? bones.findIndex(([n]) => n === parent) : -1] as const
    return capsulePart(at, [role, side], [way, length, radius, mass], limits)
  })
  return modelOf(name, root, [...nodes.values()], { parts })
}

/** A quadruped with a tail (`QUADRUPED`). */
export const quadruped = () => creature('quadruped', QUADRUPED)
/** A bird (`BIRD`). */
export const bird = () => creature('bird', BIRD)

/**
 * How far part `k`'s joint stands from its limits now (Jolt's, `SwingTwistConstraintPart`): its
 * swing's reach in its cone — the ellipse of its half cones' half sines, 1 on its edge — and how
 * far, radians, its twist stands past its range, 0 within. A creature's joints alone: its parts'
 * bones unturned, its cones' middles about their plane axes.
 */
export function limitsReach(ragdoll: Ragdoll, k: number) {
  const { joint, parent } = ragdoll.asset.parts[k]
  const turned = ragdoll.parts[parent].quaternion.clone().invert()
  turned.multiply(ragdoll.parts[k].quaternion)
  const t = new Vector3().fromArray(joint.twistAxis),
    p = new Vector3().fromArray(joint.planeAxis)
  const centre = new Quaternion().setFromAxisAngle(p, joint.planeCentre ?? 0)
  const middle = t.clone().applyQuaternion(centre)
  // Jolt's normal axis, plane × twist, at the cone's middle.
  const normal = p.clone().cross(middle)
  const now = t.clone().applyQuaternion(turned)
  const swing = new Quaternion().setFromUnitVectors(middle, now)
  const halves = new Vector3(swing.x, swing.y, swing.z)
  const y = halves.dot(normal) / Math.sin(joint.normalHalfCone / 2),
    z = halves.dot(p) / Math.sin(joint.planeHalfCone / 2)
  // Its twist: from its parent's plane axis carried by the swing to its own, about its axis.
  const swung = p.clone().applyQuaternion(swing),
    own = p.clone().applyQuaternion(turned)
  const twist = Math.atan2(swung.clone().cross(own).dot(now), swung.dot(own))
  return {
    swing: Math.hypot(y, z),
    twist: Math.max(0, joint.twistMin - twist, twist - joint.twistMax),
  }
}
