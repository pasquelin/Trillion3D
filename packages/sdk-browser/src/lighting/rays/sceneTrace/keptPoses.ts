import { WAVE_FIELDS, WAVE_FLOATS } from '../../../../../sdk-core/src/fluids/waves.ts'
import type { PosedTree } from './poseSource.ts'
import { POSE_AT, POSE_WORLD_FLOATS, poseWavesAt } from './sceneTracePoseLayout.ts'

// A placement's pose as written last, and what an image's pose is against it (`sceneTracePoses.ts`).

/** A placement's pose as written last (`posesWriter`): its tree, whether the GPU poses its palette, the mark its track was posed at, where it lay
 *  among the poses, its words, the mark of the record they were read from (`PoseSource.markOf`, none where they are not that record's), and
 *  the image it was written for, its root's reach then (`PosedRoot.reach`). */
export type KeptPose = {
  tree: PosedTree
  gpu: boolean
  poseMark: number
  at: number
  words: Uint32Array
  recordMark: number | undefined
  image: number
  reach: number
}

/** What a pose differs from the one written last by: nothing; its waves; or the rest of it — its palette, its weights, its world, its shape. */
export const POSE_DIFFERS = { none: 0, waves: 1, stirred: 2 } as const

/** What the `count` words of `poses` at `at` differ from `last` by (`POSE_DIFFERS`): the place of its posed mesh moves no triangle. */
function difference(poses: Uint32Array, at: number, last: Uint32Array, count: number) {
  const waves = count - poses[at + POSE_AT.waves] * WAVE_FLOATS
  let differs: number = POSE_DIFFERS.none
  for (let k = 0; k < count; k++) {
    if (poses[at + k] === last[k] || k === POSE_AT.mesh) continue
    if (k < waves) return POSE_DIFFERS.stirred
    differs = POSE_DIFFERS.waves
  }
  return differs
}

/** What the image writes of a pose, among the image's `poses`: where it lies, its words, its tree, whether the GPU poses its palette. */
export interface PoseWritten {
  readonly poses: Uint32Array
  readonly used: number
  readonly words: number
  readonly tree: PosedTree
  readonly gpu: boolean
  readonly mark: number | undefined
  readonly image: number
}

/** Whether the pose `last` is the one a record marked `mark` gives the tree `tree`, `count` words of it at `used`, its posed mesh at `mesh`:
 *  nothing of it is read again. */
export const poseStands = (
  last: KeptPose | undefined,
  mark: number | undefined,
  { tree, count, used, mesh }: { tree: PosedTree; count: number; used: number; mesh: number },
): last is KeptPose =>
  mark !== undefined &&
  last?.recordMark === mark &&
  last.tree === tree &&
  last.words.length === count &&
  last.words[POSE_AT.mesh] === mesh &&
  last.at === used

/** Keeps the pose just written in `kept` under `rank`; returns what it differs from the one kept last by (`POSE_DIFFERS`, stirred for one that had
 *  none), whether the table is to be written again there, and whether its posed mesh is. */
export function keepPose(
  kept: Map<number, KeptPose>,
  rank: number,
  { poses, used, words, tree, gpu, mark, image }: PoseWritten,
) {
  let last = kept.get(rank)
  const alike = last?.tree === tree && last.gpu === gpu && last.words.length === words
  const differs = alike ? difference(poses, used, last!.words, words) : POSE_DIFFERS.stirred
  const placed = last?.words[POSE_AT.mesh] === poses[used + POSE_AT.mesh]
  const posed = !placed || differs !== POSE_DIFFERS.none
  if (!last || last.words.length !== words) {
    last = {
      ...{ tree, gpu, poseMark: Number.NaN, at: -1, words: new Uint32Array(words) },
      ...{ recordMark: mark, image, reach: last?.reach ?? 0 },
    }
    kept.set(rank, last)
  }
  if (posed) last.words.set(poses.subarray(used, used + words))
  const written = posed || last.at !== used
  last.tree = tree
  last.gpu = gpu
  last.at = used
  last.recordMark = mark
  last.image = image
  return { differs, written, posed, last }
}

/** Where a wave's phase lies among its floats: the one that time moves. */
const PHASE = WAVE_FIELDS.indexOf('phase')

/** Puts back in the pose at `used` of `poses` the phases of the waves `last` was written with: not its world. None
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
}
