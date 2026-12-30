/**
 * THE POSES THE SCENE TRACE READS (#1867): a ray that meets a mesh that deforms moves the triangles it tests by the pose of the
 * placement it entered, so each image the trace's table holds, for each deformed placement, the pose of the record its rows read this
 * frame (`../../lighting/rays/sceneTrace/sceneTracePoseLayout.ts` lays it out, `POSE_AT`): its joints and targets — none of a source the
 * record does not draw this frame (`KIND_SKIN`, `KIND_MORPH`, `KIND_WAVE`) —, how far it moves a vertex, its palette and its morph
 * weights, and its waves: how far they move a vertex (the frame's own measure, `Records.waveReach`), the placement's world, its
 * inverse and the waves of this frame. The
 * record the rows read is the root's own (`frameRecords.ts`, written by the CPU) or the track of an animation bank it plays
 * (`bankTracks.ts`): that palette the GPU's bank pass poses into the float pool, so the trace copies it from there on the GPU.
 */
import type { PlayedTrack } from './bankedRoots.ts'
import { PALETTE_FLOATS } from '../../../../sdk-core/src/world/animation/engine.ts'
import {
  POSE_AT,
  POSE_WORLD_FLOATS,
  poseWavesAt,
  poseWordsOf,
} from '../../lighting/rays/sceneTrace/sceneTracePoseLayout.ts'
import type { Records } from './frameRecords.ts'
import {
  KIND_MORPH,
  KIND_SKIN,
  KIND_WAVE,
  RECORD_WORD,
  recordLayout,
  WAVE_FLOATS,
} from './layout.ts'

/** What a traced pose reads of a session's deformation (`SessionDeformation`): its records, the record of each root, the tracks of its
 *  banks — the record a root plays and which track it is —, and the block's first float in the float pool. */
export interface PosedDeformation {
  readonly frame: Pick<Records, 'block' | 'words' | 'bases' | 'reach' | 'waveReach' | 'marks'>
  entryOf(rank: number): number
  readonly tracks: {
    named(rank: number): number | undefined
    trackOf(rank: number): PlayedTrack | undefined
  }
  readonly base: number
}

/** The record the rows of root `rank` read (`SessionDeformation.rowWord`): a track's while it plays one, else its own; -1 for none. */
const readOf = (d: PosedDeformation, rank: number) => d.tracks.named(rank) ?? d.entryOf(rank)

/** The first float of record `entry`, -1 for none. */
const recordAt = (d: PosedDeformation, entry: number) =>
  entry < 0 ? -1 : (d.frame.bases[entry] ?? 0) - 1

/** The joints, the targets and the waves of the record at `at` the frame draws (`kinds`): none of a source it does not, nor joints or
 *  targets for a tree that does not deform (`deforms`), whose corners name no joint and no move. A soft source moves no vertex of a
 *  run-time page (its pages name none, `FLAG_SOFT_SOURCE`), so none of a run-time tree's either. */
function drawnShape({ words }: PosedDeformation['frame'], at: number, deforms: boolean) {
  const kinds = words[at + RECORD_WORD.kinds]
  return {
    joints: deforms && kinds & KIND_SKIN ? words[at + RECORD_WORD.joints] : 0,
    targets: deforms && kinds & KIND_MORPH ? words[at + RECORD_WORD.targets] : 0,
    waves: kinds & KIND_WAVE ? words[at + RECORD_WORD.waves] : 0,
  }
}

/** Writes the waves of the record at `at` of `frame` (`waves` of them, `layout` its parts) into the pose at `o` of `floats`, of
 *  `joints` joints and `targets` targets: the world and its inverse this frame, then the waves this frame (`poseWavesAt`). */
function writeWaves(
  frame: PosedDeformation['frame'],
  at: number,
  layout: ReturnType<typeof recordLayout>,
  shape: { joints: number; targets: number; waves: number },
  floats: Float32Array,
  o: number,
) {
  const { block } = frame,
    world = at + layout.world,
    wave = at + layout.wave,
    { waves } = shape
  const into = o + poseWavesAt(shape.joints, shape.targets)
  floats.set(block.subarray(world, world + POSE_WORLD_FLOATS), into)
  floats.set(block.subarray(wave, wave + waves * WAVE_FLOATS), into + POSE_WORLD_FLOATS)
}

/** The words the traced pose of root `rank` takes, 0 for a root that reads no record or one that moves nothing; of a root whose
 *  tree does not deform (`deforms`), its waves alone. */
function tracedPoseWords(d: PosedDeformation, rank: number, deforms: boolean) {
  const at = recordAt(d, readOf(d, rank))
  if (at < 0) return 0
  const { joints, targets, waves } = drawnShape(d.frame, at, deforms)
  return joints || targets || waves ? poseWordsOf(joints, targets, waves) : 0
}

/**
 * Writes the traced pose of root `rank` into `words` and `floats` (one buffer) from `o`: its counts, its reach (0 for a track's: `trackReaches` knows it), this frame's weights,
 * and, of a record the CPU writes, its palette. Returns the float of the float pool its palette is copied from where the root plays a
 * bank's track — the GPU poses that one alone —, -1 otherwise: a root that can play a track but plays none reads its own record
 * (`bankedRoots.ts`, `named` its own entry), which the CPU wrote.
 */
function writeTracedPose(
  d: PosedDeformation,
  rank: number,
  deforms: boolean,
  words: Uint32Array,
  floats: Float32Array,
  o: number,
) {
  const own = d.entryOf(rank),
    named = d.tracks.named(rank),
    entry = named ?? own,
    at = recordAt(d, entry),
    track = at >= 0 && entry !== own
  if (at < 0) return -1
  const { frame } = d
  const shape = drawnShape(frame, at, deforms),
    { joints, targets, waves } = shape
  const head = frame.words
  const layout = recordLayout({
    joints: head[at + RECORD_WORD.joints],
    targets: head[at + RECORD_WORD.targets],
    waves: head[at + RECORD_WORD.waves],
    soft: head[at + RECORD_WORD.soft],
  })
  words[o + POSE_AT.joints] = joints
  words[o + POSE_AT.targets] = targets
  words[o + POSE_AT.waves] = waves
  // Always written: a pose's buffer is reused from one image to the next, and the walk reads it whatever the waves.
  floats[o + POSE_AT.waveReach] = waves ? frame.waveReach[entry] : 0
  if (waves) writeWaves(frame, at, layout, shape, floats, o)
  floats[o + POSE_AT.reach] = track ? 0 : frame.reach[entry]
  const palette = at + layout.palette,
    weights = o + POSE_AT.palette + joints * PALETTE_FLOATS
  floats.set(frame.block.subarray(at + layout.weights, at + layout.weights + targets), weights)
  if (track) return d.base + palette
  floats.set(frame.block.subarray(palette, palette + joints * PALETTE_FLOATS), o + POSE_AT.palette)
  return -1
}

/** The traced poses of the roots of `deformation`, by the root's rank in the cut: what the scene trace's table writes
 *  (`sceneTracePoses.ts`). */
export const tracedPoseSource = (deformation: PosedDeformation) => ({
  trackOf: (rank: number) => deformation.tracks.trackOf(rank),
  // None before a frame wrote the record.
  markOf: (rank: number) => deformation.frame.marks[readOf(deformation, rank)] || undefined,
  poseWords: (rank: number, deforms: boolean) => tracedPoseWords(deformation, rank, deforms),
  writePose: (
    rank: number,
    deforms: boolean,
    words: Uint32Array,
    floats: Float32Array,
    o: number,
  ) => writeTracedPose(deformation, rank, deforms, words, floats, o),
})
