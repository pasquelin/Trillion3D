// Standing, a hit on its head brings a ragdoll's hands up beside it as a person's come: over a
// fraction of a second, never whole in a step — no hand gathers speed faster than an arm gives it,
// nor moves faster than a person's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { block, centreOf } from './ragdollBehaviour.fixture.ts'
import { faceBlow, handsOf, standing, wideArms } from './ragdollReflexes.fixture.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** A tap on the face, one of a row, N·s: lighter than `faceBlow`'s light blow. */
const TAP = 0.5
/** The most a hand's velocity may change in a frame, m/s (some 27 g). A guard rising over 0.15 s
 *  changes it by about 2 m/s a frame at most; one whose aims jump whole in a step gives a hand
 *  some 10 m/s in that frame. */
const MOST_CHANGE = 4.5
/** The fastest a person's hand moves, m/s. */
const FASTEST = 10

/** A standing humanoid, its arms free to reach its head (`wideArms`) — no limit stops a hand on its
 *  way and every change of its speed is the guard's own —, with its head's centre and how near it
 *  its nearest hand stands. */
async function guarding() {
  const { world, ragdoll } = await standing({ asset: wideArms })
  const head = ragdoll.part('head').index
  const centre = () => centreOf(ragdoll, head)
  const near = () => minOf(handsOf(ragdoll).map((hand) => hand.distanceTo(centre())))
  return { world, ragdoll, near, centre }
}

test('standing, a hit on its head lifts its hands beside it at a hand’s own pace, with no jump', async () => {
  const { world, ragdoll, near } = await guarding()
  const apart = near()
  faceBlow(ragdoll)
  let last = handsOf(ragdoll),
    speeds = last.map(() => new Vector3()),
    fastest = 0,
    change = 0,
    nearest = apart
  // Through the guard's rise, its hold and its fall.
  for (let f = 0; f < 80; f++) {
    world.run(1)
    const now = handsOf(ragdoll)
    speeds = now.map((hand, s) => {
      const speed = hand
        .clone()
        .sub(last[s])
        .multiplyScalar(1 / PHYSICS_STEP)
      fastest = Math.max(fastest, speed.length())
      change = Math.max(change, speed.distanceTo(speeds[s]))
      return speed
    })
    last = now
    nearest = Math.min(nearest, near())
  }
  assert.ok(
    nearest < apart - 0.1,
    `its hands came beside its head (${nearest.toFixed(3)} m from it, ${apart.toFixed(3)} before)`,
  )
  assert.ok(
    change < MOST_CHANGE,
    `a hand's velocity changed by ${change.toFixed(2)} m/s in a frame, at most ${MOST_CHANGE}`,
  )
  assert.ok(fastest < FASTEST, `a hand moved at ${fastest.toFixed(2)} m/s, at most ${FASTEST}`)
})

test('hit on its head again and again, its hands come up a reaction after the first hit, not after the last', async () => {
  const { world, ragdoll, near } = await guarding()
  const apart = near()
  let nearest = apart
  // Ten taps 0.1 s apart, nearer one another than its reaction: each found its guard not yet up.
  for (let f = 0; f < 60; f++) {
    if (f % 6 === 0) faceBlow(ragdoll, TAP)
    world.run(1)
    nearest = Math.min(nearest, near())
  }
  assert.ok(
    nearest < apart - 0.1,
    `its hands came beside its head while the taps went on (${nearest.toFixed(3)} m from it, ${apart.toFixed(3)} before)`,
  )
})

/** A box welded to its right hand, kg; how far that hand may move in its chest's frame as the
 *  guard rises and holds, m: what holds it keeps it, as the stance does. */
const CARRIED = 2
const KEPT = 0.05

test('standing, a hand welded to what it carries keeps to it as a hit on its head brings the other one up', async () => {
  const { world, ragdoll, centre } = await guarding()
  const box = block(world, [0.1, 0.1, 0.1], handsOf(ragdoll)[1].toArray(), CARRIED)
  world.wanted.add(joint.fixed(ragdoll.part('lowerArm', 1), box, { collide: false }))
  world.touch()
  world.run(30)
  const chest = ragdoll.part('chest')
  const inChest = (point: Vector3) =>
    point.sub(chest.position).applyQuaternion(chest.quaternion.clone().invert())
  const held = inChest(handsOf(ragdoll)[1])
  const free = () => handsOf(ragdoll)[0].distanceTo(centre())
  const apart = free()
  let moved = 0,
    nearest = apart
  faceBlow(ragdoll)
  for (let f = 0; f < 50; f++) {
    world.run(1)
    moved = Math.max(moved, inChest(handsOf(ragdoll)[1]).distanceTo(held))
    nearest = Math.min(nearest, free())
  }
  assert.ok(
    nearest < apart - 0.1,
    `its free hand came beside its head (${nearest.toFixed(3)} m from it, ${apart.toFixed(3)} before)`,
  )
  assert.ok(moved <= KEPT, `its welded hand moved ${moved.toFixed(3)} m in its chest's frame`)
})
