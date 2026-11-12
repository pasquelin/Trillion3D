import test from 'node:test'
import assert from 'node:assert/strict'
import { sphere } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { gap, ragdollWorld } from './ragdoll.fixture.ts'
import { heard, NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** Each part's distance from where the animation holds it, metres. */
function strays(ragdoll: Ragdoll, targets: readonly number[][]) {
  return ragdoll.parts.map(({ position }, k) => gap(position.elements, targets[k]))
}

test('an active ragdoll holds the animated pose, and recovers after a hit', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  // The plain hold: no balance carries it off where a step caught it.
  ragdoll.reflexes = NO_REFLEXES
  world.run(2)
  const targets = ragdoll.parts.map(({ position }) => [...position.elements])
  ragdoll.mode = 'active'
  world.run(120)
  const held = maxOf(strays(ragdoll, targets))
  assert.ok(held < 0.02, `it stands as animated, every part within 2 cm (${held.toFixed(4)} m)`)
  // Drawn from its bodies: the arm's bone is where its body stands, in its parent's frame.
  const arm = ragdoll.part('lowerArm', -1)
  // A punch: 20 N·s on a forearm whose chain the module evened to a few kilograms.
  const hit = ragdoll.hit(arm.position, { x: 0, y: 0, z: -20 })
  assert.equal(hit, arm, 'the hit lands on the part nearest it')
  world.run(3)
  const knocked = gap(arm.position.elements, targets[arm.index])
  assert.ok(knocked > 0.04, `the hit moved the arm (${knocked.toFixed(3)} m)`)
  assert.ok(model.bone(arm.bone)!.quaternion.y !== 0, 'its bone turned with it')
  world.run(120)
  const back = maxOf(strays(ragdoll, targets))
  assert.ok(back < 0.02, `it is back in its animated pose (${back.toFixed(4)} m)`)
  assert.ok(!ragdoll.fallen, 'held, it never fell')
})

/** The nearest a hand of a standing active ragdoll of `protectHead` comes to its head, a second
 *  from a 2 kg ball dropped from 1.2 m above it: on it half a second later, at some 5 m/s. */
async function struck(protectHead: number) {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  ragdoll.reflexes = { protectHead }
  ragdoll.mode = 'active'
  world.run(30)
  const head = ragdoll.part('head')
  const ball = new Mesh(sphere(0.08), new Material('meshStandard'))
  ball.position.set(head.position.x, head.position.y + 1.2, head.position.z + 0.05)
  ball.physics = { mass: 2 }
  world.scene.add(ball)
  const forearms = ragdoll.parts.filter(({ role }) => role === 'lowerArm')
  let nearest = Infinity
  for (let f = 0; f < 60; f++) {
    world.run(1)
    for (const { side, position, quaternion } of forearms) {
      const hand = new Vector3(side * 0.25, 0, 0).applyQuaternion(quaternion).add(position)
      nearest = Math.min(nearest, hand.distanceTo(head.position))
    }
  }
  return nearest
}

test('a body striking its head lifts its arms beside it, as a hit there does', async () => {
  const [bare, guarded] = [await struck(0), await struck(1)]
  assert.ok(bare > 0.69, `unguarded, its hands stay out (${bare.toFixed(3)} m from the head)`)
  assert.ok(guarded < bare - 0.08, `guarded, they come up (${guarded.toFixed(3)} m)`)
})

test('its animation risen 0.22 m above where it stands on its feet, it has not fallen: a fall is half its height from its soles', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.mode = 'active'
  world.run(30)
  const stood = ragdoll.parts[0].position.y
  // A quarter of its legs' length: a jump's rise, a step up it did not take.
  model.position.y = 0.22
  world.run(60)
  const pelvis = ragdoll.parts[0].position.y
  const where = `its pelvis ${pelvis.toFixed(3)} m, ${stood.toFixed(3)} before`
  assert.ok(Math.abs(pelvis - stood) < 0.05, `it stands on the ground (${where})`)
  assert.ok(!ragdoll.fallen, 'standing 0.22 m under its animation, it has not fallen')
  // Standing still it comes to rest, and tells so: nothing else.
  assert.deepEqual(
    told.filter((event) => event !== 'settled'),
    [],
    'it neither stumbled nor lost its balance',
  )
})
