// Unreal's rotator on our axes and its `QInterpTo`: the arithmetic the spring arm turns with.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lagRotation, quaternionRotator, rotatorQuaternion } from './armRotation.ts'
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import {
  fromUnreal,
  quatToUnreal,
  toUnreal,
  ueRotationLag,
  ueRotator,
} from './unrealRotator.fixture.ts'

const near = (a: ArrayLike<number>, b: ArrayLike<number>, tolerance = 1e-12) =>
  Array.from(a).every((value, k) => Math.abs(value - b[k]) <= tolerance)

/** `previous` after one `QInterpTo` toward `desired` over `delta` at `speed`, no sub-step. */
const once = (previous: number[], desired: number[], delta: number, speed: number) => {
  const turned = Float64Array.from(previous)
  lagRotation(turned, desired, delta, speed, false, 1 / 60)
  return turned
}

test('a rotator is a yaw about +y, then a pitch looking up, then a roll; its quaternion turns back into it', () => {
  const q = rotatorQuaternion(new Float64Array(4), [0.3, 1.2, -0.4])
  const ahead = rotateByQuaternion(new Float64Array(3), q, 0, 0, -1)
  // The view axis is the yaw's and the pitch's alone: up by sin(0.3), turned towards −x.
  const view = [-Math.sin(1.2) * Math.cos(0.3), Math.sin(0.3), -Math.cos(1.2) * Math.cos(0.3)]
  assert.ok(near(ahead, view))
  assert.ok(near(quaternionRotator(new Float64Array(3), q), [0.3, 1.2, -0.4]))
  // Straight up the yaw and the roll are one turn: the roll is written 0, the same turn kept.
  const pole = rotatorQuaternion(new Float64Array(4), [Math.PI / 2, 0.5, 0.25])
  const back = quaternionRotator(new Float64Array(3), pole)
  assert.equal(back[2], 0)
  const again = rotatorQuaternion(new Float64Array(4), back)
  assert.ok(Math.abs(Math.abs(again.reduce((sum, v, k) => sum + v * pole[k], 0)) - 1) < 1e-12)
})

test('`QInterpTo` takes the target at once with no speed or once within 1e-4, else slerps the shorter way', () => {
  assert.deepEqual(Array.from(once([0, 0, 0], [0, 1, 0], 1 / 60, 0)), [0, 1, 0])
  const reached = once([0, 1, 0], [0, 1.0001, 0], 1 / 60, 1)
  assert.ok(near(reached, [0, 1.0001, 0], 1e-15), 'within 1e-4 of a quaternion: there')
  // A quarter of the way, `speed × delta`; all of it past 1.
  assert.ok(near(once([0, 0, 0], [0, 1, 0], 0.05, 5), [0, 0.25, 0]))
  assert.ok(near(once([0, 0, 0], [0, 1, 0], 1, 5), [0, 1, 0]))
  // Across ±π the shorter way: from 3 to −3 is 0.28 rad on, through π.
  const across = once([0, 3, 0], [0, -3, 0], 0.05, 5)
  assert.ok(Math.abs(across[1] - (3 + 0.25 * (2 * Math.PI - 6))) < 1e-12, `${across[1]}`)
})

test('`FQuat::Slerp` follows the chord past a cosine of 0.9999, normalised', () => {
  const turned = once([0, 0, 0], [0, 0.02, 0], 0.05, 5)
  // The chord a quarter of the way, normalised: not the arc's 0.005 rad, by a hair.
  const chord = 2 * Math.atan2(0.25 * Math.sin(0.01), 0.75 + 0.25 * Math.cos(0.01))
  assert.ok(Math.abs(turned[1] - chord) < 1e-15, `${turned[1]} for ${chord}`)
  assert.ok(Math.abs(chord - 0.005) > 1e-9)
})

/** The gap of two angles, radians, brought into (−π, π]. */
const gap = (a: number, b: number) => {
  const d = (a - b) % (2 * Math.PI)
  return d > Math.PI ? d - 2 * Math.PI : d <= -Math.PI ? d + 2 * Math.PI : d
}
const DEGREE = Math.PI / 180

test('a quaternion reads back as Unreal’s `FQuat::Rotator` reads it, at its poles past 0.4999995 too', () => {
  // A pitch of 89.9° is under the threshold (half its sine 0.49999924), of 89.95° past it.
  for (const rotator of [
    [0.3, 1.2, -0.4],
    [-1.1, -2.9, 2.5],
    [89.9 * DEGREE, 0.7, 0.3],
    [89.95 * DEGREE, 0.7, 0.3],
    [-89.95 * DEGREE, -2.2, 1.1],
    [Math.PI / 2, 3, -1],
  ]) {
    const q = rotatorQuaternion(new Float64Array(4), rotator)
    const ours = quaternionRotator(new Float64Array(3), q)
    const theirs = fromUnreal(ueRotator(quatToUnreal(q)))
    for (let k = 0; k < 3; k++)
      assert.ok(Math.abs(gap(ours[k], theirs[k])) < 1e-12, `${rotator}: ${ours} for ${theirs}`)
  }
})

test('the rotation lag turns the pitch, the yaw and the roll as Unreal’s, to and from a pole', () => {
  for (const [from, to, speed] of [
    // Across ±180° of yaw, pitched and rolled; up to a pole, and onto it at once; down from one.
    [[0.2, 2.8, 0.3], [-0.6, -2.9, -0.5], 6],
    [[1.2, 0.4, 0.1], [89.97 * DEGREE, -1, 0.6], 6],
    [[1.2, 0.4, 0.1], [89.97 * DEGREE, -1, 0.6], 60],
    [[89.96 * DEGREE, 0.5, 0], [0.3, 0.2, -0.2], 6],
  ] as const)
    for (const [substep, delta] of [
      [true, 1 / 30],
      [false, 1 / 30],
      [true, 1 / 144],
    ] as const) {
      const ours = Float64Array.from(from)
      let theirs = toUnreal(from)
      for (let frame = 1; frame <= 8; frame++) {
        lagRotation(ours, to, delta, speed, substep, 1 / 60)
        theirs = ueRotationLag(theirs, toUnreal(to), delta, speed, substep, 1 / 60)
        const expected = fromUnreal(theirs)
        for (let k = 0; k < 3; k++)
          assert.ok(
            Math.abs(gap(ours[k], expected[k])) < 1e-9,
            `${from} → ${to}, frame ${frame}: ${ours} for ${expected}`,
          )
      }
    }
})
