/**
 * A ragdoll's rig on its model: the bones its parts' frames hang from — each part's bone and every
 * ancestor of it, parents first —, their scene nodes (`LoadedModel.bone`), the parts' frames at
 * rest, and the RAGDOLL words that make it (`ragdollLayout.ts`). Made once a ragdoll is made in a
 * world; nothing here runs per frame.
 */
import { NO_INDEX } from '../../../../math/src/constants.ts'
import {
  conjugateQuaternion,
  multiplyQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
  RAGDOLL_ROLE,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import type { ModelBone } from '../../session/world/models/modelSkeleton.ts'
import { compose, createFrames, type Frame } from './ragdollFrames.ts'

/** The bones of `asset`'s parts and of every ancestor of them, by rank, parents first. */
function chainOf(asset: RagdollAsset, byRank: ReadonlyMap<number, ModelBone>) {
  const depth = (rank: number) => {
    let d = 0
    for (let at = byRank.get(rank); at && at.parent >= 0; at = byRank.get(at.parent)) d++
    return d
  }
  const held = new Set<number>()
  for (const { bone } of asset.parts)
    for (let rank = bone; rank >= 0 && !held.has(rank); rank = byRank.get(rank)?.parent ?? -1)
      held.add(rank)
  return [...held].sort((a, b) => depth(a) - depth(b) || a - b)
}

/** The frame of each bone of `chain` at rest in the model's frame, its scale kept. */
function restFrames(chain: readonly number[], byRank: ReadonlyMap<number, ModelBone>) {
  const frames = createFrames(chain.length + 1),
    local = frames.at[chain.length]
  chain.forEach((rank, c) => {
    const bone = byRank.get(rank)!
    local.p.set(bone.position)
    local.q.set(bone.quaternion)
    local.s.set(bone.scale)
    const parent = chain.indexOf(bone.parent)
    if (parent >= 0) return compose(frames.at[c], frames.at[parent], local)
    frames.at[c].p.set(local.p)
    frames.at[c].q.set(local.q)
    frames.at[c].s.set(local.s)
  })
  return frames
}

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
  words[o + A.role] = RAGDOLL_ROLE[part.role]
  f[o + A.side] = part.side
  f.set(now.subarray(k * PART_POSE_WORDS, (k + 1) * PART_POSE_WORDS), o + A.now)
}

/**
 * The rig of `asset` on `model`, its lengths at `scale` (the model's world scale at the make: the
 * asset is in metres for the model at scale 1), its frames at rest turned as the bones' top parent
 * stands now (`turn`, its world quaternion): its up is the world's, which a fall is measured along.
 */
export function createRagdollRig(
  model: LoadedModel,
  asset: RagdollAsset,
  scale: number,
  turn: ArrayLike<number>,
) {
  const byRank = new Map(model.skeleton.bones.map((bone) => [bone.index, bone]))
  const chain = chainOf(asset, byRank)
  const partAt = Int32Array.from(asset.parts, ({ bone }) => chain.indexOf(bone))
  const partOf = new Int32Array(chain.length).fill(-1)
  partAt.forEach((c, part) => (partOf[c] = part))
  const rest = restFrames(chain, byRank)
  // A part's frame at rest is its bone's without its scale, at the model's world scale, turned.
  const frames = asset.parts.map((_, k) => rest.at[partAt[k]])
  for (const { p, q } of frames) {
    rotateByQuaternion(moved, turn, p[0] * scale, p[1] * scale, p[2] * scale)
    p.set(moved)
    multiplyQuaternion(q, turn, q)
  }
  return {
    asset,
    /** The bones parts hang from by rank, parents first; each one's parent among them (-1: the
     *  model); each part's bone among them, and each one's part (-1: none). */
    chain,
    parentAt: Int32Array.from(chain, (rank) => chain.indexOf(byRank.get(rank)!.parent)),
    partAt,
    partOf,
    /** Each bone's scene node, as a page, a clip and the physics move it (`LoadedModel.bone`). */
    nodes: chain.map((rank) => model.bone(rank)!) as Object3D[],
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

/** A ragdoll's rig on its model (`createRagdollRig`). */
export type RagdollRig = ReturnType<typeof createRagdollRig>
