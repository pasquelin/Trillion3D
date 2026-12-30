import type { RayTracingDeformation } from '../../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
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

/** A root of the cut that places a run-time tree, which its pose may move, and how far its mark tells it reaches (`ClusterRoot.reach`): where the tree deforms, its nodes' sets and its
 *  joints' balls at rest (`RayTracingDeformation`). */
export interface PosedRoot {
  readonly reach?: number
  readonly rayTracing?: {
    readonly deformation?: Pick<RayTracingDeformation, 'sets' | 'nodeSets' | 'balls'>
  }
}

/** The words the pose of the placement `rank` takes: the source's (`poseWords`), and a float a set of the nodes of a tree that deforms; none for a pose
 *  of none nor for a root that places no run-time tree. */
function wordsOfPose(root: PosedRoot | undefined, rank: number, source: PoseSource) {
  const tree = root?.rayTracing
  const pose = tree ? source.poseWords(rank, !!tree.deformation) : 0
  return pose && pose + (tree?.deformation?.sets ?? 0)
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
