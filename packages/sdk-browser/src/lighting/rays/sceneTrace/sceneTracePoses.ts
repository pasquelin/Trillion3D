import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import type { PosedRoot, PoseSource } from './poseSource.ts'
import { WAVE_FLOATS } from '../../../../../sdk-core/src/fluids/waves.ts'
import { POSE_AT, POSE_WORLD_FLOATS, poseWavesAt } from './sceneTracePoseLayout.ts'
import { trackReaches, type TrackReaches } from './trackReaches.ts'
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

/** A placement's pose as written last (`posesWriter`): its tree's sets, whether the GPU poses its palette, where it lay among the poses,
 *  its words then its nodes' reaches, and the image it was written for. */
type KeptPose = {
  sets: Uint32Array | undefined
  gpu: boolean
  /** How far the track it plays carries each joint, and the mark it was posed at. */
  track: TrackReaches | undefined
  poseMark: number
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
  /** Whether something of this one other than its waves is another. */
  stirred: boolean
  /** Whether a track's palette of this one is another. */
  played: boolean
  /** Whether the waves stay those written last (`posesWriter`.`write`). */
  holdWaves: boolean
  /** The ranks whose word the index holds, as written last. */
  ranks: readonly number[]
}

/** Whether the `count` words of `poses` from `at` are `kept`'s first. */
function sameWords(poses: Uint32Array, at: number, kept: Uint32Array, count: number) {
  for (let k = 0; k < count; k++) if (poses[at + k] !== kept[k]) return false
  return true
}

/** Whether the pose of `words` words of `poses` at `at` differs from `last` past its waves and how far it
 *  reaches, which they are a part of: what else it reaches by, its palette and its weights, is among the words compared. */
function stirs(poses: Uint32Array, at: number, last: Uint32Array, words: number) {
  const waves = words - poses[at + POSE_AT.waves] * WAVE_FLOATS
  for (let k = 0; k < waves; k++)
    if (k !== POSE_AT.waveReach && k !== POSE_AT.reach && poses[at + k] !== last[k]) return true
  return false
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
  track: TrackReaches | undefined,
) {
  const { poses, floats } = held,
    { used, words, nodes, gpu } = shape
  const sets = deformation?.nodeSets
  let kept = held.kept.get(rank)
  const alike =
    kept?.sets === sets &&
    kept?.gpu === gpu &&
    kept?.track === track &&
    kept?.words.length === words + nodes
  const same = alike && sameWords(poses, used, kept!.words, words)
  held.stirred ||= !alike || (!same && stirs(poses, used, kept!.words, words))
  if (kept && same) {
    if (kept.at !== used) poses.set(kept.words.subarray(words), used + words)
  } else {
    if (deformation) {
      // A palette the GPU poses is not known here: its nodes reach as far as its track carries their joints.
      const reaches = gpu
        ? track?.joints
        : (held.reaches = jointReaches(floats, used, deformation.balls, held.reaches))
      writeNodeReaches(floats, used, used + words, nodes, deformation.nodeSets, reaches)
    }
    if (kept?.words.length !== words + nodes) {
      kept = {
        sets,
        gpu,
        track,
        poseMark: Number.NaN,
        at: -1,
        words: new Uint32Array(words + nodes),
        image: 0,
      }
      held.kept.set(rank, kept)
    }
    kept.sets = sets
    kept.gpu = gpu
    kept.track = track
    kept.words.set(poses.subarray(used, used + words + nodes))
  }
  held.changed ||= !same || kept.at !== used
  kept.at = used
  kept.image = held.image
}

/** Puts back in the pose of placement `rank` at `used` the waves it was written with last, and their reach: not its world. */
function keepWaves({ kept, poses }: PosesHeld, rank: number, used: number) {
  const last = kept.get(rank)?.words
  if (!last || !poses[used + POSE_AT.waves]) return
  for (const count of [POSE_AT.joints, POSE_AT.targets, POSE_AT.waves])
    if (last[count] !== poses[used + count]) return
  const { joints, targets, waves } = POSE_AT
  const from = poseWavesAt(last[joints], last[targets]) + POSE_WORLD_FLOATS
  poses.set(last.subarray(from, from + last[waves] * WAVE_FLOATS), used + from)
  poses[used + POSE_AT.waveReach] = last[POSE_AT.waveReach]
  // Its whole reach holds theirs, never less than where they were held: positive floats, in the order of their words.
  poses[used + POSE_AT.reach] = Math.max(poses[used + POSE_AT.reach], last[POSE_AT.reach])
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
  const played = gpu ? source.trackOf(rank) : undefined
  const track = played && deformation && trackReaches(played, deformation.balls)
  if (track) floats[used + POSE_AT.reach] = track.most
  // A palette the GPU poses is copied over its place (`copy`): zeros there, so that the pose written again reads the same.
  const palette = used + POSE_AT.palette
  if (gpu) poses.fill(0, palette, palette + poses[used + POSE_AT.joints] * PALETTE_FLOATS)
  if (held.holdWaves) keepWaves(held, rank, used)
  keepReaches(held, rank, deformation, { used, words, nodes, gpu }, track)
  const kept = held.kept.get(rank)!
  if (played && kept.poseMark !== played.poseMark) {
    held.played = true
    kept.poseMark = played.poseMark
  }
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
  held.changed = held.played = held.stirred = false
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

/** What a writer of `room` words of poses after `placements` words at `at` holds before its first image. */
function newHeld(at: number, placements: number, room: number): PosesHeld {
  const poses = new Uint32Array(room)
  return {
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
    stirred: false,
    played: false,
    holdWaves: false,
    ranks: [],
    reaches: new Float32Array(0),
  }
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
  const held = newHeld(at, placements, room)
  let revision = 0,
    stirred = 0
  return {
    /** Another number once a pose of the table is another. */
    revision: () => revision,
    /** Another number once one is another by more than its waves. */
    stirred: () => stirred,
    /** Writes the poses (the header); where `holdWaves`, a placement written before keeps the waves it had, at its place of this image. */
    write(
      roots: readonly PosedRoot[],
      ranks: readonly number[],
      source: PoseSource,
      holdWaves = false,
    ) {
      held.holdWaves = holdWaves
      if (roots.length > placements)
        throw new Error(
          `scene trace poses: ${roots.length} placements past the room for ${placements}`,
        )
      const { index, written } = held
      // The table starts zeroed: a table of rigid placements alone is never written.
      const listed = layPoses(held, roots, ranks, source)
      if (listed || held.changed || held.played) revision = ++marks
      if (listed || held.stirred || held.played) stirred = revision
      if (listed) {
        device.queue.writeBuffer(table, at * 4, index)
        written.set(index)
      }
      // The poses only where one differs from what the table holds: a scene at rest writes none.
      if (held.changed)
        device.queue.writeBuffer(table, (at + placements) * 4, held.poses, 0, held.used)
    },
    copy: (encoder: GPUCommandEncoder, pool: GPUBuffer) => copyPalettes(held, table, encoder, pool),
  }
}
