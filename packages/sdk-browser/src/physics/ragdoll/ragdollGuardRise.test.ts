// Standing, a hit on its head brings a ragdoll's hands up beside it as a person's come: over a
// fraction of a second, never whole in a step — no hand gathers speed faster than an arm gives it,
// nor moves faster than a person's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { block } from './ragdollBehaviour.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** The shoulders' and elbows' cones, radians: the humanoid's 45° ones widened toward a person's
 *  reach, so no limit stops a hand on its way and every change of its speed is the guard's own. */
const WIDE = 2.6
/** A light blow on the face, N·s: it turns the head, not the arms; a tap, one of a row. */
const BLOW = 2
const TAP = 0.5
/** The most a hand's velocity may change in a frame, m/s (some 27 g). A guard rising over 0.15 s
 *  changes it by about 2 m/s a frame at most; one whose aims jump whole in a step gives a hand
 *  some 10 m/s in that frame. */
const MOST_CHANGE = 4.5
/** The fastest a person's hand moves, m/s. */
const FASTEST = 10

/** Where each forearm's far end — the humanoid's hand — stands now: twice its capsule's centre
 *  along it, from its joint. */
function hands(ragdoll: Ragdoll) {
  return ragdoll.parts
    .filter(({ role }) => role === 'lowerArm')
    .map(({ index, position, quaternion }) =>
      new Vector3(...ragdoll.asset.parts[index].center)
        .multiplyScalar(2)
        .applyQuaternion(quaternion)
        .add(position),
    )
}

/** A standing humanoid, its arms free to reach its head, with its head's centre and how near it
 *  its nearest hand stands. */
async function standing() {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.setAsset({
    parts: ragdoll.asset.parts.map((part) =>
      part.role === 'upperArm' || part.role === 'lowerArm'
        ? { ...part, joint: { ...part.joint, normalHalfCone: WIDE, planeHalfCone: WIDE } }
        : part,
    ),
  })
  world.run(2)
  ragdoll.mode = 'active'
  world.run(30)
  const head = ragdoll.part('head')
  const centre = () =>
    new Vector3(...ragdoll.asset.parts[head.index].center)
      .applyQuaternion(head.quaternion)
      .add(head.position)
  const near = () => minOf(hands(ragdoll).map((hand) => hand.distanceTo(centre())))
  /** A blow of `impulse` N·s from the front, on its face: the way it came from is its front. */
  const blow = (impulse: number) =>
    ragdoll.hit(centre().add(new Vector3(0, 0, -0.1)), { x: 0, y: 0, z: impulse })
  return { world, ragdoll, near, blow, centre }
}

test('standing, a hit on its head lifts its hands beside it at a hand’s own pace, with no jump', async () => {
  const { world, ragdoll, near, blow } = await standing()
  const apart = near()
  blow(BLOW)
  let last = hands(ragdoll),
    speeds = last.map(() => new Vector3()),
    fastest = 0,
    change = 0,
    nearest = apart
  // Through the guard's rise, its hold and its fall.
  for (let f = 0; f < 80; f++) {
    world.run(1)
    const now = hands(ragdoll)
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
  const { world, near, blow } = await standing()
  const apart = near()
  let nearest = apart
  // Ten taps 0.1 s apart, nearer one another than its reaction: each found its guard not yet up.
  for (let f = 0; f < 60; f++) {
    if (f % 6 === 0) blow(TAP)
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
  const { world, ragdoll, blow, centre } = await standing()
  const box = block(world, [0.1, 0.1, 0.1], hands(ragdoll)[1].toArray(), CARRIED)
  world.wanted.add(joint.fixed(ragdoll.part('lowerArm', 1), box, { collide: false }))
  world.touch()
  world.run(30)
  const chest = ragdoll.part('chest')
  const inChest = (point: Vector3) =>
    point.sub(chest.position).applyQuaternion(chest.quaternion.clone().invert())
  const held = inChest(hands(ragdoll)[1])
  const free = () => hands(ragdoll)[0].distanceTo(centre())
  const apart = free()
  let moved = 0,
    nearest = apart
  blow(BLOW)
  for (let f = 0; f < 50; f++) {
    world.run(1)
    moved = Math.max(moved, inChest(hands(ragdoll)[1]).distanceTo(held))
    nearest = Math.min(nearest, free())
  }
  assert.ok(
    nearest < apart - 0.1,
    `its free hand came beside its head (${nearest.toFixed(3)} m from it, ${apart.toFixed(3)} before)`,
  )
  assert.ok(moved <= KEPT, `its welded hand moved ${moved.toFixed(3)} m in its chest's frame`)
})
