// A dodge (`ragdollActs.h` law 5) that throws the test humanoid's capture point past what its soles
// bear its way — its calves' ends, not their rounding (`ragdollBalance.cpp` thrownRuns) — and short
// of that rounding's edge (`THROWN`): the foot on that side steps its way within the act, less than
// a reaction after that point passed its end — the catch its own throw asks, its reaction run since
// the dodge was asked —, and the body stands where it came to, not back over the feet it threw
// itself off. Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { ASIDE, dodging, nearSole, THROWN } from './ragdollBehaviourActsDodge.fixture.ts'
import { motionOf } from './ragdollBehaviourStand.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'

/** How long it is watched from its dodge on, s. */
const WATCHED = 3

test('a dodge past what its soles bear is caught by a step its way, and stays there', async () => {
  const { world, ragdoll, from, ground, steps } = await dodging({ dodge: { speed: THROWN } })
  const time = RAGDOLL_TUNING.dodge.time.default
  const reaction = RAGDOLL_TUNING.body.reaction.default
  // The sole on its way's side, how far its way it stands from its centre, and its rounding.
  const { near, stood } = nearSole(ragdoll, steps.soles, from)
  const rounding = ragdoll.asset.parts[near].radius
  const body = motionOf(ragdoll)
  ragdoll.act('dodge', { toward: ASIDE })
  // The first frame its capture point stood past that foot, and the first its stumble began in.
  let farthest = 0
  let [out, stumbled] = [-1, -1]
  for (let f = 0; f < frames(WATCHED); f++) {
    world.run(1)
    steps.read(f)
    body.read()
    farthest = Math.max(farthest, massCentre(ragdoll).x - from.x)
    if (out < 0 && body.capture(ground).x - from.x > stood) out = f
    if (stumbled < 0 && ragdoll.is('stumbling')) stumbled = f
  }
  const end = massCentre(ragdoll).x - from.x
  const step = steps.steps.find((s) => s.sole === near)
  const went = step?.to ? step.to.x - step.from.x : 0
  const up = step ? `up at frame ${step.up}` : 'never up'
  const told =
    `its capture point past that foot from frame ${out}, its first step at frame ${stumbled} ` +
    `(${frames(reaction)} frames a reaction); its foot on that side ${up}, ${n(went)} m its ` +
    `way; its centre ${n(farthest)} m aside at its farthest, ${n(end)} m ${WATCHED} s on, that ` +
    `foot ${n(stood)} m aside as it began`
  const early = step !== undefined && step.up < frames(time)
  assert.ok(early, `that foot stepped within the act: ${told}`)
  assert.ok(went >= rounding, `that foot went its way: ${told}`)
  assert.ok(out >= 0, `its capture point passed that foot: ${told}`)
  // Carried no farther than its throw alone carries it — some 0.126 m of the 0.137 m it carries
  // it (`Acts::thrownReach`) from where it stood over its planted ankles as it was asked
  // (`Acts::thrownFrom`), however far its pose draws that foot's end back under it meanwhile
  // (some 0.016 m) —, its catch is its throw's: its step leaves in the first frame that catch asks
  // one, a frame or two after that point passed that end — its trunk and `step.slack` let it
  // stand 0.019 m past —, not a reaction after that frame, as a shove's catch would.
  const caught = stumbled >= 0 && stumbled - out < frames(reaction)
  assert.ok(caught, `its step left less than a reaction after that point passed that foot: ${told}`)
  assert.ok(end > stood, `it did not come back over the feet it threw itself off: ${told}`)
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), `it stands ${WATCHED} s on: ${told}`)
})
