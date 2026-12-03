// What a ragdoll's hands let go of (`ragdollActs.h` laws 12 and 15, `ragdollGrab.cpp` letGoTorn),
// measured on the test humanoid: a catch asked again about another object lets go of the one it
// holds; a crate a joint of the page's holds on its rail — gripped by a point, not fast — is pushed
// along it all the same; a hand torn off takes its weapon with it, which meets the body again; a
// hand another holds, torn off, holds its body up no more. Lengths in metres, a frame one fixed
// step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { block, centreOf, pointOf, until } from './ragdollBehaviour.fixture.ts'
import { othersOf } from './ragdollBehaviourBodies.fixture.ts'
import { frames, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { FELLS, shove } from './ragdollReflexes.fixture.ts'

/** How far behind the body a second object stands, m: out of any catch's reach. */
const BEHIND = 3

test('a catch asked again about another object lets go of the one it holds: its hands free for the new one', async () => {
  const row = ragdollBehaviour('catchObject')
  const { world, ragdoll, object } = await staged(row)
  ragdoll.show('catchObject', { object }, { kind: 'throw', speed: 2.5 })
  assert.ok(
    until(world, () => ragdoll.is('gripping'), row.within),
    'it caught what was thrown',
  )
  world.run(frames(0.5))
  const other = block(world, [0.2, 0.2, 0.2], [0, 0.1, BEHIND], 1)
  world.touch()
  world.run(2)
  ragdoll.act('catchObject', { object: other })
  world.run(frames(0.5))
  assert.ok(!ragdoll.is('gripping'), 'asked about another, it let go of what it held')
})

test('a crate on a rail — a joint the page made holds it, so its hands close on it by a point — is pushed along its rail all the same', async () => {
  const { world, ragdoll, object, id } = await staged(ragdollBehaviour('pushPull'))
  assert.ok(object, 'its scene holds its crate')
  world.wanted.add(joint.slider(object, null, { axis: [0, 0, 1] }))
  world.touch()
  const run = reader(world, id, [object])
  run.run(1)
  const from = run.poses[0].position.clone()
  ragdoll.act('pushPull', { object, value: 0.3 })
  run.run(frames(6))
  const went = run.poses[0].position.distanceTo(from)
  assert.ok(went >= 0.3, `the crate went ${n(went)} m along its rail`)
})

/** Flesh far weaker than a person's, MPa, and a blow across a hand from behind, N·s: what tears a
 *  hand off, a pistol in it. */
const FLESH = 0.05
const SLAP = 40
/** A pistol's size, m, and where it is held in the right hand, in the hand's frame. */
const PISTOL = [0.2, 0.12, 0.04]
const GRIPPED = [0.12, 0, 0]
/** Seconds what was torn off is left to come to rest, and how fast it is sent back at the body,
 *  m/s. */
const AFTER = 2
const BACK = 2

test('a hand torn off takes its weapon with it: the weapon, let go of by its joint, meets the body again — sent at its chest, it stops on it', async () => {
  const { world, ragdoll, id } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const hand = ragdoll.part('hand', 1)
  const pistol = block(world, PISTOL, pointOf(ragdoll, hand.index, GRIPPED).toArray(), 1)
  const held = joint.fixed(hand, pistol, { collide: false })
  world.wanted.add(held)
  world.touch()
  ragdoll.weapon(1, {
    object: pistol,
    muzzle: { x: 0.1, y: 0, z: 0 },
    direction: { x: 1, y: 0, z: 0 },
  })
  const run = reader(world, id, [pistol])
  run.run(frames(0.5))
  ragdoll.hit(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: SLAP }, hand)
  run.run(frames(1))
  assert.ok(hand.torn, 'its right hand torn off')
  world.wanted.delete(held)
  world.touch()
  run.run(frames(AFTER))
  // From where it lies, straight at its chest's middle, weightless.
  const chest = rankOf(ragdoll, 'chest')
  const at = () => run.poses[0].position
  const way = centreOf(ragdoll, chest).sub(at()).normalize()
  const slot = pistol.physics!._index
  world.writer.gravityScale(slot, 0)
  world.writer.velocity(slot, way.clone().multiplyScalar(BACK).toArray())
  let past = -Infinity
  run.run(frames(1), () => {
    past = Math.max(past, at().clone().sub(centreOf(ragdoll, chest)).dot(way))
  })
  assert.ok(past < 0, `its weapon went ${n(past)} m past its chest's middle`)
})

test('a hand another holds, torn off its body: that body is held by it no more — knocked down, it lies fallen, never borne by a hand on a limb it lost', async () => {
  const { world, ragdoll, about } = await staged(ragdollBehaviour('holdHands'))
  assert.ok(about, 'its scene names the hand it takes')
  ragdoll.act('holdHands', { object: about, side: 1 })
  assert.ok(
    until(world, () => ragdoll.is('gripping'), 3),
    'it took the hand',
  )
  const other = othersOf(ragdoll)!.bodies[0]
  other.tuning = { tear: { strength: FLESH } }
  // Carried while what holds it bears it (law 15): held by a hand, it would be borne lying.
  other.act('carried', { value: 0 })
  other.hit(centreOf(other, about.index), { x: 0, y: 0, z: SLAP }, about)
  assert.ok(
    until(world, () => about.torn, 1),
    'its held hand torn off',
  )
  shove(other, [0, 0, -1], FELLS)
  world.run(frames(3))
  const told = `fallen ${other.is('fallen')}, carried ${other.is('carried')}`
  assert.ok(other.is('fallen') && !other.is('carried'), `knocked down, it lies fallen (${told})`)
})
