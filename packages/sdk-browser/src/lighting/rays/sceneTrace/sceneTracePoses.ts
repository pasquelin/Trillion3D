import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { UNBOUNDED_EXTENT } from '../../../geometry/dag/placement/rootReach.ts'
import { writeRanges, type RangeTarget } from '../../../geometry/dag/runWrites.ts'
import { isSubmittedEncoder, onSettled } from '../../../gpu/core/frameRetire.ts'
import {
  changedWords,
  growPoses,
  listBlocks,
  newHeld,
  POSE_BLOCK,
  sendIndex,
  type PosesHeld,
} from './heldPoses.ts'
import { keepPose, keepWaves, POSE_DIFFERS, poseStands } from './keptPoses.ts'
import { copyPalettes, notePalette } from './paletteCopies.ts'
import {
  meshWordsOf,
  type PosedInto,
  type PosedMesh,
  type PosedRoot,
  type PoseMeshes,
  type PoseSource,
} from './poseSource.ts'
import { POSE_AT, POSE_MOVED } from './sceneTracePoseLayout.ts'

/**
 * THE POSES OF THE PLACEMENTS A POSE MOVES IN THE SCENE TRACE'S TABLE (#1867), from `stParams.poseWord`: a word for each placement the
 * table has room for — where its pose lies from `poseWord`, zero for a placement that has none: its tree neither deforms nor is carried
 * by waves, or it draws at rest —, with whether the pose moved since the last image of the view drawn (`POSE_MOVED`), its loss too; a word for each: how far the mark
 * of one that moved reached at most in this image and the last; then the poses, each image's, end to
 * end, laid out as `sceneTracePoseLayout.ts` says: the head (`POSE_AT`), the palette and the morph weights of the record its rows read this frame (`../../../modules/deformation/tracedPoses.ts`
 * writes them), the world, its inverse and the waves for a record the waves move. From the end of the room down lie the posed meshes, which a pass of
 * the image writes from the poses that changed (`PoseMeshes`) and the rays read. The palette of a placement that plays a track of an animation bank, which the GPU's bank pass poses into the
 * float pool, is copied from there on the GPU (`copyPoses`), after that pass.
 *
 * The cost law: an image reads the placements that may have a pose alone (`posedRanks`). One whose record is the one it was written from
 * (`PoseSource.markOf`) reads no word of it and sends nothing to the GPU, whatever the crowd beside it; one that
 * moves sends its own pose (`POSE_BLOCK`), and has its mesh posed again.
 */

/** The marks the writers give their poses (`posesWriter`.`revision`), one count for all: a writer made again never gives one given before. */
let marks = 0

/** What an image lays of a placement: its tree, its pose's words, and where its posed mesh begins, counted as the pose's own place. */
type LaidPose = { readonly tree: PosedMesh['tree']; readonly words: number; readonly mesh: number }

/** Keeps the pose a source just wrote at `held.used`, its blocks listed where the table is to hold it anew (`keepPose`). */
function layPose(
  held: PosesHeld,
  rank: number,
  { tree, words, mesh }: LaidPose,
  { gpu, mark }: { readonly gpu: boolean; readonly mark: number | undefined },
) {
  const { poses, used, image } = held
  poses[used + POSE_AT.mesh] = mesh
  // A palette the GPU poses is copied over its place (`notePalette`): zeros there, so that the pose written again reads the same.
  const palette = used + POSE_AT.palette
  if (gpu) poses.fill(0, palette, palette + poses[used + POSE_AT.joints] * PALETTE_FLOATS)
  const holds = held.holdWaves && poses[used + POSE_AT.waves] > 0
  if (holds) keepWaves(held.kept.get(rank)?.words, poses, used)
  // Waves held are not the record's.
  const own = holds ? undefined : mark
  const kept = keepPose(held.kept, rank, { ...{ poses, used, words, tree, gpu, image }, mark: own })
  if (kept.written) listBlocks(held, used, words)
  if (kept.posed) held.stale.set(rank, { rank, tree })
  return kept
}

/** The pose `laid` of the placement `rank`, written after the poses `held` holds: nothing but its place where it stands. Returns what it
 *  differs from the last by, and where the GPU poses its palette, negative where the CPU does. */
function placePose(held: PosesHeld, rank: number, laid: LaidPose, source: PoseSource) {
  const { used } = held,
    { tree, words: count, mesh } = laid
  const mark = source.markOf(rank),
    last = held.kept.get(rank)
  const stands = poseStands(last, mark, { tree, count, used, mesh })
  // A pose that stands lies among the poses already; a track's tells where the pool holds its palette all the same: the pool may move.
  const from =
    stands && !last!.gpu
      ? -1
      : source.writePose(rank, !!tree.deformation, held.poses, held.floats, used)
  if (stands && last!.gpu) held.poses[used + POSE_AT.mesh] = mesh
  const gpu = from >= 0,
    played = gpu ? source.trackOf(rank) : undefined
  const { differs, last: kept } = stands
    ? { differs: POSE_DIFFERS.none, last: last! }
    : layPose(held, rank, laid, { gpu, mark })
  kept.image = held.image
  if (!played || kept.poseMark === played.poseMark) return { differs, from, kept }
  kept.poseMark = played.poseMark
  held.stale.set(rank, { rank, tree })
  return { differs: POSE_DIFFERS.stirred, from, kept }
}

/** The placement `rank` moved in this image by its pose, its mark reaching `reach` at most in this image and the last: each view that had an image is to
 *  be told, how far it reached at most since. A reach that bounds nothing is told finite: the movers' list makes a box of it, shared with the others of its cluster. */
function noteMoved(held: PosesHeld, rank: number, reach: number) {
  const far = Math.min(reach, UNBOUNDED_EXTENT)
  for (const { moved } of held.views) moved.set(rank, Math.max(moved.get(rank) ?? 0, far))
}

/** What views still to be told waited for, by ranks that a compaction gave to other placements, made anew once the image's poses are laid: every posed placement
 *  moved, as far as any had reached. Which one a rank named is no longer known. */
function renumberMoved({ views, kept }: PosesHeld) {
  const waiting = views.filter(({ moved }) => moved.size)
  if (!waiting.length) return undefined
  let far = 0
  for (const { reach } of kept.values()) far = Math.max(far, reach)
  for (const { moved } of waiting) for (const reach of moved.values()) far = Math.max(far, reach)
  far = Math.min(far, UNBOUNDED_EXTENT)
  return () => {
    for (const { moved } of waiting) {
      moved.clear()
      for (const [rank, { reach }] of kept) moved.set(rank, clamp(reach, far, UNBOUNDED_EXTENT))
    }
  }
}

/** What the poses held for `view` to be told, none at its first image; the views let go are forgotten. */
function movedFor({ views }: PosesHeld, view: object) {
  let found: Map<number, number> | undefined
  for (let k = views.length - 1; k >= 0; k--) {
    const known = views[k]!.view.deref()
    if (!known) views.splice(k, 1)
    else if (known === view) found = views[k]!.moved
  }
  if (!found) views.push({ view: new WeakRef(view), moved: new Map() })
  return found
}

/** Marks in the index the placements of `named` and the others whose pose moved since the last image of `view`: the views share the table, and the image
 *  of one alone finds the pose another. Returns the ranks whose word the index holds. */
function tellMoved(held: PosesHeld, view: object, named: readonly number[]) {
  const moved = movedFor(held, view)
  held.told = !!moved?.size
  // Nothing moved since: a crowd that stands is not walked.
  if (!moved?.size) return named
  let others: number[] | undefined
  for (const [rank, reach] of moved) {
    held.index[rank] += POSE_MOVED
    held.reaches[rank] = reach
    if (!held.kept.has(rank)) (others ??= []).push(rank)
  }
  moved.clear()
  return others ? named.concat(others) : named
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
  const { used, room } = held
  const words = source.poseWords(rank, !!rayTracing.deformation)
  if (!words) return
  const end = used + words,
    mesh = held.meshes - meshWordsOf(rayTracing)
  if (end > mesh) throw new Error(`scene trace poses: past the room of ${room} words`)
  growPoses(held, end)
  held.meshes = mesh
  const laid = { tree: rayTracing, words, mesh: 2 * held.placements + mesh }
  const { differs, from, kept } = placePose(held, rank, laid, source)
  held.used = end
  held.differs = Math.max(held.differs, differs)
  held.index[rank] = 2 * held.placements + used
  if (differs === POSE_DIFFERS.stirred) noteMoved(held, rank, Math.max(kept.reach, reach))
  kept.reach = reach
  if (from >= 0) notePalette(held, used, from)
}

/** The poses kept of the placements `held` wrote last that this image did not write: let go, each placement told moved in this image, for it went back
 *  to its rest. */
function forget(held: PosesHeld) {
  for (const rank of held.ranks) {
    const pose = held.kept.get(rank)
    if (!pose || pose.image === held.image) continue
    held.kept.delete(rank)
    held.stale.delete(rank)
    noteMoved(held, rank, pose.reach)
    held.differs = POSE_DIFFERS.stirred
  }
}

/** Lays this image's poses of the roots `ranks` names of `roots` from `source` into what `held` holds, reading no other root. Returns the ranks whose word
 *  the index holds, `view`'s moved ones marked. */
function layPoses(
  held: PosesHeld,
  roots: readonly PosedRoot[],
  ranks: readonly number[],
  source: PoseSource,
  { view, epoch }: { readonly view: object; readonly epoch: number },
) {
  const renumber = epoch === held.epoch ? undefined : renumberMoved(held)
  held.epoch = epoch
  // Only the placements that may have a pose are read: the words of those named last are taken back first.
  for (const rank of held.ranks) held.index[rank] = 0
  held.used = held.copied = held.blocked = 0
  held.meshes = held.room
  held.image++
  held.differs = POSE_DIFFERS.none
  for (const rank of ranks) {
    const root = roots[rank]
    if (root) poseOf(held, rank, root, source)
  }
  forget(held)
  renumber?.()
  return tellMoved(held, view, ranks)
}

/** Where the blocks of the poses go: the last one ends with the poses, as a posed mesh, which the GPU alone writes, may begin there. */
const posesTarget =
  (held: PosesHeld, device: GPUDevice, table: GPUBuffer): RangeTarget =>
  (offset, data, from, size) => {
    const to = (held.at + 2 * held.placements) * 4 + offset
    device.queue.writeBuffer(table, to, data, from, Math.min(size, held.used * 4 - offset))
  }

/** The meshes `posed` on `encoder` due again where it was dropped before its submit: those another image named since stand for theirs. */
function dueAgain(held: PosesHeld, encoder: GPUCommandEncoder, posed: readonly PosedMesh[]) {
  if (isSubmittedEncoder(encoder)) return
  for (const mesh of posed)
    if (held.kept.has(mesh.rank) && !held.stale.has(mesh.rank)) held.stale.set(mesh.rank, mesh)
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
  const send = posesTarget(held, device, table)
  return {
    /** Another number once a pose of the table is another. */
    revision: () => revision,
    /** Another number once one is another by more than its waves. */
    stirred: () => stirred,
    /** Whether a pose moved by more than its waves since the last image of the view written last (`POSE_MOVED` in the index). */
    moving: () => held.told,
    /** Writes the poses (the header); where `holdWaves`, a placement written before keeps the waves it had, at its place of this image,
     *  until the water's settings change. `view` is the one the image is of: each is told what moved since its own last image; `epoch` counts the
     *  compactions of the ranks (the layout's `ranksEpoch`). */
    write(
      roots: readonly PosedRoot[],
      ranks: readonly number[],
      source: PoseSource,
      holdWaves = false,
      view: object = held,
      epoch = 0,
    ) {
      held.holdWaves = holdWaves
      if (roots.length > placements)
        throw new Error(
          `scene trace poses: ${roots.length} placements past the room for ${placements}`,
        )
      const named = layPoses(held, roots, ranks, source, { view, epoch })
      const { poses, blocks } = held
      const words = changedWords(held, named, 0),
        { placed } = words
      if (placed || held.differs >= POSE_DIFFERS.waves) revision = ++marks
      if (placed || held.differs === POSE_DIFFERS.stirred) stirred = revision
      // The table starts zeroed: a table of rigid placements alone is never written.
      sendIndex(held, device, table, words)
      // How far the poses that moved reached: read of no other.
      if (held.told) sendIndex(held, device, table, changedWords(held, named, placements))
      held.ranks = named
      if (held.blocked)
        writeRanges(send, blocks, held.blocked, {
          ...{ data: poses, sourceBase: 0, targetBase: 0, stride: POSE_BLOCK },
        })
    },
    copy: (encoder: GPUCommandEncoder, pool: GPUBuffer) => copyPalettes(held, table, encoder, pool),
    /** Writes on `encoder`, by `pose`, the posed meshes of the placements whose pose is another since the last ones written: after the palettes' copy,
     *  before any ray is cast. An image dropped before its submit posed none: they are due again. */
    pose(encoder: GPUCommandEncoder, pose: PoseMeshes, into: Omit<PosedInto, 'device' | 'table'>) {
      if (!held.stale.size) return
      const posed = [...held.stale.values()]
      pose(encoder, { ...into, device, table }, posed)
      held.stale.clear()
      onSettled(encoder, () => dueAgain(held, encoder, posed))
    },
  }
}
