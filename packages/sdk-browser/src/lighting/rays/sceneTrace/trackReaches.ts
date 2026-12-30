import { composeMatrix4At } from '../../../../../math/src/matrix/matrix4Compose.ts'
import {
  dotQuaternion,
  lengthQuaternion,
  normalizeQuaternion,
} from '../../../../../math/src/quaternion/quaternion.ts'
import { distanceVector3 } from '../../../../../math/src/vector/vector.ts'
import { maxStretch } from '../../../../../math/src/projection/projectionOracles.ts'
import {
  ANIMATION_BANK_INVERSE_FLOATS,
  ANIMATION_BANK_KEY_FLOATS,
} from '../../../../../sdk-core/src/contracts/writtenFormats.ts'
import type { BankBake, BankTrack } from '../../../../../sdk-core/src/scene/core/animationBanks.ts'
import { JOINT_REACH, ROUND_UP } from './sceneTraceReaches.ts'

/** How far a track of an animation bank carries each joint's vertices, over its whole clip (`jointReaches`' floats, none while they are not
 *  measured), and the most of them. */
export interface TrackReaches {
  readonly joints: Float32Array | undefined
  readonly most: number
}

const UNIT = [1, 1, 1]
/** The key read last: its unit rotation, and its matrix. */
const turn = new Float64Array(4)
const key = new Float64Array(16)

/** Reads the key at `k` of `pool` into `turn` and `key`: no turn for a rotation of no length, as the GPU's bank pass reads it (`bankKey`). */
function readKey(pool: Float32Array, k: number) {
  for (let c = 0; c < 4; c++) turn[c] = pool[k + 3 + c]
  if (lengthQuaternion(turn) > 0) normalizeQuaternion(turn)
  else turn[3] = 1
  composeMatrix4At(key, 0, pool, k, turn, 0, UNIT, 0)
}

/** How far `key`, past the inverse bind at `b` of `pool`, carries a vertex of the ball at `ball` of `balls`: as `jointReaches` says. */
function keyReach(pool: Float32Array, b: number, balls: Float32Array, ball: number) {
  let moved = 0,
    turned = 0
  for (let row = 0; row < 3; row++) {
    let along = key[row + 12] - balls[ball + row]
    for (let column = 0; column < 4; column++) {
      const a =
        key[row] * pool[b + column] +
        key[row + 4] * pool[b + 4 + column] +
        key[row + 8] * pool[b + 8 + column]
      along += a * (column < 3 ? balls[ball + column] : 1)
      if (column < 3) turned += (a - (column === row ? 1 : 0)) ** 2
    }
    moved += along * along
  }
  return Math.sqrt(moved) + Math.sqrt(turned) * balls[ball + 3]
}

/** How far the blend of the keys at `a` and `b` of `pool` carries a vertex `far` from the pivot past the nearer of the two: half the translation's step, for it goes straight, and
 *  the arc of the turn, by the shorter way, whose points lie within 1/√2 of its chord from an end. */
function blendReach(pool: Float32Array, a: number, b: number, far: number) {
  const lengths = lengthQuaternion(pool, a + 3) * lengthQuaternion(pool, b + 3)
  const cos = lengths > 0 ? dotQuaternion(pool, pool, a + 3, b + 3) / lengths : 0
  const chord = 2 * Math.sqrt(Math.max(0, 1 - cos * cos)) * far
  return 0.5 * distanceVector3(pool, pool, a, b) + Math.SQRT1_2 * chord
}

/** How far from the joint `j` of `bake` the farthest vertex of its ball lies, whatever the joint's turn: its inverse bind stretches by `stretch`. */
function farOfJoint(
  pool: Float32Array,
  { inverseAt }: BankBake,
  j: number,
  balls: Float32Array,
  stretch: number,
) {
  const b = inverseAt + j * ANIMATION_BANK_INVERSE_FLOATS,
    ball = 4 * j
  let centre = 0
  for (let row = 0; row < 12; row += 4) {
    const along =
      pool[b + row] * balls[ball] +
      pool[b + row + 1] * balls[ball + 1] +
      pool[b + row + 2] * balls[ball + 2] +
      pool[b + row + 3]
    centre += along * along
  }
  return Math.sqrt(centre) + balls[ball + 3] * stretch
}

/** The reach over the clip `bake` of the joint `j`, its ball at rest at `ball` of `balls`: the farthest its keys carry a vertex of the ball, and the most two of them
 *  blended pass the nearer one by. */
function reachOfJoint(
  pool: Float32Array,
  bake: BankBake,
  j: number,
  balls: Float32Array,
  stretch: number,
) {
  const { joints, frames, inverseAt, keysAt } = bake,
    b = inverseAt + j * ANIMATION_BANK_INVERSE_FLOATS,
    ball = 4 * j,
    far = farOfJoint(pool, bake, j, balls, stretch)
  const keyAt = (frame: number) => keysAt + (frame * joints + j) * ANIMATION_BANK_KEY_FLOATS
  let most = 0,
    step = 0
  for (let frame = 0; frame < frames; frame++) {
    readKey(pool, keyAt(frame))
    most = Math.max(most, keyReach(pool, b, balls, ball))
    if (frame) step = Math.max(step, blendReach(pool, keyAt(frame - 1), keyAt(frame), far))
  }
  return most + step
}

/** The keys the images measure at most, one each: a clip of a few seconds in one image, a long one or many over the next.
 *  @internal Read by trackReaches.test.ts. */
export const KEYS_AN_IMAGE = 4000
let keysLeft = KEYS_AN_IMAGE

/** An image begins: it measures `KEYS_AN_IMAGE` keys again (`trackReaches`). */
export function allowTrackKeys() {
  keysLeft = KEYS_AN_IMAGE
}

/** The measure of a track over a mesh's balls: the joints measured so far and the most of them, and what stands for them until all are. */
type Measure = { next: number; joints: Float32Array; most: number; answer: TrackReaches }

/** A bound of how far `track` moves a vertex of `balls`, with no key read. Its clip keeps each joint's place in its `bounds`, which say nothing of the turns
 *  (`motion/bank.rs`; at a `boundsScale` of one or more): a vertex, as far from its joint as ever, is no farther from its rest place than the bounds'
 *  farthest corner from its ball's centre, past that length and the ball's radius. */
function boundsReach({ banks, item }: BankTrack, balls: Float32Array) {
  const { pool } = banks,
    { bounds, bake: of } = banks.items[item],
    bake = banks.bakes[of]
  let most = 0
  for (let j = 0; j < bake.joints; j++) {
    const radius = balls[4 * j + 3]
    if (!(radius >= 0)) continue
    let corner = 0
    for (let a = 0; a < 3; a++) {
      const centre = balls[4 * j + a]
      corner += Math.max(centre - bounds[a], bounds[a + 3] - centre) ** 2
    }
    const stretch = maxStretch(pool, bake.inverseAt + j * ANIMATION_BANK_INVERSE_FLOATS)
    most = Math.max(most, Math.sqrt(corner) + farOfJoint(pool, bake, j, balls, stretch) + radius)
  }
  return most * ROUND_UP
}

/** Measures the next joints of `track` into `m`, while the image has keys left to read. */
function measureOn(m: Measure, { banks, item }: BankTrack, balls: Float32Array) {
  const { pool } = banks,
    bake = banks.bakes[banks.items[item].bake]
  for (; m.next < bake.joints && keysLeft > 0; m.next++) {
    const j = m.next,
      at = j * JOINT_REACH.floats
    // A turn stretches nothing: a joint's stretch is its inverse bind's, whatever the key.
    const stretch = maxStretch(pool, bake.inverseAt + j * ANIMATION_BANK_INVERSE_FLOATS)
    m.joints[at + JOINT_REACH.stretch] = stretch * ROUND_UP
    if (!(balls[4 * j + 3] >= 0)) continue
    keysLeft -= bake.frames
    m.joints[at + JOINT_REACH.reach] = reachOfJoint(pool, bake, j, balls, stretch) * ROUND_UP
    m.most = Math.max(m.most, m.joints[at + JOINT_REACH.reach])
  }
  if (m.next === bake.joints) m.answer = { joints: m.joints, most: m.most }
}

const measured = new WeakMap<Float32Array, WeakMap<BankTrack, Measure>>()

/**
 * HOW FAR A BANK'S TRACK MOVES THE VERTICES OF EACH JOINT, whatever second it is at (`balls`, the joints' balls at rest,
 * `RayTracingDeformation.balls`): the palette is the GPU's, so no image can measure its pose, and the walk grows each box by what the clip
 * moves at most. The most over its keys, and between two keys what the blend can pass them by. Measured once a track and a mesh, no image
 * held for it: `KEYS_AN_IMAGE` keys an image, all tracks together (`allowTrackKeys`), the clip's own bounds standing for the measure until it
 * is whole — boxes too large, the same image.
 */
export function trackReaches(track: BankTrack, balls: Float32Array): TrackReaches {
  let tracks = measured.get(balls)
  if (!tracks) measured.set(balls, (tracks = new WeakMap()))
  let m = tracks.get(track)
  if (!m) {
    const { bakes, items } = track.banks,
      { bake } = items[track.item]
    const joints = new Float32Array(bakes[bake].joints * JOINT_REACH.floats)
    const answer = { joints: undefined, most: boundsReach(track, balls) }
    tracks.set(track, (m = { next: 0, joints, most: 0, answer }))
  }
  if (!m.answer.joints) measureOn(m, track, balls)
  return m.answer
}
