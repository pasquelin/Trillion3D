// A dodge (`ragdollActs.h` law 5) its soles bear: thrown too slowly for its capture point ever to
// pass its calves' ends, the test humanoid takes no step, and its stance goes with the throw
// (`ragdollBalance.cpp` stanceReference) — it brakes none of it and ends the act where it was
// thrown, not back over the feet it threw itself off. Lengths in metres, a frame one fixed step;
// its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { G } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { solesHeight, staged, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'

/** The dodge's speed it is asked, legs a second. This body stands on its calves' ends, 0.1 m to
 *  either side of its centre, under a centre 1.13 m up: its pendulum's rate ω = √(g / h) is
 *  2.95 /s. Thrown at v over `dodge.push` (0.18 s), its capture point comes at most
 *  v·(push / 2 + 1 / ω) = 0.43 s × v its way: at a fifth of a leg a second, 0.18 m/s, 0.077 m —
 *  23 mm short of its calves' ends, and short of them still were it thrown a fifth faster than
 *  asked: no catch to answer, no step. Its stance's reference left over its feet, its pressure at
 *  2ξ drives that point back onto them once its legs stop pushing — its centre damped back as
 *  (c + (c' + ω·c)·t)·e^(−ω·t) —: it stands 0.16 × v aside at the act's end, 0.029 m, under the
 *  0.8 of the 0.064 m its throw carries it that it is held to. */
const SPEED = 0.2
/** The share of each number its law gives that it keeps: its push lasts whole steps, its holds
 *  damp a few hundredths of what they see moving over a step, and the duck its dodge asks lowers
 *  its centre — its pendulum a little quicker, the point it comes to rest at a little nearer. */
const KEPT = 0.8

test('a dodge its soles bear ends the act where it was thrown, no step taken', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('dodge'))
  ragdoll.tuning = { dodge: { speed: SPEED } }
  world.run(frames(0.5))
  const [time, push] = [RAGDOLL_TUNING.dodge.time.default, RAGDOLL_TUNING.dodge.push.default]
  const from = massCentre(ragdoll)
  const ground = solesHeight(ragdoll)
  const steps = stepsOf(ragdoll, ground)
  // The speed it is asked, m/s; its pendulum's rate as it stands, ω = √(g / h); and how far that
  // speed carries its centre by the act's end, brought to rest where its capture point stands:
  // over its push at half that speed, then toward v / ω on as e^(−ω·t) shrinks.
  const speed = SPEED * ragdoll.measures.leg
  const omega = Math.sqrt(G / (from.y - ground))
  const carried = (speed * push) / 2 + (speed / omega) * (1 - Math.exp(-omega * (time - push)))
  ragdoll.act('dodge', { toward: { x: 1, y: 0, z: 0 } })
  for (let f = 0; f < frames(time); f++) {
    world.run(1)
    steps.read(f)
  }
  const end = massCentre(ragdoll).x - from.x
  const told =
    `${n(end)} m aside at the act's end, ${n(carried)} carried at ${n(speed)} m/s; ` +
    `${steps.steps.length} feet up`
  assert.ok(steps.steps.length === 0, `its soles bore it, no foot stepped: ${told}`)
  assert.ok(end >= KEPT * carried, `it ends the act where it was thrown: ${told}`)
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), `it stands: ${told}`)
})
