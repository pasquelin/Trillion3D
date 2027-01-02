import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { posedMeshWords } from './sceneTracePoseLayout.ts'
import { RAY_TRACING_NODE_BYTES } from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import { treeTriangles } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { BankTrack } from '../../../../../sdk-core/src/scene/core/animationBanks.ts'

// What the writer of the poses (`sceneTracePoses.ts`) reads: the placements that may have one, where their poses come from and the room they take.

/** A track a placement plays, and its mark, another once it is posed otherwise. */
type PosedTrack = BankTrack & { readonly poseMark: number }

/** The poses of the cut's roots by rank (`tracedPoseSource`), of a root whose tree deforms (`deforms`) or whose waves alone move it:
 *  the words one takes, 0 for none, and its writing, which returns the float of the float pool its palette is copied from where the
 *  GPU poses it, -1 where it wrote the palette itself. */
export interface PoseSource {
  /** The track placement `rank` plays, whose palette the GPU poses, and its mark; none for any other. */
  trackOf(rank: number): PosedTrack | undefined
  /** The mark of the record placement `rank` reads: the same mark, the same pose; none where it is not known. */
  markOf(rank: number): number | undefined
  poseWords(rank: number, deforms: boolean): number
  writePose(
    rank: number,
    deforms: boolean,
    words: Uint32Array,
    floats: Float32Array,
    o: number,
  ): number
}

/** The scene trace's buffers a posed mesh is made from and written into. */
export interface PosedInto {
  readonly device: GPUDevice
  readonly params: GPUBuffer
  readonly geometry: GPUBuffer
  readonly table: GPUBuffer
}

/** What a posed mesh reads of a run-time tree: its nodes and its triangles, and the vertices of one that deforms. */
export type PosedTree = Pick<RayTracingTree, 'nodes' | 'triangles'> & {
  readonly deformation?: Pick<NonNullable<RayTracingTree['deformation']>, 'vertices'>
}

/** A placement whose posed mesh is to be written: its rank, and its tree. */
export interface PosedMesh {
  readonly rank: number
  readonly tree: PosedTree
}

/** Writes on an encoder the posed meshes of placements whose pose, or whose mesh's place, is another (`modules/deformation/tracedMeshes.ts`). */
export type PoseMeshes = (
  encoder: GPUCommandEncoder,
  into: PosedInto,
  posed: readonly PosedMesh[],
) => void

/** The nodes of `tree`.
 *  @internal Read by tracedMeshes.test.ts. */
export const posedNodes = ({ nodes }: PosedTree) => nodes.length / (RAY_TRACING_NODE_BYTES / 4)

/** The vertices a pose of `tree` moves: a mesh the waves alone move names none, each corner its own. */
export const posedVertices = (tree: PosedTree) =>
  tree.deformation?.vertices ?? 3 * treeTriangles(tree as RayTracingTree)

/** A root of the cut that places a run-time tree, which its pose may move, and how far its mark tells it reaches (`ClusterRoot.reach`). */
export interface PosedRoot {
  readonly reach?: number
  readonly rayTracing?: PosedTree
}

/** The words of `tree`'s posed mesh. */
export const meshWordsOf = (tree: PosedTree) =>
  posedMeshWords(posedNodes(tree), posedVertices(tree))

/** The words the pose of the placement `rank` takes: the source's (`poseWords`), and its posed mesh; none for a pose of none nor for a
 *  root that places no run-time tree. */
function wordsOfPose(root: PosedRoot | undefined, rank: number, source: PoseSource) {
  const tree = root?.rayTracing
  const pose = tree ? source.poseWords(rank, !!tree.deformation) : 0
  return pose && pose + meshWordsOf(tree!)
}

/** How many of `ranks`, from the first, have poses that fit `budget` words together (`wordsOfPose`; `ranks` the placements that may have one, `posedRanks`), and the words those take: past them a
 *  placement is met at rest, so that a crowd takes no more of the table than its share. */
export function posesWithin(
  roots: readonly PosedRoot[],
  ranks: readonly number[],
  source: PoseSource,
  budget: number,
) {
  let room = 0
  for (let k = 0; k < ranks.length; k++) {
    const words = wordsOfPose(roots[ranks[k]], ranks[k], source)
    if (room + words > budget) return { count: k, room }
    room += words
  }
  return { count: ranks.length, room }
}
