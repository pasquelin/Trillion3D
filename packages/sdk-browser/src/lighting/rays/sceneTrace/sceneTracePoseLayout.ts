import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { WAVE_FLOATS } from '../../../../../sdk-core/src/fluids/waves.ts'

// The layout of a pose in the scene trace's table (#1867, `sceneTracePoses.ts`): its head, its palette, its weights, its waves, then its
// nodes' reaches (`sceneTraceReaches.ts`). Apart, so that the writer of the poses and the measure of their reaches both read it.

/** The words of a pose before its palette, by name: its joints, its targets and its waves (`waves`, 0 for none), how far it moves a
 *  vertex (`reach`) and how far its waves alone do (`waveReach`, the placement's units), and where its nodes' reaches begin from the
 *  pose's first word (`nodes`, 0 for a tree that does not deform: `sceneTraceReaches.ts`). */
export const POSE_AT = {
  joints: 0,
  targets: 1,
  reach: 2,
  waves: 3,
  waveReach: 4,
  nodes: 5,
  palette: 6,
} as const

/** The floats of a pose's waves before the waves themselves: the placement's world matrix this frame, then its inverse. */
export const POSE_WORLD_FLOATS = 2 * 16

/** Where the waves of a pose of `joints` joints and `targets` targets begin: after its head, its palette and its weights — the world
 *  matrix and its inverse (`POSE_WORLD_FLOATS`), then `WAVE_FLOATS` floats a wave. */
export const poseWavesAt = (joints: number, targets: number) =>
  POSE_AT.palette + joints * PALETTE_FLOATS + targets

/** The words of a pose of `joints` joints, `targets` targets and `waves` waves (`poseWavesAt`), before its nodes' reaches. */
export const poseWordsOf = (joints: number, targets: number, waves = 0) =>
  poseWavesAt(joints, targets) + (waves ? POSE_WORLD_FLOATS + waves * WAVE_FLOATS : 0)
