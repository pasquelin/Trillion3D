/**
 * THE REFERENCE SKELETON OF A COMPILED MODEL: every node of its file the model holds, its parent
 * and its pose at rest, and the skins its meshes bend by — what Unreal's reference skeleton and a
 * skeletal mesh's inverse bind matrices say (`FReferenceSkeleton`, `RefBasesInvMatrix`).
 *
 * The graph its loader built is the only place a node's pose lives, and it is not the file's: a
 * node a page, a mixer or the physics moves writes its pose there (`writeModelNode`), for every
 * placement, since they share the graph. The rest is therefore kept apart, read off the graph
 * before anything can write it: when the record's first scene node is built (`holdRest`, from
 * `LoadedModel.getObjectByName` and the physics' `_nodeAt`), the only way a write reaches the
 * graph, or at the first ask of the skeleton, whichever comes first. A model never looked up and
 * never asked keeps nothing. The skins are read from the meshes, whose inverse bind matrices no
 * pose writes.
 */
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Skeleton } from '../../../../../sdk-core/src/world/animation/skeleton.ts'
import { decomposeMatrix4 } from '../../../../../math/src/matrix/matrix4Trs.ts'
import { isDrawnNode } from '../../../scene/host/graph/kinds.ts'
import { sourceIndexOf } from './modelNodes.ts'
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
  readonly quaternion: readonly [number, number, number, number]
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
  readonly skins: readonly ModelSkin[]
}

/** Numbers of a rest pose: position, quaternion and scale. */
const REST_VALUES = 10

/** What a record keeps of its file's pose: the rank, the parent's and the pose of each node. */
type Rest = { ranks: Int32Array; parents: Int32Array; poses: Float64Array }

const rests = new WeakMap<ModelRecord, Rest>()
const skeletons = new WeakMap<ModelRecord, ModelSkeleton>()
/** Each record's bones by name, the first by rank for a name several bear (`boneRank`). */
const ranksByName = new WeakMap<ModelRecord, ReadonlyMap<string, number>>()

/** The pose `graph` stands at in its parent's frame, into `out` from `at`: its fields, or its
 *  matrix where the matrix is its pose (`modelNode` reads it the same way). */
function restOf(graph: Object3D, out: Float64Array, at: number) {
  if (!graph.matrixAutoUpdate) {
    const part = (from: number, to: number) => out.subarray(at + from, at + to)
    return void decomposeMatrix4(graph.matrix.elements, part(0, 3), part(3, 7), part(7, 10))
  }
  const { position: p, quaternion: q, scale: s } = graph
  out.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z], at)
}

/** Keeps the pose of every node of `record`'s graph, once a record, before a write reaches it. */
export function holdRest(record: ModelRecord) {
  if (rests.has(record)) return
  const nodes = record.scene.nodes ?? []
  const indexOf = sourceIndexOf(nodes)
  const ranks = new Int32Array([...indexOf.values()].sort((a, b) => a - b))
  const parents = new Int32Array(ranks.length)
  const poses = new Float64Array(ranks.length * REST_VALUES)
  ranks.forEach((rank, k) => {
    const graph = nodes[rank]
    parents[k] = graph.parent ? (indexOf.get(graph.parent) ?? -1) : -1
    restOf(graph, poses, k * REST_VALUES)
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

/** The skins the meshes of each node of `nodes` bend by, each once, in the order first met. */
function skinsOf(nodes: readonly Object3D[]): ModelSkin[] {
  const indexOf = sourceIndexOf(nodes)
  const found = new Map<Skeleton, { joints: number[]; inverses: Float64Array; nodes: number[] }>()
  const visit = (rank: number, node: Object3D) => {
    const skeleton = isDrawnNode(node) ? node.skeleton : undefined
    if (skeleton) {
      let skin = found.get(skeleton)
      if (!skin) {
        const joints = skeleton.bones.map((bone) => indexOf.get(bone) ?? -1)
        found.set(skeleton, (skin = { joints, inverses: skeleton.boneInverses, nodes: [] }))
      }
      if (!skin.nodes.includes(rank)) skin.nodes.push(rank)
    }
    // The parts a node draws are its own; a node of the file below it is visited for itself.
    for (const child of node.children) if (!indexOf.has(child)) visit(rank, child)
  }
  for (const [node, rank] of indexOf) visit(rank, node)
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
