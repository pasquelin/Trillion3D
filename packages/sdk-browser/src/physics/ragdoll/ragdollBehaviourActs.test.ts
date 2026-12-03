// What a ragdoll is asked to do beyond its reflexes (`Ragdoll.act`, `RAGDOLL_ACTS`) does what its
// row of the catalogue says, measured on the test humanoid: each row of the first acts and tuning
// groups proven by its number (`ACT_PROOFS`, `prove`). And the page writes an act once: held and
// asked again as it stands, nothing; over by itself, each time it is asked; about an object with
// no body, again as the object moves. A body carried elsewhere at once ties its pull's rope again
// from there; an act let go of while it is animated is over as it is handed back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_ACT_FLAG,
  RAGDOLL_STATUS as S,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { made, withPerson } from './ragdollBehaviour.fixture.ts'
import { n, reader } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { ACT_PROOFS } from './ragdollBehaviourProofsActs.fixture.ts'
import { massCentre, shove } from './ragdollReflexes.fixture.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'

prove(ACT_PROOFS)

test('a held act is written once, again when it changes, is let go of or its ragdoll is made again; one over by itself each time it is asked', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world)
  /** The acts the next frame writes: each one's number and whether it is on. */
  const written = () => {
    world.frame(0)
    return ofOp(taken(world.writer), OP.ragdollAct).map(({ words }) => [
      words[2],
      words[3] & RAGDOLL_ACT_FLAG.on,
    ])
  }
  written()
  ragdoll.act('crouch')
  assert.deepEqual(written(), [[3, 1]])
  ragdoll.act('crouch')
  assert.deepEqual(written(), [], 'asked again as it stands')
  assert.ok(ragdoll.acting('crouch'))
  ragdoll.act('crouch', { weight: 0.5 })
  assert.deepEqual(written(), [[3, 1]], 'its weight changed')
  ragdoll.setAsset(ragdoll.asset)
  world.frame()
  assert.deepEqual(written(), [[3, 1]], 'made again')
  ragdoll.act('crouch', null)
  assert.deepEqual(written(), [[3, 0]])
  assert.ok(!ragdoll.acting('crouch'))
  for (let twice = 0; twice < 2; twice++) {
    ragdoll.act('flinch', { toward: { x: 0, y: 0, z: -1 } })
    assert.deepEqual(written(), [[11, 1]], 'a flinch starts each time')
    assert.ok(!ragdoll.acting('flinch'), 'over by itself, it is not held')
  }
})

test('a held act about an object with no body follows it: its point written again when the object has moved, not while it stands', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world)
  const drawn = new Object3D()
  drawn.position.set(0, 1, -2)
  world.scene.add(drawn)
  /** The point of each act the next frame writes. */
  const points = () => {
    world.frame(0)
    return ofOp(taken(world.writer), OP.ragdollAct).map(({ floats }) => [...floats.subarray(6, 9)])
  }
  points()
  ragdoll.act('lean', { object: drawn })
  assert.deepEqual(points(), [[0, 1, -2]])
  assert.deepEqual(points(), [], 'its object stands')
  drawn.position.set(2, 1, 0)
  assert.deepEqual(points(), [[2, 1, 0]], 'its object moved')
  assert.deepEqual(points(), [], 'its object stands again')
})

test('a pull is tied at the wrist of a hand and told while its rope holds: pinned by it and shoved over, its wrist stays', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  // A hand's own place is its bone's: its wrist.
  const hand = ragdoll.part('hand', 1),
    at = hand.position.clone()
  assert.ok(!ragdoll.is('pulled'), 'no rope yet')
  ragdoll.act('lift', { part: hand, at, value: 0 })
  shove(ragdoll, [0, 0, -1], 300)
  let far = 0
  for (let f = 0; f < 180; f++) {
    world.run(1)
    far = Math.max(far, hand.position.distanceTo(at))
  }
  // Thrown at 4 m/s, its rope gives 0.11 m as it takes the body; tied at the hand's middle, the
  // wrist swings 0.26 m off, and sized by the hand's own mass the rope stretches 0.7 m.
  assert.ok(far < 0.15, `its wrist stayed by the point it is pinned at (${n(far)} m off at most)`)
  assert.ok(ragdoll.is('pulled'), 'its rope holds')
  ragdoll.act('lift', null)
  world.run(2)
  assert.ok(!ragdoll.is('pulled'), 'let go, no rope holds it')
})

test('an act refuses what it cannot take, the ragdoll left as it was', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world)
  const refused: (() => void)[] = [
    () => ragdoll.act('fly' as 'lean', {}),
    () => ragdoll.act('lean'),
    () => ragdoll.act('lean', { toward: { x: 0, y: 0, z: 0 } }),
    () => ragdoll.act('lean', { toward: { x: NaN, y: 0, z: 0 } }),
    () => ragdoll.act('crouch', { toward: { x: 1, y: 0, z: 0 } }),
    () => ragdoll.act('crouch', { weight: 2 }),
    () => ragdoll.act('crouch', { value: 1 }),
    () => ragdoll.act('crouch', { twin: true }),
    () => ragdoll.act('curl', { value: 2 }),
    () => ragdoll.act('force', { toward: { x: 1, y: 0, z: 0 }, part: 99 }),
    () => ragdoll.acting('fly' as 'lean'),
    // A side none of the three; a way of its own for an act that reads only a way given.
    () => ragdoll.act('injuredLeg', { side: 2 as 1 }),
    () => ragdoll.act('dodge', { random: true }),
    // An act about its object's body: none given, or a point it never reads.
    () => ragdoll.act('carry', {}),
    () => ragdoll.act('carry', { at: { x: 0, y: 1, z: 0 } }),
    // An act about another ragdoll: a node, or a part of its own.
    () => ragdoll.act('holdHands', { object: new Object3D() }),
    () => ragdoll.act('holdHands', { object: ragdoll.part('lowerArm', 1) }),
  ]
  for (const ask of refused) assert.throws(ask, RangeError, String(ask))
  for (const name of ['lean', 'crouch', 'curl', 'force', 'carry', 'holdHands'] as const)
    assert.ok(!ragdoll.acting(name))
})

test("an act about its object's body waits for that body, as a grab does; a strap keeps the body down", async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world)
  const drawn = new Object3D()
  world.scene.add(drawn)
  /** How many acts the next frame writes. */
  const written = () => {
    world.frame(0)
    return ofOp(taken(world.writer), OP.ragdollAct).length
  }
  written()
  ragdoll.act('carry', { object: drawn })
  assert.equal(written(), 0, 'no body simulated: nothing about the world written')
  assert.ok(ragdoll.acting('carry'), 'held, it waits')
  ragdoll.act('carry', null)
  assert.equal(written(), 1, 'let go of')
  ragdoll.act('belt', { at: { x: 0, y: 1, z: 0 } })
  assert.ok((ragdoll as RagdollHandle)._acts.down, 'strapped, it gets up under no strap')
})

/** How far its model is carried along `x` in one frame, m — past the module's 1 m teleport —; how
 *  near where it was carried its centre of mass then stands across up, 0.5 s on, m. */
const CARRIED = 3
const STANDS = 0.1

test('pinned by a pull at its wrist, its model carried 3 m at once: its rope is tied again from there, nothing drags it back', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  const hand = ragdoll.part('hand', 1)
  ragdoll.act('lift', { part: hand, at: hand.position.clone(), value: 0 })
  world.run(30)
  assert.ok(ragdoll.is('pulled'), 'its rope holds')
  const target = massCentre(ragdoll)
  target.x += CARRIED
  model.position.x += CARRIED
  world.run(30)
  // The rope kept from before would hold its wrist to the place it left, 3 m behind.
  const centre = massCentre(ragdoll)
  const off = Math.hypot(centre.x - target.x, centre.z - target.z)
  assert.ok(off <= STANDS, `its centre of mass ${n(off)} m from where it was carried to`)
  assert.ok(ragdoll.is('pulled'), 'its pull still asked, its rope is tied again')
})

test('an act let go of while animated is over as the body is handed back, one over by itself asked meanwhile never plays, one held is kept', async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  // Held a second, its crouch at its full level.
  ragdoll.act('crouch')
  world.run(60)
  ragdoll.mode = 'animated'
  world.run(5)
  ragdoll.act('crouch', null)
  ragdoll.act('flinch', { toward: { x: 0, y: 0, z: -1 } })
  world.run(5)
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(2)
  // Kept, its crouch would ease out over `body.ease` on the body just handed back, its flinch play.
  assert.ok(!run.has(S.acting), 'handed back, no act eases out nor starts on it')
  ragdoll.act('crouch')
  world.run(30)
  ragdoll.mode = 'animated'
  world.run(5)
  ragdoll.mode = 'active'
  run.run(2)
  assert.ok(run.has(S.acting) && ragdoll.acting('crouch'), 'a held act is kept')
})
