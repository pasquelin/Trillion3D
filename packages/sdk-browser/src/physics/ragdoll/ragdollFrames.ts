/**
 * Frames of a ragdoll's bones, in flat arrays read through views made once: a position, a
 * quaternion and a scale each, composed down a chain — the
 * parent's scale on the child's position and scale, no shear —, taken back into a parent's
 * frame, a point carried into and out of one, and turned as one about a point. No call allocates.
 */
import {
  conjugateQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
  rotateByQuaternion,
  slerpQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { lerp } from '../../../../math/src/scalar/reals.ts'
import { frameAcross } from '../../../../math/src/vector/frame.ts'
import {
  crossVector3,
  isZeroVector3,
  lengthVector3,
  subVector3,
} from '../../../../math/src/vector/vector.ts'

/** One frame: views of its position, quaternion and scale. */
export type Frame = { p: Float64Array; q: Float64Array; s: Float64Array }

/** `count` frames, unturned and of scale 1: their numbers, and each one's views, made once. */
export function createFrames(count: number) {
  const data = new Float64Array(count * 10)
  const at: Frame[] = Array.from({ length: count }, (_, i) => {
    const o = i * 10
    return {
      p: data.subarray(o, o + 3),
      q: data.subarray(o + 3, o + 7),
      s: data.subarray(o + 7, o + 10),
    }
  })
  for (const frame of at) {
    frame.q[3] = 1
    frame.s.fill(1)
  }
  return { data, at }
}

/** Scratch of the operations below: a vector and a quaternion; a line before and after a turn. */
const along = new Float64Array(3),
  turn = new Float64Array(4),
  lineFrom = new Float64Array(3),
  lineTo = new Float64Array(3)

/** Into `out` (not `q`), `(x, y, z)` turned by the unit quaternion `q`: the math's turn
 *  (`rotateByQuaternion`), its terms in its order, the very numbers — read on the frames' views of
 *  doubles alone. The math's is every caller's in the engine: its reads of `q` meet every kind of
 *  array the engine turns, and go the slow way at each bone of each frame (as `sameRange` says). */
function turnBy(out: Float64Array, q: Float64Array, x: number, y: number, z: number) {
  const tx = 2 * (q[1] * z - q[2] * y),
    ty = 2 * (q[2] * x - q[0] * z),
    tz = 2 * (q[0] * y - q[1] * x)
  out[0] = x + q[3] * tx + q[1] * tz - q[2] * ty
  out[1] = y + q[3] * ty + q[2] * tx - q[0] * tz
  out[2] = z + q[3] * tz + q[0] * ty - q[1] * tx
}

/** Into `out` (which may be `a` or `b`), the product `a · b` of two quaternions: the math's
 *  (`multiplyQuaternion`), its terms in its order, read on the frames' views alone (`turnBy`). */
function productOf(out: Float64Array, a: Float64Array, b: Float64Array) {
  const ax = a[0],
    ay = a[1],
    az = a[2],
    aw = a[3],
    bx = b[0],
    by = b[1],
    bz = b[2],
    bw = b[3]
  out[0] = aw * bx + ax * bw + ay * bz - az * by
  out[1] = aw * by - ax * bz + ay * bw + az * bx
  out[2] = aw * bz + ax * by - ay * bx + az * bw
  out[3] = aw * bw - ax * bx - ay * by - az * bz
}

/** Into `out`, the point `local` of `frame` in the world: turned, scaled and placed as a child's
 *  position is (`compose`). `out` may be `local`. */
export function pointOutOf(out: Float64Array, frame: Frame, local: ArrayLike<number>) {
  const { p, q, s } = frame
  turnBy(along, q, s[0] * local[0], s[1] * local[1], s[2] * local[2])
  for (let k = 0; k < 3; k++) out[k] = p[k] + along[k]
}

/** Into `out`, the point `at` (in the world) seen from `frame`: what a child placed there holds as
 *  its position (`localOf`). `out` may be `at`. It leaves `turn` the inverse of `frame`'s turn. */
export function pointInto(out: Float64Array, frame: Frame, at: ArrayLike<number>) {
  const { p, q, s } = frame
  conjugateQuaternion(turn, q)
  turnBy(along, turn, at[0] - p[0], at[1] - p[1], at[2] - p[2])
  for (let k = 0; k < 3; k++) out[k] = along[k] / s[k]
}

/** `out` = `parent` ∘ `local` (`out` may be neither). */
export function compose(out: Frame, parent: Frame, local: Frame) {
  pointOutOf(out.p, parent, local.p)
  for (let k = 0; k < 3; k++) out.s[k] = parent.s[k] * local.s[k]
  productOf(out.q, parent.q, local.q)
}

/** `out`'s position and quaternion = the frame at `position`, `quaternion` (unscaled, in the world)
 *  seen from `parent`: what a child posed there holds locally. Its scale is left. The inverse of
 *  `parent`'s turn is the one its position was seen by (`pointInto`), conjugated once. */
export function localOf(
  out: Frame,
  parent: Frame,
  position: ArrayLike<number>,
  quaternion: Float64Array,
) {
  pointInto(out.p, parent, position)
  productOf(out.q, turn, quaternion)
  normalizeQuaternion(out.q)
}

/** `out`'s position and quaternion = the fraction `t` of the way from `a`'s to `b`'s: on the line,
 *  on the shorter arc. `out` may be `a` or `b`. */
export function blendFrames(out: Frame, a: Frame, b: Frame, t: number) {
  for (let k = 0; k < 3; k++) out.p[k] = lerp(a.p[k], b.p[k], t)
  slerpQuaternion(out.q, a.q, 0, b.q, 0, t)
  normalizeQuaternion(out.q)
}

/** Whether the position and quaternion of `a` are exactly those at `b`'s numbers. */
export const samePose = (a: Frame, p: ArrayLike<number>, q: ArrayLike<number>) =>
  a.p[0] === p[0] &&
  a.p[1] === p[1] &&
  a.p[2] === p[2] &&
  a.q[0] === q[0] &&
  a.q[1] === q[1] &&
  a.q[2] === q[2] &&
  a.q[3] === q[3]

/** Copies the position `p` and quaternion `q` into `to`. */
export function copyPose(to: Frame, p: ArrayLike<number>, q: ArrayLike<number>) {
  for (let k = 0; k < 3; k++) to.p[k] = p[k]
  for (let k = 0; k < 4; k++) to.q[k] = q[k]
}

/** Into `out`, the least turn from `u` to `v`: about their cross, however small — near opposite it
 *  still names the plane they turn in, a limb swung over its root turning in the plane it swings
 *  in, frame after frame —; opposite to the last bit, half a turn about a line across `u`. Whether
 *  there is one: neither none. */
function arcBetween(out: Float64Array, u: Float64Array, v: Float64Array) {
  const lu = lengthVector3(u),
    lv = lengthVector3(v)
  if (!(lu > 0 && lv > 0)) return false
  crossVector3(out, u, v)
  out[3] = lu * lv + u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  if (isZeroVector3(out) && !(out[3] > 0)) {
    frameAcross(out, u[0] / lu, u[1] / lu, u[2] / lu)
    out[3] = 0
  }
  normalizeQuaternion(out)
  return true
}

/** The frames of `bones` in `frames` turned as one about `pivot` by the least turn that takes the
 *  point `before` onto the line to the point `after` (`arcBetween`): none, either on `pivot`. */
export function turnAbout(
  frames: readonly Frame[],
  bones: Int32Array,
  pivot: Float64Array,
  before: Float64Array,
  after: Float64Array,
) {
  subVector3(lineFrom, before, pivot)
  subVector3(lineTo, after, pivot)
  if (!arcBetween(turn, lineFrom, lineTo)) return
  for (let j = 0; j < bones.length; j++) {
    const { p, q } = frames[bones[j]]
    rotateByQuaternion(along, turn, p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2])
    for (let k = 0; k < 3; k++) p[k] = pivot[k] + along[k]
    multiplyQuaternion(q, turn, q)
  }
}
