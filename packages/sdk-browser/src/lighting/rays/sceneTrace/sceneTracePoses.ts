import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { writeRanges, type RangeTarget } from '../../../geometry/dag/runWrites.ts'
import {
  keepPose,
  keepWaves,
  POSE_DIFFERS,
  poseStands,
  type KeptPose,
  type PoseWritten,
} from './keptPoses.ts'
import { copyPalettes, notePalette } from './paletteCopies.ts'
import type { PosedRoot, PoseSource } from './poseSource.ts'
import { POSE_AT, POSE_MOVED, POSE_PLACE } from './sceneTracePoseLayout.ts'
import { allowTrackKeys, trackReaches } from './trackReaches.ts'

/**
 * THE POSES OF THE PLACEMENTS A POSE MOVES IN THE SCENE TRACE'S TABLE (#1867), from `stParams.poseWord`: a word for each placement the
 * table has room for — where its pose lies from `poseWord`, zero for a placement that has none: its tree neither deforms nor is carried
 * by waves, or it draws at rest —, with whether the pose moved since the last image (`POSE_MOVED`), its loss too; a word for each: how far the mark
 * of one that moved reached at most in this image and the last; then the poses, each image's, end to
 * end, laid out as `sceneTracePoseLayout.ts` says: the head (`POSE_AT`), the palette and the morph weights of the record its rows read this frame (`../../../modules/deformation/tracedPoses.ts`
 * writes them), the world, its inverse and the waves for a record the waves move, then, for a tree that deforms, how far the pose moves
 * the triangles under the nodes of each of its sets (a float a set, `sceneTraceReaches.ts`), which the walk grows each box by (`stNodeReach`). The palette of a placement that plays a track of an animation bank, which the GPU's bank pass poses into the
 * float pool, is copied from there on the GPU (`copyPoses`), after that pass.
 *
 * The cost law: an image reads the placements that may have a pose alone (`posedRanks`). One whose record is the one it was written from
 * (`PoseSource.markOf`) reads no word of it, measures nothing and sends nothing to the GPU, whatever the crowd beside it; one that
 * moves measures its joints and the sets its nodes share (`NODE_SETS_MOST` at most, whatever its triangles), and sends its own pose (`POSE_BLOCK`).
 */

/** The words the poses are sent by: a pose that moved sends the blocks it lies in, joined to the next ones as every table's are (`writeRanges`). */
const POSE_BLOCK = 64

/** The marks the writers give their poses (`posesWriter`.`revision`), one count for all: a writer made again never gives one given before. */
let marks = 0

/** What a writer of poses holds (`posesWriter`): each placement's word, as written last, the poses, and the copies of the palettes the
 *  GPU poses — the pool's float, the table's word and the floats, three words each. */
type PosesHeld = {
  readonly at: number
  readonly placements: number
  readonly room: number
  readonly index: Uint32Array<ArrayBuffer>
  /** The words of the index after the placements', how far each that moved reached. */
  readonly reaches: Float32Array<ArrayBuffer>
  readonly written: Uint32Array<ArrayBuffer>
  readonly poses: Uint32Array<ArrayBuffer>
  readonly floats: Float32Array
  readonly copies: Uint32Array
  /** The blocks of the poses (`POSE_BLOCK`) that differ from what the table holds, increasing. */
  readonly blocks: Int32Array
  /** Each posed placement's pose as written last, by rank. */
  readonly kept: Map<number, KeptPose>
  copied: number
  blocked: number
  used: number
  /** The images written, and the most a pose of this one differs from the last by (`POSE_DIFFERS`). */
  image: number
  differs: number
  /** Whether the waves stay those written last (`posesWriter`.`write`). */
  holdWaves: boolean
  /** The ranks whose word the index holds, as written last. */
  ranks: readonly number[]
}

/** Lists the blocks the `count` words of the poses from `from` lie in: the poses come one after the other. */
function listBlocks(held: PosesHeld, from: number, count: number) {
  const { blocks } = held
  const last = Math.floor((from + count - 1) / POSE_BLOCK)
  const listed = held.blocked ? blocks[held.blocked - 1] : -1
  for (let k = Math.max(Math.floor(from / POSE_BLOCK), listed + 1); k <= last; k++)
    blocks[held.blocked++] = k
}

type PosedDeformation = NonNullable<PosedRoot['rayTracing']>['deformation']

/** Keeps the pose `pose` a source just wrote at `held.used`, its blocks listed where the table is to hold it anew (`keepPose`). */
function layPose(
  held: PosesHeld,
  rank: number,
  deformation: PosedDeformation,
  pose: Pick<PoseWritten, 'words' | 'sets' | 'gpu' | 'track' | 'mark'>,
) {
  const { poses, floats, used, image } = held,
    { words, sets } = pose
  poses[used + POSE_AT.sets] = sets ? words : 0
  // A palette the GPU poses is copied over its place (`notePalette`): zeros there, so that the pose written again reads the same.
  const palette = used + POSE_AT.palette
  if (pose.gpu) poses.fill(0, palette, palette + poses[used + POSE_AT.joints] * PALETTE_FLOATS)
  const holds = held.holdWaves && poses[used + POSE_AT.waves] > 0
  if (holds) keepWaves(held.kept.get(rank)?.words, poses, used)
  // Waves held are not the record's.
  const mark = holds ? undefined : pose.mark
  const kept = keepPose(held.kept, rank, deformation, { ...pose, poses, floats, used, image, mark })
  if (kept.written) listBlocks(held, used, words + sets)
  return kept
}

/** The pose of the placement `rank`, `words` words long and its tree deforming by `deformation`, written after the poses `held` holds:
 *  nothing but its place where it stands. Returns what it differs from the last by, and where the GPU poses its palette, negative
 *  where the CPU does. */
function placePose(
  held: PosesHeld,
  rank: number,
  deformation: PosedDeformation,
  words: number,
  source: PoseSource,
) {
  const { poses, floats, used } = held,
    sets = deformation?.sets ?? 0
  const mark = source.markOf(rank),
    last = held.kept.get(rank)
  const laid = poseStands(last, mark, deformation?.nodeSets, words + sets, used)
  // A pose that stands lies among the poses already; a track's tells where the pool holds its palette all the same: the pool may move.
  const from = laid && !last!.gpu ? -1 : source.writePose(rank, !!deformation, poses, floats, used)
  const gpu = from >= 0,
    played = gpu ? source.trackOf(rank) : undefined,
    track = played && deformation && trackReaches(played, deformation.balls)
  if (track) floats[used + POSE_AT.reach] = track.most
  const { differs, last: kept } =
    laid && last!.track === track
      ? { differs: POSE_DIFFERS.none, last: last! }
      : layPose(held, rank, deformation, { words, sets, gpu, track, mark })
  kept.image = held.image
  if (!played || kept.poseMark === played.poseMark) return { differs, from, kept }
  kept.poseMark = played.poseMark
  return { differs: POSE_DIFFERS.stirred, from, kept }
}

/** The placement `rank` moved since the last image by its pose, its mark reaching `reach` at most in this image and the last — how far its box went, which a track's
 *  bound over its whole clip (`trackReaches.ts`) passes by far —: nothing in the first
 *  image, which has none before it. */
function noteMoved(held: PosesHeld, rank: number, reach: number) {
  if (held.image === 1) return
  held.index[rank] += POSE_MOVED
  held.reaches[rank] = reach
}

/** The pose of the placement `rank`, whose root is given, its word in the index and its palette's copy noted where the GPU
 *  poses it. */
function poseOf(
  held: PosesHeld,
  rank: number,
  { rayTracing, reach = 0 }: PosedRoot,
  source: PoseSource,
) {
  if (!rayTracing) return
  const { deformation } = rayTracing,
    { used, room } = held
  const words = source.poseWords(rank, !!deformation)
  if (!words) return
  const end = used + words + (deformation?.sets ?? 0)
  if (end > room) throw new Error(`scene trace poses: past the room of ${room} words`)
  const { differs, from, kept } = placePose(held, rank, deformation, words, source)
  held.used = end
  held.differs = Math.max(held.differs, differs)
  held.index[rank] = 2 * held.placements + used
  if (differs === POSE_DIFFERS.stirred) noteMoved(held, rank, Math.max(kept.reach, reach))
  kept.reach = reach
  if (from >= 0) notePalette(held, used, from)
}

/** The poses kept of the placements `held` wrote last that this image did not write: let go, each placement told moved in this image, for it went back
 *  to its rest. Returns their ranks. */
function forget(held: PosesHeld) {
  const lost: number[] = []
  for (const rank of held.ranks) {
    const pose = held.kept.get(rank)
    if (!pose || pose.image === held.image) continue
    held.kept.delete(rank)
    noteMoved(held, rank, pose.reach)
    held.differs = POSE_DIFFERS.stirred
    lost.push(rank)
  }
  return lost
}

/** Lays this image's poses of the roots `ranks` names of `roots` from `source` into what `held` holds, reading no other root. Returns the ranks whose word
 *  the index holds. */
function layPoses(
  held: PosesHeld,
  roots: readonly PosedRoot[],
  ranks: readonly number[],
  source: PoseSource,
) {
  // Only the placements that may have a pose are read: the words of those named last are taken back first.
  for (const rank of held.ranks) held.index[rank] = 0
  held.used = held.copied = held.blocked = 0
  held.image++
  held.differs = POSE_DIFFERS.none
  allowTrackKeys()
  for (const rank of ranks) {
    const root = roots[rank]
    if (root) poseOf(held, rank, root, source)
  }
  const lost = forget(held)
  return lost.length ? ranks.concat(lost) : ranks
}

/** The placements' words from `at` of the index that differ from the table's, among those of `held`'s last ranks and of `ranks`: the first and the last of them, and
 *  whether one places another pose, or none, where it only says otherwise whether it moved. */
function changedWords(
  { index, written, ranks: before }: PosesHeld,
  ranks: readonly number[],
  at: number,
) {
  let first = Infinity,
    last = -1,
    placed = false
  for (const list of [before, ranks])
    for (const rank of list) {
      const k = at + rank
      if (index[k] === written[k]) continue
      first = Math.min(first, k)
      last = Math.max(last, k)
      placed ||= (index[k] & POSE_PLACE) !== (written[k] & POSE_PLACE)
    }
  return { first, last, placed }
}

/** Sends the words of the index from `first` to `last` to `table`, none where `last` is negative. */
function sendIndex(
  { at, index, written }: PosesHeld,
  device: GPUDevice,
  table: GPUBuffer,
  { first, last }: { first: number; last: number },
) {
  if (last < 0) return
  device.queue.writeBuffer(table, (at + first) * 4, index, first, last + 1 - first)
  written.set(index.subarray(first, last + 1), first)
}

/** What a writer of `room` words of poses after `placements` words at `at` holds before its first image. */
function newHeld(at: number, placements: number, room: number): PosesHeld {
  const poses = new Uint32Array(room),
    index = new Uint32Array(2 * placements)
  return {
    at,
    placements,
    room,
    poses,
    floats: new Float32Array(poses.buffer),
    index,
    reaches: new Float32Array(index.buffer, placements * 4),
    written: new Uint32Array(2 * placements),
    copies: new Uint32Array(3 * placements),
    blocks: new Int32Array(ceilDiv(room, POSE_BLOCK)),
    kept: new Map(),
    copied: 0,
    blocked: 0,
    used: 0,
    image: 0,
    differs: POSE_DIFFERS.none,
    holdWaves: false,
    ranks: [],
  }
}

/**
 * The writer of the poses into `table` from the word `at`: `placements` words twice, then `room` words of poses. `write` brings them level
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
  // The last block ends with the room.
  const send: RangeTarget = (offset, data, from, size) =>
    device.queue.writeBuffer(
      table,
      (at + 2 * placements) * 4 + offset,
      data,
      from,
      Math.min(size, room * 4 - offset),
    )
  return {
    /** Another number once a pose of the table is another. */
    revision: () => revision,
    /** Another number once one is another by more than its waves. */
    stirred: () => stirred,
    /** Whether the last image written moved a pose by more than its waves (`POSE_MOVED` in the index). */
    moving: () => held.differs === POSE_DIFFERS.stirred && held.image > 1,
    /** Writes the poses (the header); where `holdWaves`, a placement written before keeps the waves it had, at its place of this image,
     *  until the water's settings change. */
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
      const { poses, blocks } = held
      const named = layPoses(held, roots, ranks, source)
      const words = changedWords(held, named, 0),
        { placed } = words
      if (placed || held.differs >= POSE_DIFFERS.waves) revision = ++marks
      if (placed || held.differs === POSE_DIFFERS.stirred) stirred = revision
      // The table starts zeroed: a table of rigid placements alone is never written.
      sendIndex(held, device, table, words)
      // How far the poses that moved reached: read of no other.
      if (held.differs === POSE_DIFFERS.stirred)
        sendIndex(held, device, table, changedWords(held, named, placements))
      held.ranks = named
      if (held.blocked)
        writeRanges(send, blocks, held.blocked, {
          ...{ data: poses, sourceBase: 0, targetBase: 0, stride: POSE_BLOCK },
        })
    },
    copy: (encoder: GPUCommandEncoder, pool: GPUBuffer) => copyPalettes(held, table, encoder, pool),
  }
}
