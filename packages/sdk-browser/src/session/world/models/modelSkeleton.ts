/**
 * THE REFERENCE SKELETON OF A COMPILED MODEL: every node of its file the model holds, its parent
 * and its pose at rest, and the skins its meshes bend by — what Unreal's reference skeleton and a
 * skeletal mesh's inverse bind matrices say (`FReferenceSkeleton`, `RefBasesInvMatrix`).
 *
 * The graph its loader built is its file's, read-only once loaded: each placement poses nodes of
 * its own (`modelNodes.ts`, `placementPose.ts`), never the graph. The rest is read off the graph at
 * the first ask of the skeleton (`holdRest`), once a record; a model never asked keeps nothing.
 * The skins are read from the meshes, whose inverse bind matrices no pose writes.
 */
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Skeleton } from '../../../../../sdk-core/src/world/animation/skeleton.ts'
import type { RagdollAsset } from '../../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { isDrawnNode } from '../../../scene/host/graph/kinds.ts'
import { localPose, POSE_VALUES, sourceIndexOf } from './modelNodes.ts'
import type { ModelRecord } from './loadedModel.ts'

/** One node of a compiled model's file, as it stood when the model was read. */
export interface ModelBone {
  /** Its rank in the scene the compile published: a node list's `index` (`CompiledNode`). */
  readonly index: number
  /** The name the model finds its node by (`model.getObjectByName`). */
  readonly name: string
  /** Its parent's rank, -1 for a node at the top of the file. */
  readonly parent: number
  /** Its rest pose, in its parent's frame. */
  readonly position: readonly [number, number, number]
  /** Its rest rotation, as a quaternion, in its parent's frame. */
  readonly quaternion: readonly [number, number, number, number]
  /** Its rest scale on each axis. */
  readonly scale: readonly [number, number, number]
}

/** A skin of the file: the nodes that are its joints and their inverse bind matrices. */
export interface ModelSkin {
  /** Its joints, as node ranks; a vertex's joint index is a rank in this list. */
  readonly joints: readonly number[]
  /** Sixteen numbers a joint, column-major: what takes the mesh from its bind pose into the
   *  joint's frame. A copy: writing it bends nothing. */
  readonly inverseBindMatrices: Float64Array
  /** The nodes whose meshes bend by it. */
  readonly nodes: readonly number[]
}

/** A compiled model's reference skeleton (`LoadedModel.skeleton`). */
export interface ModelSkeleton {
  /** Every node of the file the model holds, by rank; a node a partition's cell places is not. */
  readonly bones: readonly ModelBone[]
  /** The skins of the file, each with its joints and inverse bind matrices. */
  readonly skins: readonly ModelSkin[]
  /** The ragdoll its compile fitted to its skin, which `model.ragdoll()` is made of; `null` for a
   *  model that carries none. */
  readonly ragdoll: RagdollAsset | null
}

/** Numbers of a rest pose: position, quaternion and scale. */
const REST_VALUES = POSE_VALUES

/** What a record keeps of its file's pose: the rank, the parent's and the pose of each node. */
type Rest = { ranks: Int32Array; parents: Int32Array; poses: Float64Array }

const rests = new WeakMap<ModelRecord, Rest>()
const skeletons = new WeakMap<ModelRecord, ModelSkeleton>()
/** Each record's bones by name, the first by rank for a name several bear (`boneRank`). */
const ranksByName = new WeakMap<ModelRecord, ReadonlyMap<string, number>>()

/** Keeps the pose of every node of `record`'s graph, once a record. */
function holdRest(record: ModelRecord) {
  if (rests.has(record)) return
  const nodes = record.scene.nodes ?? []
  const indexOf = sourceIndexOf(nodes)
  const ranks = new Int32Array([...indexOf.values()].sort((a, b) => a - b))
  const parents = new Int32Array(ranks.length)
  const poses = new Float64Array(ranks.length * REST_VALUES)
  ranks.forEach((rank, k) => {
    const graph = nodes[rank]
    parents[k] = graph.parent ? (indexOf.get(graph.parent) ?? -1) : -1
    localPose(graph, poses, k * REST_VALUES)
  })
  rests.set(record, { ranks, parents, poses })
}

/** The bones of `rest`, named as `nodes` names their graph nodes. */
function bonesOf({ ranks, parents, poses }: Rest, nodes: readonly Object3D[]): ModelBone[] {
  return Array.from(ranks, (index, k) => {
    const v = poses.subarray(k * REST_VALUES, (k + 1) * REST_VALUES)
    return Object.freeze({
      index,
      name: nodes[index].name,
      parent: parents[k],
      position: Object.freeze([v[0], v[1], v[2]] as const),
      quaternion: Object.freeze([v[3], v[4], v[5], v[6]] as const),
      scale: Object.freeze([v[7], v[8], v[9]] as const),
    })
  })
}

/** Hands `found` each skeleton the meshes source node `node` draws bend by: its own, and its
 *  parts' — a part a node draws is its own; a node of the file below it (`indexOf`) is not. */
function eachSkeleton(
  node: Object3D,
  indexOf: ReadonlyMap<Object3D, number>,
  found: (skeleton: Skeleton) => void,
) {
  const skeleton = isDrawnNode(node) ? node.skeleton : undefined
  if (skeleton) found(skeleton)
  for (const child of node.children) if (!indexOf.has(child)) eachSkeleton(child, indexOf, found)
}

/** Whether source node `index` of `nodes` draws a mesh bent by a skin (`ModelSkin.nodes`): a
 *  skeletal mesh, whose collision is its ragdoll alone. */
export function drawsThroughSkin(nodes: readonly Object3D[], index: number) {
  const node = nodes[index]
  let skinned = false
  if (node) eachSkeleton(node, sourceIndexOf(nodes), () => (skinned = true))
  return skinned
}

/** The skins the meshes of each node of `nodes` bend by, each once, in the order first met. */
function skinsOf(nodes: readonly Object3D[]): ModelSkin[] {
  const indexOf = sourceIndexOf(nodes)
  const found = new Map<Skeleton, { joints: number[]; inverses: Float64Array; nodes: number[] }>()
  for (const [node, rank] of indexOf)
    eachSkeleton(node, indexOf, (skeleton) => {
      let skin = found.get(skeleton)
      if (!skin) {
        const joints = skeleton.bones.map((bone) => indexOf.get(bone) ?? -1)
        found.set(skeleton, (skin = { joints, inverses: skeleton.boneInverses, nodes: [] }))
      }
      if (!skin.nodes.includes(rank)) skin.nodes.push(rank)
    })
  return [...found.values()].map(({ joints, inverses, nodes: bent }) =>
    Object.freeze({
      joints: Object.freeze(joints),
      inverseBindMatrices: Float64Array.from(inverses),
      nodes: Object.freeze(bent.sort((a, b) => a - b)),
    }),
  )
}

/** `record`'s reference skeleton, made once a record and shared by its placements. */
export function modelSkeleton(record: ModelRecord): ModelSkeleton {
  let skeleton = skeletons.get(record)
  if (skeleton) return skeleton
  holdRest(record)
  const nodes = record.scene.nodes ?? []
  skeleton = Object.freeze({
    bones: Object.freeze(bonesOf(rests.get(record)!, nodes)),
    skins: Object.freeze(skinsOf(nodes)),
    ragdoll: record.ragdoll ?? null,
  })
  skeletons.set(record, skeleton)
  return skeleton
}

/** The rank of the first bone of `record`'s skeleton named `name`, by rank; -1 for a name none
 *  bears. O(1) once the names are indexed: one pass over the skeleton, once a record. */
export function boneRank(record: ModelRecord, name: string) {
  let ranks = ranksByName.get(record)
  if (!ranks) {
    const byName = new Map<string, number>()
    for (const { name: named, index } of modelSkeleton(record).bones)
      if (!byName.has(named)) byName.set(named, index)
    ranksByName.set(record, (ranks = byName))
  }
  return ranks.get(name) ?? -1
}

/** The rank of the node of `record`'s file `node` names: `node` itself, a whole number from 0 —
 *  any node its compile numbered, a cell's included —, or the first by rank named `node`
 *  (`boneRank`). Throws `RangeError` for any other. */
export function nodeRank(record: ModelRecord, node: number | string) {
  const rank = typeof node === 'string' ? boneRank(record, node) : node
  if (Number.isInteger(rank) && rank >= 0) return rank
  throw new RangeError(
    typeof node === 'string'
      ? `A model: no node of its file is named "${node}".`
      : `A model's node is a whole number from 0, or a name: not ${String(node)}.`,
  )
}
