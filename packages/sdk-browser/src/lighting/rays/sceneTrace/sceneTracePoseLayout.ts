import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { WAVE_FLOATS } from '../../../../../sdk-core/src/fluids/waves.ts'

// The layout of a pose in the scene trace's table (#1867, `sceneTracePoses.ts`): its head, its palette, its weights, then its waves; and of the
// posed mesh a pass of the image writes from it (`modules/deformation/tracedMeshes.ts`), which the rays read (`sceneTraceDeformWgsl.ts`).

/** The words of a pose before its palette, by name: its joints, its targets and its waves (0 for none), and where its posed mesh begins
 *  (`mesh`), counted as the pose's own place is. */
export const POSE_AT = { joints: 0, targets: 1, waves: 2, mesh: 3, palette: 4 } as const

/** The floats of a node's box in a posed mesh: its least corner, then its greatest. */
export const POSED_BOX_WORDS = 6

/** The words of the posed mesh of a tree of `nodes` nodes and `vertices` vertices: a box a node, breadth first, then three floats a vertex. */
export const posedMeshWords = (nodes: number, vertices: number) =>
  POSED_BOX_WORDS * nodes + 3 * vertices

/** The floats of a pose's waves before the waves themselves: the placement's world matrix this frame, then its inverse. */
export const POSE_WORLD_FLOATS = 2 * 16

/** Where the waves of a pose of `joints` joints and `targets` targets begin: after its head, its palette and its weights — the world
 *  matrix and its inverse (`POSE_WORLD_FLOATS`), then `WAVE_FLOATS` floats a wave. */
export const poseWavesAt = (joints: number, targets: number) =>
  POSE_AT.palette + joints * PALETTE_FLOATS + targets

/** The words of a pose of `joints` joints, `targets` targets and `waves` waves (`poseWavesAt`). */
export const poseWordsOf = (joints: number, targets: number, waves = 0) =>
  poseWavesAt(joints, targets) + (waves ? POSE_WORLD_FLOATS + waves * WAVE_FLOATS : 0)

/** A placement's word (`stParams.poseWord`): where its pose lies from there (`POSE_PLACE`), 0 for none, and whether the pose is another
 *  than at the last image by more than its waves (`POSE_MOVED`), which the culling's word tells the rays (`sceneCullWgsl.ts`). */
export const POSE_MOVED = 2 ** 31
export const POSE_PLACE = POSE_MOVED - 1
