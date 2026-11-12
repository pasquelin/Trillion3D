/**
 * Frames of a ragdoll's bones, in flat arrays read through views made once: a position, a
 * quaternion and a scale each, composed down a chain as Unreal's `FTransform` composes them — the
 * parent's scale on the child's position and scale, no shear —, and taken back into a parent's
 * frame. No call allocates.
 */
import {
  conjugateQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
  rotateByQuaternion,
  slerpQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { lerp } from '../../../../math/src/scalar/reals.ts'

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

/** Scratch of the operations below: a vector and a quaternion. */
const along = new Float64Array(3),
  turn = new Float64Array(4)

/** `out` = `parent` ∘ `local` (`out` may be neither). */
export function compose(out: Frame, parent: Frame, local: Frame) {
  const { p, q, s } = parent
  rotateByQuaternion(along, q, s[0] * local.p[0], s[1] * local.p[1], s[2] * local.p[2])
  for (let k = 0; k < 3; k++) {
    out.p[k] = p[k] + along[k]
    out.s[k] = s[k] * local.s[k]
  }
  multiplyQuaternion(out.q, q, local.q)
}

/** `out`'s position and quaternion = the frame at `position`, `quaternion` (unscaled, in the world)
 *  seen from `parent`: what a child posed there holds locally. Its scale is left. */
export function localOf(
  out: Frame,
  parent: Frame,
  position: ArrayLike<number>,
  quaternion: ArrayLike<number>,
) {
  const { p, q, s } = parent
  conjugateQuaternion(turn, q)
  rotateByQuaternion(along, turn, position[0] - p[0], position[1] - p[1], position[2] - p[2])
  for (let k = 0; k < 3; k++) out.p[k] = along[k] / s[k]
  multiplyQuaternion(out.q, turn, quaternion)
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

/** Whether the numbers of `a` are exactly `b`'s: a frame's position, or its quaternion. */
export function sameNumbers(a: ArrayLike<number>, b: ArrayLike<number>) {
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false
  return true
}

/** Copies the position `p` and quaternion `q` into `to`. */
export function copyPose(to: Frame, p: ArrayLike<number>, q: ArrayLike<number>) {
  for (let k = 0; k < 3; k++) to.p[k] = p[k]
  for (let k = 0; k < 4; k++) to.q[k] = q[k]
}
