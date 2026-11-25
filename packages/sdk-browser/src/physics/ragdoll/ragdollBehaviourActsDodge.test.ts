// A dodge (`ragdollActs.h` law 5) measured on the test humanoid: its legs throw its centre of
// mass aside at `dodge.speed` over `dodge.push`, no harder than its soles grip, and its stance
// goes with it — it brakes none of the throw, and brings the body to rest where it is thrown,
// not back over the feet it threw itself off. Lengths in metres, a frame one fixed step; its
// front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { G, STEP } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { solesHeight, staged } from './ragdollBehaviourStand.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'

/** The dodge's speed it is asked, legs a second. Its stance's ankles brake a body across by
 *  g·r / h at most — r how far its soles reach to its side, h its centre's height over them —,
 *  which the dodge's push, its speed over `dodge.push`, has to outrun: a body on broad feet that
 *  reach 0.29 m under a centre 0.75 m up brakes by 3.8 m/s², four fifths of the 4.8 the default
 *  speed asks of it; this one, its calves' ends 0.1 m out rounded by 0.05 under a centre 1.13 m
 *  up, by 1.3, a quarter of its 5.5. Asked 0.3 legs a second — 0.27 m/s over 0.18 s, 1.5 m/s² —,
 *  it brakes by six sevenths of its push, much as the broad-footed body does. */
const SPEED = 0.3
/** The share of each number its law gives that it keeps: its push lasts whole steps, its holds
 *  damp a few hundredths of what they see moving over a step, a frame's mean speed straddles the
 *  push's last step, and the duck its dodge asks lowers its centre — its pendulum a little
 *  quicker, the point it comes to rest at a little nearer. */
const KEPT = 0.8

test('a dodge throws its centre aside at its speed and ends the act there, standing', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('dodge'))
  ragdoll.tuning = { dodge: { speed: SPEED } }
  world.run(frames(0.5))
  const [time, push] = [RAGDOLL_TUNING.dodge.time.default, RAGDOLL_TUNING.dodge.push.default]
  const from = massCentre(ragdoll)
  // The speed it is asked, m/s — its soles grip the plain floor by 0.45 of its weight, some
  // 0.8 m/s over its push: they hold it —; its pendulum's rate as it stands, ω = √(g / h); and
  // how far that speed carries its centre by the act's end, brought to rest where its capture
  // point stands: over its push at half that speed, then toward v / ω on as e^(−ω·t) shrinks.
  const speed = SPEED * ragdoll.measures.leg
  const omega = Math.sqrt(G / (from.y - solesHeight(ragdoll)))
  const carried = (speed * push) / 2 + (speed / omega) * (1 - Math.exp(-omega * (time - push)))
  ragdoll.act('dodge', { toward: { x: 1, y: 0, z: 0 } })
  const along: number[] = []
  for (let f = 0; f < frames(time); f++) {
    world.run(1)
    along.push(massCentre(ragdoll).x - from.x)
  }
  // The fastest its centre went its way up to the frame after its push.
  let thrown = along[0] / STEP
  for (let f = 1; f <= frames(push); f++)
    thrown = Math.max(thrown, (along[f] - along[f - 1]) / STEP)
  const [end, farthest] = [along[along.length - 1], maxOf(along)]
  const told =
    `thrown at ${n(thrown)} m/s, ${n(speed)} asked; ${n(end)} m aside at the act's end, ` +
    `${n(farthest)} at its farthest, ${n(carried)} carried`
  assert.ok(thrown >= KEPT * speed, `its legs threw it at its speed: ${told}`)
  assert.ok(end >= KEPT * carried, `it ends the act where it was thrown: ${told}`)
  assert.ok(farthest - end <= (1 - KEPT) * carried, `it was not drawn back: ${told}`)
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), `it stands: ${told}`)
})
