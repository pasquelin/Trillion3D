import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import type { RayTracingDeformation } from '../../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { POSE_AT } from './sceneTracePoseLayout.ts'
import { jointReaches, writeNodeReaches } from './sceneTraceReaches.ts'
/**
 * THE POSES OF THE PLACEMENTS A POSE MOVES IN THE SCENE TRACE'S TABLE (#1867), from `stParams.poseWord`: a word for each placement the
 * table has room for — where its pose lies from `poseWord`, zero for a placement that has none: its tree neither deforms nor is carried
 * by waves, or it draws at rest —, then the poses, each image's, end to end, laid out as `sceneTracePoseLayout.ts` says: the head
 * (`POSE_AT`), the palette and the morph weights of the record its rows read this frame (`../../../modules/deformation/tracedPoses.ts`
 * writes them), the world, its inverse and the waves for a record the waves move, then, for a tree that deforms, how far the pose moves
 * the triangles under each of its nodes (a float a node, `sceneTraceReaches.ts`), which the walk grows each box by (`stNodeReach`).
 * Written each image for the placements that may have a pose alone (`posedRanks`): their words only when they changed, the poses in one
 * write where one changed; the palette of a placement that plays a track of an animation bank, which the GPU's bank pass poses into the
 * float pool, copied from there on the GPU (`copyPoses`), after that pass.
 *
 * The cost law of the nodes' reaches: measured where a placement's pose differs from the one it wrote last, kept otherwise
 * (`keepReaches`). A placement at rest reads none of its nodes' sets and writes nothing to the GPU, whatever its nodes; one that moves
 * reads its sets once, and its pose's words twice (written, then compared).
 */

/** The poses of the cut's roots by rank (`tracedPoseSource`), of a root whose tree deforms (`deforms`) or whose waves alone move it:
 *  the words one takes, 0 for none, and its writing, which returns the float of the float pool its palette is copied from where the
 *  GPU poses it, -1 where it wrote the palette itself. */
export interface PoseSource {
  /** A number that is another once a palette the GPU poses is. */
  tracksPosed(): number
  poseWords(rank: number, deforms: boolean): number
  writePose(
    rank: number,
    deforms: boolean,
    words: Uint32Array,
    floats: Float32Array,
    o: number,
  ): number
}

/** A root of the cut that places a run-time tree, which its pose may move: where the tree deforms, its nodes, their sets and its
 *  joints' balls at rest (`RayTracingDeformation`). */
export interface PosedRoot {
  readonly rayTracing?: {
    readonly deformation?: Pick<RayTracingDeformation, 'nodes' | 'nodeSets' | 'balls'>
  }
}

/** The words the pose of the placement `rank` takes: the source's (`poseWords`), and a float a node of a tree that deforms; none for a pose
 *  of none nor for a root that places no run-time tree. */
function wordsOfPose(root: PosedRoot | undefined, rank: number, source: PoseSource) {
  const tree = root?.rayTracing
  const pose = tree ? source.poseWords(rank, !!tree.deformation) : 0
  return pose && pose + (tree?.deformation?.nodes ?? 0)
}

/** How many of `ranks`, from the first, have poses that fit `budget` words together (`poseRoom`), and the words those take: past them a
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

/** The words the poses of the roots `ranks` names of `roots` take past the placements' words: each one's of a run-time tree that has
 *  a pose. `ranks` lists the placements that may have one (`posedRanks`): no other root is read. */
export function poseRoom(
  roots: readonly PosedRoot[],
  ranks: readonly number[],
  source: PoseSource,
) {
  let words = 0
  for (const rank of ranks) words += wordsOfPose(roots[rank], rank, source)
  return words
}

/** A placement's pose as written last (`posesWriter`): its tree's sets, whether the GPU poses its palette, where it lay among the poses,
 *  its words then its nodes' reaches, and the image it was written for. */
type KeptPose = {
  sets: Uint32Array | undefined
  gpu: boolean
  at: number
  words: Uint32Array
  image: number
}

/** The marks the writers give their poses (`posesWriter`.`revision`), one count for all: a writer made again never gives one given before. */
let marks = 0

/** What a writer of poses holds (`posesWriter`): each placement's word, as written last, the poses, and the copies of the palettes the
 *  GPU poses — the pool's float, the table's word and the floats, three words each. */
type PosesHeld = {
  readonly at: number
  readonly placements: number
  readonly room: number
  readonly index: Uint32Array<ArrayBuffer>
  readonly written: Uint32Array<ArrayBuffer>
  readonly poses: Uint32Array<ArrayBuffer>
  readonly floats: Float32Array
  readonly copies: Uint32Array
  /** Each posed placement's pose as written last, by rank. */
  readonly kept: Map<number, KeptPose>
  /** The joints' reaches of the pose measured last (`jointReaches`), grown as a pose needs. */
  reaches: Float32Array
  copied: number
  used: number
  /** The images written, and whether a pose of this one differs from what the table holds. */
  image: number
  changed: boolean
  /** The ranks whose word the index holds, as written last. */
  ranks: readonly number[]
}

/** Whether the `count` words of `poses` from `at` are `kept`'s first. */
function sameWords(poses: Uint32Array, at: number, kept: Uint32Array, count: number) {
  for (let k = 0; k < count; k++) if (poses[at + k] !== kept[k]) return false
  return true
}

/**
 * The nodes' reaches of the pose of placement `rank` just written at `used` (`words` words, `nodes` nodes, `gpu` where the GPU poses its
 * palette), its tree deforming by `deformation` or not at all: measured only where the pose differs from the one written last
 * (`KeptPose`) — a placement at rest reads no set —, else copied from it where the pose moved among the poses. Notes whether the table
 * is to be written again (`PosesHeld.changed`).
 */
function keepReaches(
  held: PosesHeld,
  rank: number,
  deformation: NonNullable<PosedRoot['rayTracing']>['deformation'],
  shape: { used: number; words: number; nodes: number; gpu: boolean },
) {
  const { poses, floats } = held,
    { used, words, nodes, gpu } = shape
  const sets = deformation?.nodeSets
  let kept = held.kept.get(rank)
  const same =
    kept !== undefined &&
    kept.sets === sets &&
    kept.gpu === gpu &&
    kept.words.length === words + nodes &&
    sameWords(poses, used, kept.words, words)
  if (kept && same) {
    if (kept.at !== used) poses.set(kept.words.subarray(words), used + words)
  } else {
    if (deformation) {
      // A palette the GPU poses is not known here: its nodes reach as far as the whole pose.
      const reaches = gpu
        ? undefined
        : (held.reaches = jointReaches(floats, used, deformation.balls, held.reaches))
      writeNodeReaches(floats, used, used + words, nodes, deformation.nodeSets, reaches)
    }
    if (kept?.words.length !== words + nodes) {
      kept = { sets, gpu, at: -1, words: new Uint32Array(words + nodes), image: 0 }
      held.kept.set(rank, kept)
    }
    kept.sets = sets
    kept.gpu = gpu
    kept.words.set(poses.subarray(used, used + words + nodes))
  }
  held.changed ||= !same || kept.at !== used
  kept.at = used
  kept.image = held.image
}

/** The pose of the placement `rank`, whose run-time tree is `tree`, written after the poses `held` holds, its palette's copy noted
 *  where the GPU poses it. */
function poseOf(
  held: PosesHeld,
  rank: number,
  tree: NonNullable<PosedRoot['rayTracing']>,
  source: PoseSource,
) {
  const { poses, floats, copies, used, room } = held
  const { deformation } = tree
  const words = source.poseWords(rank, !!deformation)
  if (!words) return
  const nodes = deformation?.nodes ?? 0
  if (used + words + nodes > room)
    throw new Error(`scene trace poses: past the room of ${room} words`)
  held.index[rank] = held.placements + used
  const from = source.writePose(rank, !!deformation, poses, floats, used)
  poses[used + POSE_AT.nodes] = nodes ? words : 0
  const gpu = from >= 0
  // A palette the GPU poses is copied over its place (`copy`): zeros there, so that the pose written again reads the same.
  const palette = used + POSE_AT.palette
  if (gpu) poses.fill(0, palette, palette + poses[used + POSE_AT.joints] * PALETTE_FLOATS)
  keepReaches(held, rank, deformation, { used, words, nodes, gpu })
  if (gpu) {
    const k = 3 * held.copied++
    copies[k] = from
    copies[k + 1] = held.at + held.placements + palette
    // The palette alone: the weights after it are the CPU's.
    copies[k + 2] = poses[used + POSE_AT.joints] * PALETTE_FLOATS
  }
  held.used += words + nodes
}

/** The poses kept of the placements `held` wrote last that this image did not write: let go. */
function forget(held: PosesHeld) {
  for (const rank of held.ranks)
    if (held.kept.get(rank)?.image !== held.image) held.kept.delete(rank)
}

/** Lays this image's poses of the roots `ranks` names of `roots` from `source` into what `held` holds, reading no other root: whether
 *  a placement's word changed since it was written last. */
function layPoses(
  held: PosesHeld,
  roots: readonly PosedRoot[],
  ranks: readonly number[],
  source: PoseSource,
) {
  // Only the placements that may have a pose are read: the words of those named last are taken back first.
  const { index, written } = held
  for (const rank of held.ranks) index[rank] = 0
  held.used = held.copied = 0
  held.image++
  held.changed = false
  for (const rank of ranks) {
    const tree = roots[rank]?.rayTracing
    if (tree) poseOf(held, rank, tree, source)
  }
  let moved = false
  for (const rank of held.ranks) moved ||= index[rank] !== written[rank]
  for (const rank of ranks) moved ||= index[rank] !== written[rank]
  forget(held)
  held.ranks = ranks
  return moved
}

/** Copies on `encoder` the palettes the GPU posed into the float pool `pool` into their poses in `table`, as many as `held` noted last. */
function copyPalettes(
  { copies, copied }: PosesHeld,
  table: GPUBuffer,
  encoder: GPUCommandEncoder,
  pool: GPUBuffer,
) {
  for (let k = 0; k < copied; k++)
    encoder.copyBufferToBuffer(
      pool,
      copies[3 * k] * 4,
      table,
      copies[3 * k + 1] * 4,
      copies[3 * k + 2] * 4,
    )
}

/**
 * The writer of the poses into `table` from the word `at`: `placements` words, then `room` words of poses. `write` brings them level
 * with the roots `ranks` names of `roots` (at most `placements`) and `source`, reading no other — `ranks` the placements that may have
 * a pose (`posedRanks`) —, a pose past the room an error, as a placement past the table's; `copy` then copies
 * on `encoder` the palettes the GPU posed from the float pool `pool` into their poses, as many as the last `write` named.
 */
export function posesWriter(
  device: GPUDevice,
  table: GPUBuffer,
  at: number,
  placements: number,
  room: number,
) {
  const poses = new Uint32Array(room)
  const held: PosesHeld = {
    at,
    placements,
    room,
    poses,
    floats: new Float32Array(poses.buffer),
    index: new Uint32Array(placements),
    written: new Uint32Array(placements),
    copies: new Uint32Array(3 * placements),
    kept: new Map(),
    copied: 0,
    used: 0,
    image: 0,
    changed: false,
    ranks: [],
    reaches: new Float32Array(0),
  }
  let revision = 0,
    tracksPosed = 0
  return {
    /** Another number once a pose of the table is another. */
    revision: () => revision,
    write(roots: readonly PosedRoot[], ranks: readonly number[], source: PoseSource) {
      if (roots.length > placements)
        throw new Error(
          `scene trace poses: ${roots.length} placements past the room for ${placements}`,
        )
      const { index, written } = held
      // The table starts zeroed: a table of rigid placements alone is never written.
      const listed = layPoses(held, roots, ranks, source)
      const posed = held.copied ? source.tracksPosed() : 0
      if (listed || held.changed || posed !== tracksPosed) revision = ++marks
      tracksPosed = posed
      if (listed) {
        device.queue.writeBuffer(table, at * 4, index)
        written.set(index)
      }
      // The poses only where one differs from what the table holds: a scene at rest writes none.
      if (held.changed) device.queue.writeBuffer(table, (at + placements) * 4, poses, 0, held.used)
    },
    copy: (encoder: GPUCommandEncoder, pool: GPUBuffer) => copyPalettes(held, table, encoder, pool),
  }
}
