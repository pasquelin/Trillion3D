// quaternion.ts turnByAngularVelocity: the exact turn of a constant ω, `(ω̂ sin θ, cos θ) ⊗ q` —
// a quarter turn in one step, many steps the one, the axis-angle turn itself —, and under its small
// angle the explicit step of `q̇ = ½ (ω, 0) ⊗ q` bit for bit.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  angularVelocityBetween,
  axisAngleQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
  turnByAngularVelocity,
} from './quaternion.ts'
import { HALTON_SWEEP, haltonSpan } from '../sequence/sweep.fixture.ts'
import { haltonQuaternion } from './quaternion.fixture.ts'

test('under the small half-angle the turn is the explicit step, bit for bit, at offsets', () => {
  // A body pose: position then quaternion, seven numbers; a velocity: linear then angular, six.
  const target = new Float64Array(7),
    velocity = new Float64Array(6),
    out = new Float64Array(8),
    old = new Float64Array(8)
  for (let i = 1; i <= HALTON_SWEEP; i++) {
    target.set(haltonQuaternion(i), 3)
    for (let k = 0; k < 3; k++) velocity[3 + k] = haltonSpan(i, [11, 13, 17][k], -20, 20)
    // |ω| · h under 2⁻²⁷: |ω| < 35, h < 2⁻³³.
    const h = haltonSpan(i, 19, 0, 2 ** -33)
    const wx = velocity[3],
      wy = velocity[4],
      wz = velocity[5],
      tx = target[3],
      ty = target[4],
      tz = target[5],
      tw = target[6]
    old[4] = tx + h * (wx * tw + wy * tz - wz * ty)
    old[5] = ty + h * (wy * tw + wz * tx - wx * tz)
    old[6] = tz + h * (wz * tw + wx * ty - wy * tx)
    old[7] = tw - h * (wx * tx + wy * ty + wz * tz)
    normalizeQuaternion(old.subarray(4, 8))
    turnByAngularVelocity(out, 4, target, 3, velocity, 3, h)
    for (let k = 4; k < 8; k++) assert.ok(Object.is(out[k], old[k]), `${i}.${k}`)
  }
})

test('turnByAngularVelocity: a quarter turn in one step, in place', () => {
  // From the identity, ω = π about Z over the time ½ (half of it ¼): a quarter turn.
  const q = Float64Array.of(0, 0, 0, 1)
  turnByAngularVelocity(q, 0, q, 0, [0, 0, Math.PI], 0, 0.25)
  assert.deepEqual([...q.subarray(0, 2)], [0, 0])
  assert.ok(Math.abs(q[2] - Math.SQRT1_2) <= Number.EPSILON, String(q[2]))
  assert.ok(Math.abs(q[3] - Math.SQRT1_2) <= Number.EPSILON, String(q[3]))
})

test('turnByAngularVelocity is the axis-angle turn, and many steps are the one', () => {
  const axis = new Float64Array(3),
    w = new Float64Array(3),
    turn = new Float64Array(4),
    exact = new Float64Array(4),
    one = new Float64Array(4),
    many = new Float64Array(4)
  for (let i = 1; i <= HALTON_SWEEP; i++) {
    const q = haltonQuaternion(i)
    for (let k = 0; k < 3; k++) axis[k] = haltonSpan(i, [11, 13, 17][k], -1, 1)
    const length = Math.sqrt(axis[0] ** 2 + axis[1] ** 2 + axis[2] ** 2)
    for (let k = 0; k < 3; k++) axis[k] /= length
    const rate = haltonSpan(i, 19, 0, 200),
      time = haltonSpan(i, 23, 0, 0.05)
    for (let k = 0; k < 3; k++) w[k] = axis[k] * rate
    multiplyQuaternion(exact, axisAngleQuaternion(turn, axis, rate * time), q)
    turnByAngularVelocity(one, 0, q, 0, w, 0, time / 2)
    many.set(q)
    for (let s = 0; s < 16; s++) turnByAngularVelocity(many, 0, many, 0, w, 0, time / 32)
    for (let k = 0; k < 4; k++) {
      assert.ok(Math.abs(one[k] - exact[k]) <= 1e-14, `${i}.${k}: ${one[k]} ${exact[k]}`)
      assert.ok(Math.abs(many[k] - one[k]) <= 1e-13, `${i}.${k}: ${many[k]} ${one[k]}`)
    }
  }
})

test('angularVelocityBetween undoes turnByAngularVelocity the shorter way round, either sign of its quaternions', () => {
  const from = new Float64Array(4),
    to = new Float64Array(4),
    w = new Float64Array(3),
    back = new Float64Array(3)
  for (let i = 1; i <= HALTON_SWEEP; i++) {
    from.set(haltonQuaternion(i))
    // Under half a turn in `time`: the shorter way is the one turned.
    for (let k = 0; k < 3; k++) w[k] = haltonSpan(i, [11, 13, 17][k], -1.7, 1.7)
    const time = haltonSpan(i, 19, 0.01, 1)
    turnByAngularVelocity(to, 0, from, 0, w, 0, time / 2)
    if (i % 2) for (let k = 0; k < 4; k++) to[k] = -to[k]
    angularVelocityBetween(back, 0, from, 0, to, 0, time)
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(back[k] - w[k]) < 1e-9, `${back} for ${w}`)
  }
  assert.deepEqual([...angularVelocityBetween(back, 0, from, 0, from, 0, 0.5)], [0, 0, 0])
})
