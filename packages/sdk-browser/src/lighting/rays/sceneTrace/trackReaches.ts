import { composeMatrix4At } from '../../../../../math/src/matrix/matrix4Compose.ts'
import {
  lengthQuaternion,
  normalizeQuaternion,
} from '../../../../../math/src/quaternion/quaternion.ts'
import {
  ANIMATION_BANK_INVERSE_FLOATS,
  ANIMATION_BANK_KEY_FLOATS,
} from '../../../../../sdk-core/src/contracts/writtenFormats.ts'
import type { BankTrack } from '../../../../../sdk-core/src/scene/core/animationBanks.ts'
import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { wordsOf } from '../../../gpu/core/wordViews.ts'
import { POSE_AT } from './sceneTracePoseLayout.ts'
import { JOINT_REACH, jointReaches } from './sceneTraceReaches.ts'

/** How far a track of an animation bank carries each joint's vertices, over its whole clip (`jointReaches`' floats), and the most of them. */
export interface TrackReaches {
  readonly joints: Float32Array
  readonly most: number
}

const UNIT = [1, 1, 1]
/** The most a point of an arc lies from its nearer end, over the arc's chord, for the half turn two blended keys are at most apart. */
const ARC_OVER_CHORD = Math.SQRT1_2

/** Writes the palette of key `key` of `track`'s bake into `floats` from `at`: each joint's pose times its inverse bind, as the GPU's bank
 *  pass writes it (`bankJoint`). */
function writeKey({ banks, item }: BankTrack, key: number, floats: Float32Array, at: number) {
  const { pool, bakes, items } = banks
  const { joints, inverseAt, keysAt } = bakes[items[item].bake]
  const q = new Float64Array(4),
    m = new Float64Array(16)
  for (let j = 0; j < joints; j++) {
    const k = keysAt + (key * joints + j) * ANIMATION_BANK_KEY_FLOATS,
      inverse = inverseAt + j * ANIMATION_BANK_INVERSE_FLOATS,
      out = at + j * PALETTE_FLOATS
    for (let c = 0; c < 4; c++) q[c] = pool[k + 3 + c]
    if (lengthQuaternion(q) > 0) normalizeQuaternion(q)
    else q[3] = 1
    composeMatrix4At(m, 0, pool, k, q, 0, UNIT, 0)
    for (let row = 0; row < 3; row++)
      for (let column = 0; column < 4; column++)
        floats[out + row * 4 + column] =
          m[row] * pool[inverse + column] +
          m[row + 4] * pool[inverse + 4 + column] +
          m[row + 8] * pool[inverse + 8 + column] +
          (column === 3 ? m[row + 12] : 0)
  }
}

/** The most each joint of the palette at `b` carries a vertex of its ball away from where the palette at `a` puts it, kept in `steps`. */
function keepSteps(
  floats: Float32Array,
  a: number,
  b: number,
  balls: Float32Array,
  steps: Float64Array,
) {
  for (let j = 0; j < steps.length; j++) {
    let moved = 0,
      turned = 0
    for (let row = 0; row < 3; row++) {
      const at = j * PALETTE_FLOATS + row * 4
      let along = floats[b + at + 3] - floats[a + at + 3]
      for (let c = 0; c < 3; c++) {
        const by = floats[b + at + c] - floats[a + at + c]
        along += by * balls[4 * j + c]
        turned += by * by
      }
      moved += along * along
    }
    const r = balls[4 * j + 3]
    if (r >= 0) steps[j] = Math.max(steps[j], Math.sqrt(moved) + Math.sqrt(turned) * r)
  }
}

/** The reaches of `track` over the balls at rest `balls`, measured (`trackReaches`). */
function measure(track: BankTrack, balls: Float32Array): TrackReaches {
  const { joints, frames } = track.banks.bakes[track.banks.items[track.item].bake]
  const size = POSE_AT.palette + joints * PALETTE_FLOATS
  // This key's pose, then the one before it.
  const poses = new Float32Array(2 * size)
  wordsOf(poses)[POSE_AT.joints] = joints
  const kept = new Float32Array(joints * JOINT_REACH.floats),
    steps = new Float64Array(joints)
  let read = new Float32Array(joints * JOINT_REACH.floats)
  for (let key = 0; key < frames; key++) {
    if (key) poses.copyWithin(size, 0, size)
    writeKey(track, key, poses, POSE_AT.palette)
    read = jointReaches(poses, 0, balls, read) as typeof read
    for (let k = 0; k < kept.length; k++) kept[k] = Math.max(kept[k], read[k])
    if (key) keepSteps(poses, size + POSE_AT.palette, POSE_AT.palette, balls, steps)
  }
  let most = 0
  for (let j = 0; j < joints; j++) {
    const at = j * JOINT_REACH.floats + JOINT_REACH.reach
    kept[at] += ARC_OVER_CHORD * steps[j]
    most = Math.max(most, kept[at])
  }
  return { joints: kept, most }
}

const measured = new WeakMap<Float32Array, WeakMap<BankTrack, TrackReaches>>()

/**
 * HOW FAR A BANK'S TRACK MOVES THE VERTICES OF EACH JOINT, whatever second it is at (`balls`, the joints' balls at rest,
 * `RayTracingDeformation.balls`): the palette is the GPU's, so no image can measure its pose, and the walk grows each box by what the clip
 * moves at most. The most over its keys, and between two keys what the blend can pass them by. Measured once a track and a mesh.
 */
export function trackReaches(track: BankTrack, balls: Float32Array) {
  let tracks = measured.get(balls)
  if (!tracks) measured.set(balls, (tracks = new WeakMap()))
  let reaches = tracks.get(track)
  if (!reaches) tracks.set(track, (reaches = measure(track, balls)))
  return reaches
}
