// Aim (`aim`; `ragdollReflexes.h` law 10, `ragdollAim.cpp`): standing, an arm sweeps to point its
// hand at a point, the hand on the line from the eyes, and keeps it there while the point moves.
// Realism: a person points along the eye line, the arm out but not locked, the arm and its hand
// swept as one, speeding up and slowing down, never faster than the arm sweeps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HUMANOID, STEP } from './ragdollBehaviour.fixture.ts'
import { at, DEG, deg, n, tuned, wayTo } from './ragdollBehaviourBody.fixture.ts'
import { aiming, most, settledAfter, SPEED } from './ragdollBehaviourAim.fixture.ts'

/** The most a person's wrist bends a pointing hand off its forearm: some 30° aside, more up. */
const WRIST_MOST = 40 * DEG

for (const [name, aside, up] of [
  ['ahead', 0, 0],
  ['45° to its right', Math.PI / 4, 0],
  ['30° up', 0, Math.PI / 6],
] as const)
  test(`a bare hand pointed at a point ${name}: on the eye line within 3°, its axis within 5°, its wrist bent 40° at most, swept at most at aim.speed, the wrist at aim.reach`, async () => {
    const { frames, sweep } = await aiming(wayTo(aside, up))
    const by = settledAfter(sweep)
    const after = frames.slice(by)
    const [eyeLine, axis] = [most(after, 'eyeLine'), most(after, 'axis')]
    assert.ok(
      eyeLine <= 3 * DEG,
      `from ${at(by)} the eye line through its tip ${deg(eyeLine)} off at most`,
    )
    assert.ok(axis <= 5 * DEG, `from ${at(by)} its hand's axis ${deg(axis)} off at most`)
    const bend = most(after, 'bend')
    assert.ok(
      bend <= WRIST_MOST,
      `its wrist bent ${deg(bend)} off its forearm, ${deg(WRIST_MOST)} at most`,
    )
    const fastest = most(frames, 'sweep')
    assert.ok(
      fastest <= 1.1 * SPEED,
      `the arm swept at ${n(fastest)} rad/s at most, ${SPEED} asked`,
    )
    const reach = tuned('aim.reach') * HUMANOID.arm
    for (const frame of after)
      assert.ok(
        Math.abs(frame.out - reach) <= 0.1 * reach,
        `its wrist ${n(frame.out)} m from the shoulder, ${n(reach)} ±10 % asked`,
      )
  })

test('a point crossing at 1 m/s 5 m ahead is tracked: the eye line through its tip within 4°', async () => {
  const { frames } = await aiming(wayTo(0, 0), null, 1)
  const after = frames.slice(Math.round(1 / STEP))
  assert.ok(
    most(after, 'eyeLine') <= 4 * DEG,
    `the eye line through its tip ${deg(most(after, 'eyeLine'))} off at most`,
  )
})
