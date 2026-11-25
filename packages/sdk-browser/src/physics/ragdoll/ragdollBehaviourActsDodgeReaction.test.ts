// A dodge (`ragdollActs.h` law 5) at its own speed: the test humanoid throws itself past what its
// soles bear, and its foot on that side leaves a reaction after the dodge was asked — it knew
// where it went as it asked it (`Acts::thrownFor`) —, not a reaction after its capture point left
// its soles; it stands aside where that step brought it. Lengths in metres, a frame one fixed
// step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { solesHeight, staged, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'

/** How long it is watched from its dodge on, s. At its own speed — 1.1 legs a second, 0.99 m/s
 *  over `dodge.push` (0.18 s) —, its legs throw it as hard as its soles grip, 0.45 g: its
 *  capture point c + v / ω (ω 2.95 /s) stands 0.133 m out at frame 5 (0.017 + 0.344 / 2.95),
 *  past its calves' ends (0.1 m) by more than `step.slack` and the 9 mm its trunk brings back.
 *  Counted from there, its reaction (`body.reaction`, 0.15 s) has run its length at frame 14;
 *  counted from its ask, by frame 9 — the reaction's own nine frames. */
const WATCHED = 3

test('a dodge of its own steps its foot that way a reaction after it is asked', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('dodge'))
  world.run(frames(0.5))
  const time = RAGDOLL_TUNING.dodge.time.default
  const reaction = RAGDOLL_TUNING.body.reaction.default
  const from = massCentre(ragdoll)
  const steps = stepsOf(ragdoll, solesHeight(ragdoll))
  // The sole on its way's side, and how far its way it stands from its centre.
  const [a, b] = steps.soles
  const near = centreOf(ragdoll, a).x > centreOf(ragdoll, b).x ? a : b
  const stood = centreOf(ragdoll, near).x - from.x
  const calm = !ragdoll.is('stumbling')
  ragdoll.act('dodge', { toward: { x: 1, y: 0, z: 0 } })
  let stumbled = -1
  for (let f = 0; f < frames(WATCHED); f++) {
    world.run(1)
    steps.read(f)
    if (stumbled < 0 && ragdoll.is('stumbling')) stumbled = f
  }
  const end = massCentre(ragdoll).x - from.x
  const first = steps.steps[0]
  const up = first
    ? `${first.sole === near ? 'that side' : 'the other side'}'s at frame ${first.up}`
    : 'none'
  const told =
    `its first step at frame ${stumbled} (${frames(reaction)} frames a reaction), its first ` +
    `foot up ${up}; its centre ${n(end)} m aside ${WATCHED} s on, that foot ${n(stood)} m ` +
    `aside as it began`
  assert.ok(calm, `it stood steady as the dodge was asked: ${told}`)
  const known = stumbled >= 0 && stumbled <= frames(reaction)
  assert.ok(known, `its first step left a reaction after the dodge was asked: ${told}`)
  const onItsSide = first !== undefined && first.sole === near && first.up < frames(time)
  assert.ok(onItsSide, `that step was its foot on that side's, within the act: ${told}`)
  assert.ok(end > stood, `it stands aside, past where that foot stood: ${told}`)
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), `it stands ${WATCHED} s on: ${told}`)
})
