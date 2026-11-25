// A dodge (`ragdollActs.h` law 5) at its own speed: the test humanoid throws itself past what its
// soles bear, and its foot on that side leaves a reaction after the dodge was asked — it knew
// where it went as it asked it (`Acts::thrownFor`) —, not a reaction after its capture point left
// its soles; it stands aside where that step brought it. Lengths in metres, a frame one fixed
// step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { ASIDE, dodging, nearSole } from './ragdollBehaviourActsDodge.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'

/** How long it is watched from its dodge on, s. At its own speed — 1.1 legs a second, 0.99 m/s
 *  over `dodge.push` (0.18 s) —, its legs throw it as hard as its soles grip, 0.45 g: its
 *  capture point c + v / ω (ω 2.95 /s) stands 0.133 m out at frame 5 (0.017 + 0.344 / 2.95),
 *  past its calves' ends (0.1 m) by more than `step.slack` and the 9 mm its trunk brings back.
 *  Counted from there, its reaction (`body.reaction`, 0.15 s) has run its length at frame 14;
 *  counted from its ask, by frame 9 — the reaction's own nine frames. */
const WATCHED = 3
/** The frames its first step may leave at either side of a reaction's, counted from its ask. Its
 *  count passes `body.reaction` (0.15 s) at its tenth frame — nine frames of 1/60 s sum to it in
 *  floats, not past it —: its step at frame 9, a reaction's frames; a frame either side of them
 *  still tells a reaction from its ask from one where its capture point left its soles — frame
 *  14 — and from none — frame 5. A window counted from the dodge's ask; a shove's first step is
 *  held to its own, a frame and a half either side, counted from the shove
 *  (`ragdollBehaviourActsDodge.fixture.ts` reactedTo, LEEWAY). */
const LATITUDE = 1

test('a dodge of its own steps its foot that way a reaction after it is asked', async () => {
  const { world, ragdoll, from, steps } = await dodging()
  const time = RAGDOLL_TUNING.dodge.time.default
  const reaction = RAGDOLL_TUNING.body.reaction.default
  // The sole on its way's side, and how far its way it stands from its centre.
  const { near, stood } = nearSole(ragdoll, steps.soles, from)
  const calm = !ragdoll.is('stumbling')
  ragdoll.act('dodge', { toward: ASIDE })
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
  const [soonest, latest] = [frames(reaction) - LATITUDE, frames(reaction) + LATITUDE]
  const known = stumbled >= soonest && stumbled <= latest
  assert.ok(known, `its first step left a reaction after the dodge was asked: ${told}`)
  const onItsSide = first !== undefined && first.sole === near && first.up < frames(time)
  assert.ok(onItsSide, `that step was its foot on that side's, within the act: ${told}`)
  assert.ok(end > stood, `it stands aside, past where that foot stood: ${told}`)
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), `it stands ${WATCHED} s on: ${told}`)
})
