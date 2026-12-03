/**
 * A ragdoll's rig on its skeleton (`ragdollSkeleton.ts`): the bones its parts' frames hang from —
 * each part's bone and every node above it, parents first —, their scene nodes, the parts' frames
 * at rest, and the RAGDOLL words that make it (`ragdollLayout.ts`). Made once a ragdoll is made in
 * a world; nothing here runs per frame.
 */
import { NO_INDEX } from '../../../../math/src/constants.ts'
import {
  axisAngleQuaternion,
  conjugateQuaternion,
  multiplyQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { crossVector3 } from '../../../../math/src/vector/vector.ts'
import type {
  RagdollAsset,
  RagdollRole,
  RagdollSoftLimit,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
  RAGDOLL_ROLE,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import type { Frame } from './ragdollFrames.ts'
import { partMasses } from './ragdollMeasures.ts'
import type { RagdollSkeleton } from './ragdollSkeleton.ts'

/** Scratch of the joint frames: a vector, two turns, the axes at the middle of the swing cone, its
 *  normal axis and the turn there, about the plane axis and about the normal axis. */
const moved = new Float64Array(3),
  inverse = new Float64Array(4),
  relative = new Float64Array(4)
const twist = new Float64Array(3),
  plane = new Float64Array(3),
  normal = new Float64Array(3),
  middle = new Float64Array(4),
  aboutNormal = new Float64Array(4)

type AssetPart = RagdollAsset['parts'][number]
/** The soft limit of a joint that has none: a margin of 0. */
const NO_SOFT: RagdollSoftLimit = { margin: 0, frequency: 0, damping: 0 }

/** `joint`'s limits into `f` at `at` — `normal half cone, plane half cone, twist min, twist max` —
 *  and its soft limit at `soft` — `margin, frequency, damping`, none a margin of 0 —: as RAGDOLL
 *  makes them and RAGDOLL_LIMITS sets them in place. */
export function limitsInto(f: Float32Array, at: number, soft: number, joint: AssetPart['joint']) {
  f[at] = joint.normalHalfCone
  f[at + 1] = joint.planeHalfCone
  f[at + 2] = joint.twistMin
  f[at + 3] = joint.twistMax
  const { margin, frequency, damping } = joint.soft ?? NO_SOFT
  f[soft] = margin
  f[soft + 1] = frequency
  f[soft + 2] = damping
}

/** `axis` of a part turned from its frame (`q`) into its parent's (`inverse` of the parent's),
 *  into `out`. */
function axisInto(out: Float64Array, q: Float64Array, axis: ArrayLike<number>) {
  multiplyQuaternion(relative, inverse, q)
  rotateByQuaternion(out, relative, axis[0], axis[1], axis[2])
}

/** The joint's twist and plane axes at the middle of its swing cone, in its part's bone frame at
 *  rest (`RagdollJoint.planeCentre`, `normalCentre`): turned by `R(planeAxis, planeCentre) ·
 *  R(n, normalCentre)`, `n = twistAxis × planeAxis`, into `twist` and `plane`. Neither given,
 *  the axes as they are. */
function centredAxes({
  twistAxis,
  planeAxis,
  planeCentre = 0,
  normalCentre = 0,
}: AssetPart['joint']) {
  if (!planeCentre && !normalCentre) return { twist: twistAxis, plane: planeAxis }
  crossVector3(normal, twistAxis, planeAxis)
  axisAngleQuaternion(middle, planeAxis, planeCentre)
  multiplyQuaternion(middle, middle, axisAngleQuaternion(aboutNormal, normal, normalCentre))
  rotateByQuaternion(twist, middle, twistAxis[0], twistAxis[1], twistAxis[2])
  rotateByQuaternion(plane, middle, planeAxis[0], planeAxis[1], planeAxis[2])
  return { twist, plane }
}

/** The joint of `part` (frame `self` at rest) in the frame of its parent's (`parent`), at `scale`,
 *  written at `at` of `f`: its position, twist axis and plane axis, the axes at the middle of its
 *  swing cone (`centredAxes`), where the module's limits stand. */
function jointOnParent(
  f: Float32Array,
  at: number,
  part: AssetPart,
  self: Frame,
  parent: Frame,
  scale: number,
) {
  const { position } = part.joint
  rotateByQuaternion(moved, self.q, position[0] * scale, position[1] * scale, position[2] * scale)
  conjugateQuaternion(inverse, parent.q)
  const [x, y, z] = [0, 1, 2].map((i) => self.p[i] + moved[i] - parent.p[i])
  rotateByQuaternion(moved, inverse, x, y, z)
  f.set(moved, at)
  const centred = centredAxes(part.joint)
  axisInto(moved, self.q, centred.twist)
  f.set(moved, at + 3)
  axisInto(moved, self.q, centred.plane)
  f.set(moved, at + 6)
}

/** Part `k`'s RAGDOLL words into `words` (`f` its float view): its body slot `engine`, its `mass`
 *  as the module runs it (`partMasses`) and its flesh's own, the asset's, its capsule and joint at `scale` from its frame at rest
 *  (`frames`, by part), its frame `now` and where the animation holds it (`targets`), its role and side (what the reflexes find it by), its joint's
 *  limits and soft limit (`limitsInto`), and the engine id of the body it goes on from (`was`). */
function writePart(
  words: Uint32Array,
  f: Float32Array,
  k: number,
  from: {
    part: AssetPart
    mass: number
    engine: number
    was: number
    frames: readonly Frame[]
    scale: number
    now: Float32Array
    targets: Float32Array
  },
) {
  const { part, mass, engine, was, frames, scale, now, targets } = from
  const o = k * RAGDOLL_PART_WORDS,
    A = RAGDOLL_PART_AT,
    { joint } = part,
    self = frames[k]
  words[o + A.engine] = engine
  words[o + A.parent] = part.parent < 0 ? NO_INDEX : part.parent
  f[o + A.mass] = mass
  f[o + A.flesh] = part.mass
  f.set([part.radius * scale, part.halfHeight * scale], o + A.capsule)
  f.set([...part.center.map((v) => v * scale), ...part.rotation], o + A.capsule + 2)
  jointOnParent(f, o + A.jointOnParent, part, self, frames[part.parent] ?? self, scale)
  f.set(
    joint.position.map((v) => v * scale),
    o + A.jointOnPart,
  )
  f.set([...joint.twistAxis, ...joint.planeAxis], o + A.jointOnPart + 3)
  limitsInto(f, o + A.limits, o + A.soft, joint)
  f.set([...self.p, ...self.q], o + A.rest)
  words[o + A.role] = RAGDOLL_ROLE[part.role as RagdollRole] // a role the asset's check took
  f[o + A.side] = part.side
  f.set(now.subarray(k * PART_POSE_WORDS, (k + 1) * PART_POSE_WORDS), o + A.now)
  f.set(targets.subarray(k * PART_POSE_WORDS, (k + 1) * PART_POSE_WORDS), o + A.target)
  words[o + A.was] = was
}

/**
 * The rig of `asset` on `skeleton` under `root`, its lengths at `scale` (its root's world scale at
 * the make: the asset is in metres for the root at scale 1), its frames at rest turned as the frame
 * they are in stands now (`top`, its world quaternion): its up is the world's, which a fall is
 * measured along.
 */
export function createRagdollRig(
  skeleton: RagdollSkeleton,
  asset: RagdollAsset,
  scale: number,
  root: Object3D,
) {
  const {
    nodes,
    parentAt,
    at: partAt,
    rest: frames,
  } = skeleton.chain(asset.parts.map(({ bone }) => bone))
  const partOf = new Int32Array(nodes.length).fill(-1)
  partAt.forEach((c, part) => (partOf[c] = part))
  const masses = partMasses(asset)
  // The frame the rests are in: the first bone's parent (`RagdollSkeleton.chain`), else the root.
  const top = nodes[0].parent ?? root,
    turn = worldPoseOf(top).quaternion
  // A part's frame at rest is its bone's without its scale, at the root's world scale, turned.
  for (const { p, q } of frames) {
    rotateByQuaternion(moved, turn, p[0] * scale, p[1] * scale, p[2] * scale)
    p.set(moved)
    multiplyQuaternion(q, turn, q)
  }
  return {
    asset,
    /** Its root's world scale at the make: what its asset's metres are multiplied by. */
    scale,
    /** Each part's mass as the module runs it, kg (`partMasses`): what its bodies move by and its
     *  centre of mass is weighed by. */
    masses,
    /** The node the bones hang from: the frame of their rests, the world of their pose. */
    top,
    /** Each part's frame at rest, at `scale`, turned (`turn`): what its body is measured from
     *  (`ragdollMeasures.ts`). */
    rest: frames as readonly Frame[],
    /** Each bone's parent among the bones parts hang from, parents first (-1: the root); each
     *  part's bone among them, and each one's part (-1: none). */
    parentAt,
    partAt,
    partOf,
    /** Each bone's scene node, as a page, a clip and the physics move it
     *  (`RagdollSkeleton.node`). */
    nodes,
    /** The RAGDOLL words of its parts (`RAGDOLL_PART_WORDS` each), their bodies in the slots of
     *  `engines`, each now at its frame of `now` and held by the animation at its frame of
     *  `targets`, `now`'s unless given (`PART_POSE_WORDS` a part, in the world), going on from the
     *  body whose engine id `was` holds at its rank (`RAGDOLL_PART_AT.was`; none unless given). */
    words(engines: readonly number[], now: Float32Array, targets = now, was?: readonly number[]) {
      const out = new Uint32Array(asset.parts.length * RAGDOLL_PART_WORDS),
        f = new Float32Array(out.buffer)
      asset.parts.forEach((part, k) => {
        const from = { part, mass: masses[k], engine: engines[k], was: was?.[k] ?? NO_INDEX }
        writePart(out, f, k, { ...from, frames, scale, now, targets })
      })
      return out
    },
  }
}

/** A ragdoll's rig on its skeleton (`createRagdollRig`). */
export type RagdollRig = ReturnType<typeof createRagdollRig>
