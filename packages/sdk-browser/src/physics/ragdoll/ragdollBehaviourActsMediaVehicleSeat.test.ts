// The acts in a vehicle (`ragdollActs.h` law 17) asked of the test humanoid on its feet: letting
// itself down into a seat out of its reach, or held off its feet by its straps, it hangs and never
// stands; strapped to the world, its straps are buckled again from where its model is carried and
// hold it from their own point, not from where it stood; thrown out of a seat it never reached and
// asked one anew, it sits in it; seated — where it stood or in its car —, it circles its arms as
// asked, its other hand kept on its thigh as the seat poses it. Lengths in metres, a frame one
// fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, made, tipOf, withPerson } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { BEFORE, above } from './ragdollBehaviourVehicle.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The humanoid made on the plain ground and stood a moment, on its feet. */
async function onItsFeet() {
  const world = await ragdollWorld()
  const { ragdoll, model } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  assert.ok(ragdoll.is('standing'), 'on its feet first')
  return { world, ragdoll, model }
}

test('ride: asked a seat out of its reach, it leaves its feet to let itself down — hanging while it does, never standing', async () => {
  const { world, ragdoll } = await onItsFeet()
  ragdoll.act('ride', { at: above({ x: 0, y: 0, z: 0 }, 3) })
  for (let f = 0; f < frames(0.5); f++) {
    world.run(1)
    assert.ok(ragdoll.is('hanging') && !ragdoll.is('standing'), `on its feet at frame ${f}`)
  }
})

/** How far its model is carried along `x` in one frame, m — past the module's 1 m teleport —; how
 *  near where it was carried its centre of mass then stands across up, 0.5 s on, m. */
const CARRIED = 3
const STANDS = 0.1

test('belt: strapped to the world, its model carried 3 m at once: its straps are buckled again from there, nothing drags it back', async () => {
  const { world, ragdoll, model } = await onItsFeet()
  ragdoll.act('belt', { at: centreOf(ragdoll, rankOf(ragdoll, 'pelvis')) })
  world.run(BEFORE)
  const target = massCentre(ragdoll)
  target.x += CARRIED
  model.position.x += CARRIED
  world.run(frames(0.5))
  // A strap kept from before would hold its pelvis to the world 3 m behind, at some 50 kN/m.
  const centre = massCentre(ragdoll)
  const off = Math.hypot(centre.x - target.x, centre.z - target.z)
  assert.ok(off <= STANDS, `its centre of mass ${n(off)} m from where it was carried to`)
})

test('belt: strapped to the world at a point on the ground under it, let fall limp, it falls to the ground — its straps hold it from the point, not from where it stood', async () => {
  const { world, ragdoll } = await onItsFeet()
  const pelvis = rankOf(ragdoll, 'pelvis')
  const under = centreOf(ragdoll, pelvis)
  ragdoll.act('belt', { at: { x: under.x, y: 0, z: under.z } })
  world.run(BEFORE)
  ragdoll.fall()
  world.run(frames(2))
  // Strapped where it stood, it would hang in its straps, its pelvis near its standing height.
  const low = centreOf(ragdoll, pelvis).y
  assert.ok(low < 0.4, `its pelvis ${n(low)} m up: its straps let it down to the point`)
})

test('ride: thrown out of a seat it never reached, let go of and at once asked a seat at its pelvis, it takes it anew: seated', async () => {
  const { world, ragdoll } = await onItsFeet()
  ragdoll.act('ride', { at: above({ x: 0, y: 0, z: 0 }, 3) })
  world.run(frames(tuned('ride.sit')) + BEFORE)
  assert.ok(!ragdoll.is('seated'), 'thrown out of the seat it never reached')
  // Let go of, it eases out; asked anew meanwhile, its ride starts from its first stage.
  ragdoll.act('ride', null)
  world.run(1)
  ragdoll.act('ride', { at: centreOf(ragdoll, rankOf(ragdoll, 'pelvis')) })
  world.run(BEFORE)
  assert.ok(ragdoll.is('seated'), 'asked anew a seat where it is, it sits in it')
})

/** The humanoid on its feet seated where its pelvis stands — a stool's seat, nothing about its
 *  arms: a car's seat back, as wide as its sills and up to its shoulders a hand behind its hips,
 *  stands in the back half of every circle its arms can make —, `first` done to it: how far its
 *  right forearm's tip travels about its chest over its next second, m. */
async function handTravel(first?: (ragdoll: Ragdoll) => void) {
  const { world, ragdoll } = await onItsFeet()
  ragdoll.act('ride', { at: centreOf(ragdoll, rankOf(ragdoll, 'pelvis')) })
  world.run(BEFORE)
  assert.ok(ragdoll.is('seated'), 'seated where it stood')
  first?.(ragdoll)
  const [tip, chest] = [rankOf(ragdoll, 'lowerArm', 1), rankOf(ragdoll, 'chest')]
  const about = () => tipOf(ragdoll, tip).sub(centreOf(ragdoll, chest))
  let [travel, was] = [0, about()]
  for (let f = 0; f < frames(1); f++) {
    world.run(1)
    const now = about()
    travel += now.distanceTo(was)
    was = now
  }
  return travel
}

test('ride: seated, asked to circle its arms, it circles them — the seat poses its arms no more', async () => {
  const [circling, still] = [await handTravel((r) => r.act('circleArms')), await handTravel()]
  assert.ok(
    circling > still + 1,
    `its hand went ${n(circling)} m about its chest, ${n(still)} not asked`,
  )
})

/** How much farther from its left thigh its left hand may stand, its right arm circling, than with
 *  none asked, m: on its thigh as seated, by its holds. */
const ON_THIGH = 0.05

/** Row `seatBelt` staged and shown — seated and strapped, the car set off —, `first` done to it:
 *  how far its left hand stands from its left thigh a second on, m. */
async function leftHandOff(first?: (ragdoll: Ragdoll) => void) {
  const { world, ragdoll, object } = await staged(ragdollBehaviour('seatBelt'))
  ragdoll.show('seatBelt', { object })
  first?.(ragdoll)
  world.run(frames(1))
  const [hand, thigh] = [rankOf(ragdoll, 'hand', -1), rankOf(ragdoll, 'thigh', -1)]
  return centreOf(ragdoll, hand).distanceTo(centreOf(ragdoll, thigh))
}

test('ride: seated, asked to circle its right arm alone, its left hand stays on its thigh as the seat poses it', async () => {
  const [circling, still] = [
    await leftHandOff((r) => r.act('circleArms', { side: 1 })),
    await leftHandOff(),
  ]
  assert.ok(
    circling <= still + ON_THIGH,
    `its left hand ${n(circling)} m from its thigh, ${n(still)} with none asked`,
  )
})

test('belt: strapped to the world at its pelvis, thrown out of a seat it never reached, it hangs in its straps — never standing', async () => {
  const { world, ragdoll } = await onItsFeet()
  ragdoll.act('belt', { at: centreOf(ragdoll, rankOf(ragdoll, 'pelvis')) })
  world.run(1)
  ragdoll.act('ride', { at: above({ x: 0, y: 0, z: 0 }, 3) })
  // Not in it within `ride.sit`, it is thrown out: its fall begins anew, its straps holding it up.
  world.run(frames(tuned('ride.sit')) + BEFORE)
  // Before its fall could have landed it (`fall.landTime`).
  for (let f = 0; f < frames(0.15); f++) {
    world.run(1)
    assert.ok(
      ragdoll.is('hanging') && !ragdoll.is('standing'),
      `on its feet at frame ${f} out of its seat`,
    )
  }
})
