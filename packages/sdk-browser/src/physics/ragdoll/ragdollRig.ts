/**
 * A ragdoll's rig on its skeleton (`ragdollSkeleton.ts`): the bones its parts' frames hang from —
 * each part's bone and every node above it, parents first —, their scene nodes, the parts' frames
 * at rest, and the RAGDOLL words that make it (`ragdollLayout.ts`). Made once a ragdoll is made in
 * a world; nothing here runs per frame.
 */
import { NO_INDEX } from '../../../../math/src/constants.ts'
import {
  conjugateQuaternion,
  multiplyQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import type {
  RagdollAsset,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
  RAGDOLL_ROLE,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { Frame } from './ragdollFrames.ts'
import type { RagdollSkeleton } from './ragdollSkeleton.ts'

/** Scratch of the joint frames: a vector and two turns. */
const moved = new Float64Array(3),
  inverse = new Float64Array(4),
  relative = new Float64Array(4)

type AssetPart = RagdollAsset['parts'][number]

/** `axis` of a part turned from its frame (`q`) into its parent's (`inverse` of the parent's),
 *  written at `at` of `floats`. */
function axisInto(floats: Float32Array, at: number, q: Float64Array, axis: readonly number[]) {
  multiplyQuaternion(relative, inverse, q)
  rotateByQuaternion(moved, relative, axis[0], axis[1], axis[2])
  floats.set(moved, at)
}

/** The joint of `part` (frame `self` at rest) in the frame of its parent's (`parent`), at `scale`,
 *  written at `at` of `f`: its position, twist axis and plane axis. */
function jointOnParent(
  f: Float32Array,
  at: number,
  part: AssetPart,
  self: Frame,
  parent: Frame,
  scale: number,
) {
  const { position, twistAxis, planeAxis } = part.joint
  rotateByQuaternion(moved, self.q, position[0] * scale, position[1] * scale, position[2] * scale)
  conjugateQuaternion(inverse, parent.q)
  const [x, y, z] = [0, 1, 2].map((i) => self.p[i] + moved[i] - parent.p[i])
  rotateByQuaternion(moved, inverse, x, y, z)
  f.set(moved, at)
  axisInto(f, at + 3, self.q, twistAxis)
  axisInto(f, at + 6, self.q, planeAxis)
}

/** Part `k`'s RAGDOLL words into `words` (`f` its float view): its body slot `engine`, its capsule
 *  and joint at `scale` from its frame at rest (`frames`, by part), its frame `now`, its role and
 *  side (what the reflexes find it by). */
function writePart(
  words: Uint32Array,
  f: Float32Array,
  k: number,
  from: {
    part: AssetPart
    engine: number
    frames: readonly Frame[]
    scale: number
    now: Float32Array
  },
) {
  const { part, engine, frames, scale, now } = from
  const o = k * RAGDOLL_PART_WORDS,
    A = RAGDOLL_PART_AT,
    { joint } = part,
    self = frames[k]
  words[o + A.engine] = engine
  words[o + A.parent] = part.parent < 0 ? NO_INDEX : part.parent
  f[o + A.mass] = part.mass
  f.set([part.radius * scale, part.halfHeight * scale], o + A.capsule)
  f.set([...part.center.map((v) => v * scale), ...part.rotation], o + A.capsule + 2)
  jointOnParent(f, o + A.jointOnParent, part, self, frames[part.parent] ?? self, scale)
  f.set(
    joint.position.map((v) => v * scale),
    o + A.jointOnPart,
  )
  f.set([...joint.twistAxis, ...joint.planeAxis], o + A.jointOnPart + 3)
  f.set([joint.normalHalfCone, joint.planeHalfCone, joint.twistMin, joint.twistMax], o + A.limits)
  f.set([...self.p, ...self.q], o + A.rest)
  words[o + A.role] = RAGDOLL_ROLE[part.role as RagdollRole] // a role the asset's check took
  f[o + A.side] = part.side
  f.set(now.subarray(k * PART_POSE_WORDS, (k + 1) * PART_POSE_WORDS), o + A.now)
}

/**
 * The rig of `asset` on `skeleton`, its lengths at `scale` (its root's world scale at the make: the
 * asset is in metres for the root at scale 1), its frames at rest turned as the bones' top parent
 * stands now (`turn`, its world quaternion): its up is the world's, which a fall is measured along.
 */
export function createRagdollRig(
  skeleton: RagdollSkeleton,
  asset: RagdollAsset,
  scale: number,
  turn: ArrayLike<number>,
) {
  const {
    nodes,
    parentAt,
    at: partAt,
    rest: frames,
  } = skeleton.chain(asset.parts.map(({ bone }) => bone))
  const partOf = new Int32Array(nodes.length).fill(-1)
  partAt.forEach((c, part) => (partOf[c] = part))
  // A part's frame at rest is its bone's without its scale, at the root's world scale, turned.
  for (const { p, q } of frames) {
    rotateByQuaternion(moved, turn, p[0] * scale, p[1] * scale, p[2] * scale)
    p.set(moved)
    multiplyQuaternion(q, turn, q)
  }
  return {
    asset,
    /** Each bone's parent among the bones parts hang from, parents first (-1: the root); each
     *  part's bone among them, and each one's part (-1: none). */
    parentAt,
    partAt,
    partOf,
    /** Each bone's scene node, as a page, a clip and the physics move it
     *  (`RagdollSkeleton.node`). */
    nodes,
    /** The RAGDOLL words of its parts (`RAGDOLL_PART_WORDS` each), their bodies in the slots of
     *  `engines`, each now at its frame of `now` (`PART_POSE_WORDS` a part, in the world). */
    words(engines: readonly number[], now: Float32Array) {
      const out = new Uint32Array(asset.parts.length * RAGDOLL_PART_WORDS),
        f = new Float32Array(out.buffer)
      asset.parts.forEach((part, k) =>
        writePart(out, f, k, { part, engine: engines[k], frames, scale, now }),
      )
      return out
    },
  }
}

/** A ragdoll's rig on its skeleton (`createRagdollRig`). */
export type RagdollRig = ReturnType<typeof createRagdollRig>
