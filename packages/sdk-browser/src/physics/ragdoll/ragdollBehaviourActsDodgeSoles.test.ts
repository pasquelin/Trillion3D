// A dodge (`ragdollActs.h` law 5) its soles bear: thrown too slowly for its capture point ever to
// pass its calves' ends by more than `step.slack`, the test humanoid takes no step, and its stance
// goes with the throw (`ragdollBalance.cpp` stanceReference) — it brakes none of it and ends the
// act where it was thrown, not back over the feet it threw itself off —, at speeds up to nearly
// the most its soles bear. Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { STEP } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import {
  ASIDE,
  carried,
  dodging,
  KEPT,
  nearSole,
  omegaOf,
} from './ragdollBehaviourActsDodge.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'

/** The shares of the most its soles bear (`bornMost`) it is thrown at: a half, seven tenths —
 *  the fifth of a leg a second it was first held at —, nine tenths. Under the cut of its stance's
 *  carry (`goesWithIt`), its pressure at 2ξ drives its capture point back onto its feet once its
 *  legs stop pushing — its centre damped back as (c + (c' + ω·c)·t)·e^(−ω·t) —: it stands
 *  0.16 × v aside at the act's end, under the 0.8 of the 0.36 s × v its throw carries it that it
 *  is held to, at every speed. */
const SHARES = [0.5, 0.7, 0.9]

/**
 * The most its soles bear it thrown at, legs a second, its leg `leg` long, its pendulum's rate
 * `omega`, its calf's end `stood` out its way. Thrown at v over `dodge.push` — its push lasting
 * whole steps, T that time in them — and let go, its capture point comes at most v·(T / 2 + 1 / ω)
 * its way; it asks a catch only past its calf's end by more than `step.slack` and what its trunk
 * brings back of it on top (some 9 mm, left out here: margin under the most).
 */
function bornMost(leg: number, omega: number, stood: number) {
  const push = Math.ceil(RAGDOLL_TUNING.dodge.push.default / STEP) * STEP
  const slack = RAGDOLL_TUNING.step.slack.default * leg
  return (stood + slack) / (push / 2 + 1 / omega) / leg
}

/** A body as `dodging` stands it. */
type Dodging = Awaited<ReturnType<typeof dodging>>

/** Thrown at `legs` legs a second, which its soles bear, as `dodging` stood it (`body`): no foot
 *  stepped, and it ends the act where it was thrown, standing. */
function bornAt(legs: number, body: Dodging) {
  const { world, ragdoll, from, ground, steps } = body
  const time = RAGDOLL_TUNING.dodge.time.default
  // The speed it is asked, m/s, and how far that speed carries its centre by the act's end.
  const speed = legs * ragdoll.measures.leg
  const carry = carried(speed, omegaOf(from, ground))
  ragdoll.act('dodge', { toward: ASIDE })
  for (let f = 0; f < frames(time); f++) {
    world.run(1)
    steps.read(f)
  }
  const end = massCentre(ragdoll).x - from.x
  const told =
    `${n(end)} m aside at the act's end, ${n(carry)} carried at ${n(speed)} m/s; ` +
    `${steps.steps.length} feet up`
  assert.ok(steps.steps.length === 0, `its soles bore it, no foot stepped: ${told}`)
  assert.ok(end >= KEPT * carry, `it ends the act where it was thrown: ${told}`)
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), `it stands: ${told}`)
}

test('a dodge its soles bear ends the act where it was thrown, no step taken', async () => {
  // The most read on the first body as it stood — its speed, read by the dodge alone, set on it
  // then —, thrown at the first share; each next share on a body of its own, set as it is staged.
  const first = await dodging()
  const { stood } = nearSole(first.ragdoll, first.steps.soles, first.from)
  const most = bornMost(first.ragdoll.measures.leg, omegaOf(first.from, first.ground), stood)
  first.ragdoll.tuning = { dodge: { speed: SHARES[0] * most } }
  bornAt(SHARES[0] * most, first)
  for (const share of SHARES.slice(1))
    bornAt(share * most, await dodging({ dodge: { speed: share * most } }))
})
