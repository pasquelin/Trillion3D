// The spring arm's lags against Unreal's own formulas (`USpringArmComponent::UpdateDesiredArmLocation`,
// `FMath::VInterpTo`, `FMath::QInterpTo`): each step of the camera is the one their loop gives.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHARACTER_ARM_DEFAULTS as ARM_DEFAULTS,
  type SpringArmSettings,
} from '../../../../sdk-core/src/collision/springArmSettings.ts'
import { armUnder, mountAt } from './springArm.fixture.ts'

/** An arm under `settings` over Unreal's character arm, no probe. */
const armOf = (settings: Partial<SpringArmSettings>) =>
  armUnder({ ...ARM_DEFAULTS, armCollision: false, ...settings })

/** Unreal's `VInterpTo` on a point: the target once the gap's squared length is under 1e-4 cm²
 *  (1e-8 m²), else `speed × delta` of the way. */
const vInterp = (current: number[], target: number[], delta: number, speed: number) => {
  if (speed <= 0) return target
  const gap = target.map((value, k) => value - current[k])
  if (gap[0] * gap[0] + gap[1] * gap[1] + gap[2] * gap[2] < 1e-8) return target
  const share = Math.min(1, Math.max(0, delta * speed))
  return current.map((value, k) => value + gap[k] * share)
}

/** `UpdateDesiredArmLocation`'s location lag: `previous` toward `origin` over `delta`, in sub-steps
 *  of `maxStep` when `substep`. */
function unrealLag(
  previous: number[],
  origin: number[],
  delta: number,
  speed: number,
  substep: boolean,
  maxStep: number,
) {
  if (!(substep && delta > maxStep && speed > 0)) return vInterp(previous, origin, delta, speed)
  const step = origin.map((value, k) => (value - previous[k]) * (1 / delta))
  const target = [...previous]
  for (let left = delta; left > 1e-4;) {
    const amount = Math.min(maxStep, left)
    for (let k = 0; k < 3; k++) target[k] += step[k] * amount
    left -= amount
    previous = vInterp(previous, target, amount, speed)
  }
  return previous
}

test('the location lag steps the camera as Unreal’s sub-stepped `VInterpTo` does, frame by frame', () => {
  // Sub-steps of `armLagMaxTimeStep` within a long frame, its floor of 1/200 s, none for a short
  // frame or with sub-stepping off. Unreal's sub-steps chase a target that runs from where the lag
  // held the origin to the origin, so they are not a higher frame rate's steps.
  for (const [substep, delta, maxStep, used] of [
    [true, 1 / 30, 1 / 60, 1 / 60],
    [true, 1 / 30, 1 / 90, 1 / 90],
    [true, 1 / 30, 0.001, 1 / 200],
    [true, 1 / 144, 1 / 60, 1 / 60],
    [false, 1 / 30, 1 / 60, 1 / 60],
  ] as const) {
    const arm = armOf({
      armLength: 2,
      armLag: true,
      armLagSpeed: 10,
      armLagSubstepping: substep,
      armLagMaxTimeStep: maxStep,
    })
    const { out } = arm
    arm.place(mountAt([0, 0, 0]), 0)
    let expected = [0, 0, 0]
    for (let frame = 1; frame <= 8; frame++) {
      // The pivot runs along x at 6 m/s and up at 3 m/s; the arm behind it along +z.
      const pivot = [6 * frame * delta, 3 * frame * delta, 0]
      arm.place(mountAt(pivot), delta)
      expected = unrealLag(expected, pivot, delta, 10, substep, used)
      const at = Array.from(out.position)
      assert.ok(
        Math.abs(at[0] - expected[0]) < 1e-12 && Math.abs(at[1] - expected[1]) < 1e-12,
        `${maxStep} s steps, frame ${frame}: ${at} for ${expected}`,
      )
      assert.equal(out.position[2], 2)
      assert.deepEqual(Array.from(out.origin), pivot, 'the origin itself never lags')
    }
  }
})

test('the lag snaps to the origin as `VInterpTo` does, once the gap’s length is under 0.1 mm, never axis by axis', () => {
  for (const [side, snaps] of [
    // 0.08 mm on two axes: each under 0.1 mm, the gap 0.113 mm long; 0.06 mm: 0.085 mm long.
    [0.8e-4, false],
    [0.6e-4, true],
  ] as const) {
    const arm = armOf({ armLength: 1, armLag: true, armLagSpeed: 1 })
    arm.place(mountAt([0, 0, 0]), 0)
    arm.place(mountAt([side, side, 0]), 1 / 60)
    const expected = snaps ? side : side / 60
    assert.ok(Math.abs(arm.out.position[0] - expected) < 1e-18, `${arm.out.position[0]}`)
    assert.ok(Math.abs(arm.out.position[1] - expected) < 1e-18, `${arm.out.position[1]}`)
  }
})

test('a lag turned on starts from where the arm stood the frame before, as Unreal keeps it unlagged', () => {
  const s: SpringArmSettings = {
    ...ARM_DEFAULTS,
    ...{ armCollision: false, armLength: 1, armLagSpeed: 1, armRotationLagSpeed: 6 },
  }
  const arm = armUnder(s)
  arm.place(mountAt([0, 0, 0], 10), 0)
  arm.place(mountAt([1, 0, 0], 20), 1 / 60)
  Object.assign(s, { armLag: true, armRotationLag: true })
  arm.arm.heard()
  arm.place(mountAt([2, 0, 0], 30), 1 / 60)
  // From x = 1 a sixtieth of the way on; from 20° a tenth of the way to 30°, behind the look.
  const yaw = (21 * Math.PI) / 180
  const expected = [1 + 1 / 60 + Math.sin(yaw), 0, Math.cos(yaw)]
  assert.ok(
    arm.out.position.every((value, k) => Math.abs(value - expected[k]) < 1e-12),
    `${arm.out.position} for ${expected}`,
  )
})

test('`armLagMaxDistance` holds the lagged origin that close, as `GetClampedToMaxSize`', () => {
  const arm = armOf({ armLength: 0, armLag: true, armLagSpeed: 1, armLagMaxDistance: 0.25 })
  const { out } = arm
  arm.place(mountAt([0, 0, 0]), 0)
  arm.place(mountAt([3, 4, 0]), 1 / 60)
  // VInterpTo moved it a sixtieth of the way; the clamp then holds it 0.25 m from the origin.
  assert.ok(Math.abs(Math.hypot(out.position[0] - 3, out.position[1] - 4) - 0.25) < 1e-12)
  assert.ok(Math.abs(out.position[0] / out.position[1] - 3 / 4) < 1e-12, 'along the gap')
})

test('without `armLag` the speed is not read; a lag of speed 0 is none, as Unreal’s', () => {
  for (const settings of [
    { armLag: false, armLagSpeed: 1 },
    { armLag: true, armLagSpeed: 0 },
  ]) {
    const arm = armOf({ armLength: 1, ...settings })
    const { out } = arm
    arm.place(mountAt([0, 0, 0]), 0)
    arm.place(mountAt([5, 0, 0]), 1 / 60)
    assert.equal(out.position[0], 5)
  }
})

/** Unreal's rotation lag on a yaw alone, degrees: a slerp about one axis is the lerp of its angle,
 *  the shorter way. */
function unrealYawLag(
  previous: number,
  desired: number,
  delta: number,
  speed: number,
  maxStep: number,
) {
  const turn = (from: number, to: number, alpha: number) => {
    const gap = ((((to - from) % 360) + 540) % 360) - 180
    return from + gap * Math.min(1, Math.max(0, alpha))
  }
  if (!(delta > maxStep && speed > 0)) return turn(previous, desired, delta * speed)
  const step = (((((desired - previous) % 360) + 540) % 360) - 180) / delta
  let target = previous,
    left = delta
  while (left > 1e-4) {
    const amount = Math.min(maxStep, left)
    target += step * amount
    left -= amount
    previous = turn(previous, target, amount * speed)
  }
  return previous
}

test('the rotation lag turns the arm as Unreal’s sub-stepped `QInterpTo`, the shorter way round', () => {
  const arm = armOf({ armLength: 3, armRotationLag: true, armRotationLagSpeed: 8 })
  const { out } = arm
  arm.place(mountAt([0, 0, 0], 170), 0)
  let expected = 170
  for (let frame = 1; frame <= 6; frame++) {
    // The look turns on to -170°: 20° the short way, across ±180°.
    arm.place(mountAt([0, 0, 0], -170), 1 / 30)
    expected = unrealYawLag(expected, 190, 1 / 30, 8, 1 / 60)
    const yaw = Math.atan2(out.position[0], out.position[2])
    const degrees = ((((yaw * 180) / Math.PI) % 360) + 360) % 360
    assert.ok(
      Math.abs(degrees - (((expected % 360) + 360) % 360)) < 1e-9,
      `frame ${frame}: ${degrees}° for ${expected}°`,
    )
  }
})
