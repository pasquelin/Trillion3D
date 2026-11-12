/**
 * THE SKELETON A RAGDOLL IS MADE ON (`RagdollSkeleton`), as Unreal's physics asset simulates on any
 * skeletal mesh component, each body on the component's bone of its name (`USkeletalMeshComponent::
 * InstantiatePhysicsAsset`): a root node and its bones by rank and by the name their file gives
 * them, whatever the loader made of it (`sourceName`) — what an asset binds its parts by
 * (`ragdollBind.ts`) —, each bone's node and its frame at rest. A compiled model's are its file's
 * nodes at their rest pose (`LoadedModel.skeleton`, `LoadedModel.bone`); any other root's, the
 * joints of the skinned meshes below it, ranked as their skeleton says (`Skeleton.ranks`), at
 * their bind pose — the inverse of their inverse bind matrices, in the root's frame, which their
 * meshes were bound in, as Unreal's reference pose is a mesh's bind pose. Read at each make, check
 * and fit, O(bones): nothing here runs per frame.
 */
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { decomposeMatrix4 } from '../../../../math/src/matrix/matrix4Trs.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { Skeleton } from '../../../../sdk-core/src/world/animation/skeleton.ts'
import { hangsUnder } from '../../../../sdk-core/src/world/object/hangsUnder.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { sourceName } from '../../scene/host/prepared/nodes.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import type { ModelBone, ModelSkeleton } from '../../session/world/models/modelSkeleton.ts'
import { compose, createFrames, type Frame } from './ragdollFrames.ts'

/** A root and its bones by rank and by name. */
export interface RagdollSkeleton {
  /** What a refusal calls its root. */
  readonly label: string
  /** Whether it has a bone of rank `rank`. */
  has(rank: number): boolean
  /** The ranks of its bones their file names `name` (`sourceName`), ascending: what an asset's
   *  part binds by (`RagdollPart.boneName`), whatever the loader's rule made of the name. */
  named(name: string): readonly number[]
  /** The rank of the nearest bone above bone `rank`; -1 for none. */
  parentOf(rank: number): number
  /** The scene node of bone `rank`, which a clip and the ragdoll pose; `null` for none. */
  node(rank: number): Object3D | null
  /** The bones of `ranks` (each one a rank it has): `nodes`, each and every node above it below
   *  the root, parents first; each one's parent among them (`parentAt`, -1 for the frame `rest` is
   *  in, the first one's parent's); each rank's bone among them (`at`), and its frame at rest in
   *  that frame, its scale kept (`rest`). */
  chain(ranks: readonly number[]): {
    nodes: Object3D[]
    parentAt: Int32Array
    at: Int32Array
    rest: Frame[]
  }
}

/** The ragdoll `root` carries: a compiled model's own (`skeleton.ragdoll`), else none. */
export const ownAsset = (root: Object3D): RagdollAsset | null =>
  isLoadedModel<LoadedModel>(root) ? root.skeleton.ragdoll : null

/** The bones of `ranks` and of every ancestor of them, by rank, parents first. */
function chainOf(ranks: readonly number[], byRank: ReadonlyMap<number, ModelBone>) {
  const depth = (rank: number) => {
    let d = 0
    for (let at = byRank.get(rank); at && at.parent >= 0; at = byRank.get(at.parent)) d++
    return d
  }
  const held = new Set<number>()
  for (const bone of ranks)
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

/** The ranks of `bones` by name, ascending. */
function ranksByName(bones: { name: string; rank: number }[]) {
  const named = new Map<string, number[]>()
  for (const { name, rank } of bones.sort((a, b) => a.rank - b.rank)) {
    const ranks = named.get(name)
    if (ranks) ranks.push(rank)
    else named.set(name, [rank])
  }
  return named
}

const noRanks: readonly number[] = []
/** Each compiled skeleton's bones by the names their file gives them, read once a record
 *  (`ranksByName`). */
const namesOf = new WeakMap<ModelSkeleton, ReadonlyMap<string, readonly number[]>>()

/** `model`'s bones by the names their file gives them (`sourceName`), not those its loader made
 *  of them (`ModelBone.name`). */
function modelNames(model: LoadedModel) {
  const { skeleton } = model
  let names = namesOf.get(skeleton)
  if (!names) {
    const named = skeleton.bones.map(({ index }) => ({
      name: sourceName(model._graphNodeAt(index)!),
      rank: index,
    }))
    namesOf.set(skeleton, (names = ranksByName(named)))
  }
  return names
}

/** A compiled model's skeleton: its file's nodes by rank, at their rest pose. */
function modelBones(model: LoadedModel): RagdollSkeleton {
  const byRank = new Map(model.skeleton.bones.map((bone) => [bone.index, bone])),
    byName = modelNames(model)
  return {
    label: `Model ${model.name || model.record.manifestUrl}`,
    has: (rank) => byRank.has(rank),
    named: (name) => byName.get(name) ?? noRanks,
    parentOf: (rank) => byRank.get(rank)?.parent ?? -1,
    node: (rank) => model.bone(rank),
    chain(ranks) {
      const chain = chainOf(ranks, byRank),
        rest = restFrames(chain, byRank)
      const at = Int32Array.from(ranks, (rank) => chain.indexOf(rank))
      return {
        nodes: chain.map((rank) => model.bone(rank)!),
        parentAt: Int32Array.from(chain, (rank) => chain.indexOf(byRank.get(rank)!.parent)),
        at,
        rest: Array.from(at, (c) => rest.at[c]),
      }
    },
  }
}

/** A bone of skinned meshes: its node, and its inverse bind matrix. */
type Joint = { node: Object3D; inverse: Float64Array }

/** The joints of `skeleton` below `root` into `joints` by rank and `ranks` by node; `RangeError`
 *  for ranks its bones do not match, or that give two bones one rank or one bone two. */
function addJoints(
  root: Object3D,
  label: string,
  skeleton: Skeleton,
  held: { joints: Map<number, Joint>; ranks: Map<Object3D, number> },
) {
  const given = skeleton.ranks,
    { joints, ranks } = held
  if (given && given.length !== skeleton.bones.length)
    throw new RangeError(`${label}: ${given.length} ranks for ${skeleton.bones.length} bones.`)
  skeleton.bones.forEach((node, j) => {
    if (node === root || !hangsUnder(node, root)) return
    const rank = given ? given[j] : j
    if (!Number.isInteger(rank) || rank < 0)
      throw new RangeError(`${label}: bone ${node.name}'s rank ${rank} is no whole number.`)
    const other = joints.get(rank)?.node ?? node,
      was = ranks.get(node) ?? rank
    if (other !== node || was !== rank)
      throw new RangeError(
        `${label}: bone ${node.name} ranked ${rank}, and ${other === node ? was : `bone ${other.name} too`}: one rank a bone.`,
      )
    joints.set(rank, { node, inverse: skeleton.inverses[j] })
    ranks.set(node, rank)
  })
}

/** How many nodes stand between `node` and `root`. */
function depthBelow(node: Object3D, root: Object3D) {
  let d = 0
  for (let at = node.parent; at && at !== root; at = at.parent) d++
  return d
}

/** Scratch of a bind frame: a joint's world at rest. */
const bind = new Float64Array(16)

/** The skeleton of the skinned meshes below `root`: their joints by rank (`Skeleton.ranks`), at
 *  their bind pose in its frame; `RangeError` for a root that holds none. */
function skinnedBones(root: Object3D): RagdollSkeleton {
  const label = `Node "${root.name}"`
  const held = { joints: new Map<number, Joint>(), ranks: new Map<Object3D, number>() }
  const seen = new Set<Skeleton>()
  root.traverse((node) => {
    const { skeleton } = node as { skeleton?: Skeleton }
    if (!skeleton || seen.has(skeleton)) return
    seen.add(skeleton)
    addJoints(root, label, skeleton, held)
  })
  if (!seen.size) throw new RangeError(`${label} holds no skinned mesh: no bone for a ragdoll.`)
  const { joints, ranks } = held
  const byName = ranksByName([...ranks].map(([node, rank]) => ({ name: sourceName(node), rank })))
  return {
    label,
    has: (rank) => joints.has(rank),
    named: (name) => byName.get(name) ?? noRanks,
    parentOf(rank) {
      for (let at = joints.get(rank)?.node.parent; at && at !== root; at = at.parent)
        if (ranks.has(at)) return ranks.get(at)!
      return -1
    },
    node: (rank) => joints.get(rank)?.node ?? null,
    chain(of) {
      const nodes: Object3D[] = []
      for (const rank of of)
        for (let at = joints.get(rank)!.node; at !== root && !nodes.includes(at); at = at.parent!)
          nodes.push(at)
      // Parents first; siblings as they were met, which no frame depends on.
      nodes.sort((a, b) => depthBelow(a, root) - depthBelow(b, root))
      const rest = createFrames(of.length).at
      of.forEach((rank, k) => {
        invertMatrix4(bind, joints.get(rank)!.inverse)
        decomposeMatrix4(bind, rest[k].p, rest[k].q, rest[k].s)
      })
      return {
        nodes,
        parentAt: Int32Array.from(nodes, ({ parent }) => nodes.indexOf(parent!)),
        at: Int32Array.from(of, (rank) => nodes.indexOf(joints.get(rank)!.node)),
        rest,
      }
    },
  }
}

/** The skeleton `root` is made a ragdoll on: a compiled model's, else its skinned meshes'. */
export const skeletonOf = (root: Object3D): RagdollSkeleton =>
  isLoadedModel<LoadedModel>(root) ? modelBones(root) : skinnedBones(root)
