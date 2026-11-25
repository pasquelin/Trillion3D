// A dodge (`ragdollActs.h` law 5) that throws the test humanoid's capture point past what its soles
// bear its way — its calves' ends, not their rounding (`ragdollBalance.cpp` thrownRuns) — and short
// of that rounding's edge: the foot on that side steps its way within the act, and the body stands
// where it came to, not back over the feet it threw itself off. Lengths in metres, a frame one
// fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { solesHeight, staged, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'

/** The dodge's speed it is asked, legs a second. This body stands on its calves' ends, 0.1 m to
 *  either side of its centre, rounded by their 0.05 m radius, under a centre 1.13 m up: its
 *  pendulum's rate ω = √(g / h) is 2.95 /s. Thrown at v over `dodge.push` (0.18 s) and let go,
 *  its capture point comes at most v·(push / 2 + 1 / ω) = 0.43 s × v its way: at a third of a leg
 *  a second, 0.3 m/s, 0.129 m — 0.029 m past its calf's end, more than the 0.019 m its trunk
 *  brings back of it and `step.slack` let stand there; 0.021 m short of that end's rounding, and
 *  0.04 m short of where a catch read against that rounding starts. Past its calf's end by that
 *  much from some 0.17 s on — its reaction to its own throw (`body.reaction`, 0.15 s) run since
 *  its dodge was asked —, it steps then, within its act's 0.7 s. */
const SPEED = 1 / 3
/** How long it is watched from its dodge on, s. */
const WATCHED = 3

test('a dodge past what its soles bear is caught by a step its way, and stays there', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('dodge'))
  ragdoll.tuning = { dodge: { speed: SPEED } }
  world.run(frames(0.5))
  const time = RAGDOLL_TUNING.dodge.time.default
  const from = massCentre(ragdoll)
  const steps = stepsOf(ragdoll, solesHeight(ragdoll))
  // The sole on its way's side, how far its way it stands from its centre, and its rounding.
  const [a, b] = steps.soles
  const near = centreOf(ragdoll, a).x > centreOf(ragdoll, b).x ? a : b
  const stood = centreOf(ragdoll, near).x - from.x
  const rounding = ragdoll.asset.parts[near].radius
  ragdoll.act('dodge', { toward: { x: 1, y: 0, z: 0 } })
  let farthest = 0
  for (let f = 0; f < frames(WATCHED); f++) {
    world.run(1)
    steps.read(f)
    farthest = Math.max(farthest, massCentre(ragdoll).x - from.x)
  }
  const end = massCentre(ragdoll).x - from.x
  const step = steps.steps.find((s) => s.sole === near)
  const went = step?.to ? step.to.x - step.from.x : 0
  const up = step ? `up at frame ${step.up}` : 'never up'
  const told =
    `its foot on that side ${up}, ${n(went)} m its way; its centre ${n(farthest)} m aside at ` +
    `its farthest, ${n(end)} m ${WATCHED} s on, that foot ${n(stood)} m aside as it began`
  const early = step !== undefined && step.up < frames(time)
  assert.ok(early, `that foot stepped within the act: ${told}`)
  assert.ok(went >= rounding, `that foot went its way: ${told}`)
  assert.ok(end > stood, `it did not come back over the feet it threw itself off: ${told}`)
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), `it stands ${WATCHED} s on: ${told}`)
})
