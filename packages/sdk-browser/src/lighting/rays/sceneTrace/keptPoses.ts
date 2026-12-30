import { WAVE_FIELDS, WAVE_FLOATS } from '../../../../../sdk-core/src/fluids/waves.ts'
import type { RayTracingDeformation } from '../../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { POSE_AT, POSE_WORLD_FLOATS, poseWavesAt } from './sceneTracePoseLayout.ts'
import { jointReaches, writeSetReaches } from './sceneTraceReaches.ts'
import type { TrackReaches } from './trackReaches.ts'

// A placement's pose as written last, and what an image's pose is against it (`sceneTracePoses.ts`).

/** A placement's pose as written last (`posesWriter`): its tree's sets, whether the GPU poses its palette, where it lay among the poses,
 *  its words then its sets' reaches, the mark of the record they were read from (`PoseSource.markOf`, none where they are not that record's), and
 *  the image it was written for, its root's reach then (`PosedRoot.reach`). */
export type KeptPose = {
  sets: Uint32Array | undefined
  gpu: boolean
  /** How far the track it plays carries each joint, and the mark it was posed at. */
  track: TrackReaches | undefined
  poseMark: number
  at: number
  words: Uint32Array
  recordMark: number | undefined
  image: number
  reach: number
}

/** What a pose differs from the one written last by: nothing; how far its boxes grow alone, which moves no triangle; its waves; or the rest
 *  of it — its palette, its weights, its world, its shape. */
export const POSE_DIFFERS = { none: 0, boxes: 1, waves: 2, stirred: 3 } as const

/** What the `count` words of `poses` at `at` differ from `last`'s first by (`POSE_DIFFERS`). */
function difference(poses: Uint32Array, at: number, last: Uint32Array, count: number) {
  const waves = count - poses[at + POSE_AT.waves] * WAVE_FLOATS
  let differs: number = POSE_DIFFERS.none
  for (let k = 0; k < count; k++) {
    if (poses[at + k] === last[k]) continue
    if (k === POSE_AT.reach) differs = Math.max(differs, POSE_DIFFERS.boxes)
    else if (k >= waves || k === POSE_AT.waveReach) differs = POSE_DIFFERS.waves
    else return POSE_DIFFERS.stirred
  }
  return differs
}

/** What the image writes of a pose, among the image's `poses` (`floats` the same buffer): where it lies, its words, its sets' floats after
 *  them, whether the GPU poses its palette and how far the track it plays carries each joint. */
export interface PoseWritten {
  readonly poses: Uint32Array
  readonly floats: Float32Array
  readonly used: number
  readonly words: number
  readonly sets: number
  readonly gpu: boolean
  readonly track: TrackReaches | undefined
  readonly mark: number | undefined
  readonly image: number
}

/** Whether the pose `last` is the one a record marked `mark` gives a tree of sets `nodeSets`, `count` words of it at `used`:
 *  nothing of it is read again. */
export const poseStands = (
  last: KeptPose | undefined,
  mark: number | undefined,
  nodeSets: Uint32Array | undefined,
  count: number,
  used: number,
): last is KeptPose =>
  mark !== undefined &&
  last?.recordMark === mark &&
  last.sets === nodeSets &&
  last.words.length === count &&
  last.at === used

/** The joints' reaches of the pose measured last (`jointReaches`), grown as a pose needs: one scratch for every writer. */
let scratch: Float32Array = new Float32Array(0)

/**
 * The reaches of the sets of the pose `pose` just written, its tree deforming by `deformation` or not at all: measured only where the pose
 * differs from the one `kept` last — a placement at rest reads no set —, else copied from it where the pose moved among the poses. Keeps
 * the pose in `kept` under `rank`; returns what it differs by (`POSE_DIFFERS`, stirred for one that had none) and whether the table is to be
 * written again there.
 */
export function keepPose(
  kept: Map<number, KeptPose>,
  rank: number,
  deformation: Pick<RayTracingDeformation, 'nodeSets' | 'balls'> | undefined,
  { poses, floats, used, words, sets, gpu, track, mark, image }: PoseWritten,
) {
  const nodeSets = deformation?.nodeSets
  let last = kept.get(rank)
  const alike = last?.sets === nodeSets && last?.gpu === gpu && last?.words.length === words + sets
  let differs = alike ? difference(poses, used, last!.words, words) : POSE_DIFFERS.stirred
  const same = differs === POSE_DIFFERS.none && last!.track === track
  // The measure of its track is whole: samples gathered through what stood for it start over, as a clip whose bounds were scaled down may ask.
  if (track?.joints && last?.track && !last.track.joints)
    differs = Math.max(differs, POSE_DIFFERS.waves)
  if (last && same) {
    if (last.at !== used) poses.set(last.words.subarray(words), used + words)
  } else {
    if (deformation) {
      // A palette the GPU poses is not known here: its sets reach as far as its track carries their joints.
      const reaches = gpu
        ? track?.joints
        : (scratch = jointReaches(floats, used, deformation.balls, scratch))
      writeSetReaches(floats, used, used + words, sets, deformation.nodeSets, reaches)
    }
    if (last?.words.length !== words + sets) {
      const own = new Uint32Array(words + sets)
      last = {
        sets: nodeSets,
        gpu,
        track,
        poseMark: Number.NaN,
        at: -1,
        words: own,
        recordMark: mark,
        image,
        reach: 0,
      }
      kept.set(rank, last)
    }
    last.sets = nodeSets
    last.gpu = gpu
    last.track = track
    last.words.set(poses.subarray(used, used + words + sets))
  }
  const written = !same || last.at !== used
  last.at = used
  last.recordMark = mark
  last.image = image
  return { differs, written, last }
}

/** Where a wave's phase lies among its floats: the one that time moves. */
const PHASE = WAVE_FIELDS.indexOf('phase')

/** Puts back in the pose at `used` of `poses` the phases of the waves `last` was written with, and how far those reach: not its world. None
 *  where a wave is another by more than its phase — new settings of the water —: the waves asked are met, held from there. */
export function keepWaves(last: Uint32Array | undefined, poses: Uint32Array, used: number) {
  const waves = poses[used + POSE_AT.waves]
  if (!last || !waves) return
  for (const count of [POSE_AT.joints, POSE_AT.targets, POSE_AT.waves])
    if (last[count] !== poses[used + count]) return
  const from = poseWavesAt(last[POSE_AT.joints], last[POSE_AT.targets]) + POSE_WORLD_FLOATS,
    end = from + waves * WAVE_FLOATS
  for (let k = from; k < end; k++)
    if ((k - from) % WAVE_FLOATS !== PHASE && last[k] !== poses[used + k]) return
  for (let k = from + PHASE; k < end; k += WAVE_FLOATS) poses[used + k] = last[k]
  poses[used + POSE_AT.waveReach] = last[POSE_AT.waveReach]
  // Its whole reach holds theirs, never less than where they were held: positive floats, in the order of their words.
  poses[used + POSE_AT.reach] = Math.max(poses[used + POSE_AT.reach], last[POSE_AT.reach])
}
