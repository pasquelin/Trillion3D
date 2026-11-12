import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { sphere } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { handsOf, holdsAndRecovers, NO_REFLEXES, standing } from './ragdollReflexes.fixture.ts'

test('an active ragdoll holds the animated pose, and recovers after a hit', async () => {
  const world = await ragdollWorld()
  const placed = world.place()
  // The plain hold: no balance carries it off where a step caught it.
  placed.ragdoll.reflexes = NO_REFLEXES
  // Drawn from its bodies: the arm's bone is where its body stands, in its parent's frame.
  const { arm, struck } = holdsAndRecovers(world, placed)
  // Compared by identity: a part told whole by a failed `equal` is the scene printed.
  assert.ok(struck === arm, `the hit lands on the part nearest it, not its ${struck.role}`)
  assert.ok(!placed.ragdoll.fallen, 'held, it never fell')
})

/** The nearest a hand of a standing active ragdoll of `protectHead` comes to its head, a second
 *  from a 2 kg ball dropped from 1.2 m above it: on it half a second later, at some 5 m/s. */
async function struck(protectHead: number) {
  const { world, ragdoll } = await standing({ reflexes: { protectHead } })
  const head = ragdoll.part('head')
  const ball = new Mesh(sphere(0.08), new Material('meshStandard'))
  ball.position.set(head.position.x, head.position.y + 1.2, head.position.z + 0.05)
  ball.physics = { mass: 2 }
  world.scene.add(ball)
  let nearest = Infinity
  for (let f = 0; f < 60; f++) {
    world.run(1)
    nearest = Math.min(
      nearest,
      minOf(handsOf(ragdoll).map((hand) => hand.distanceTo(head.position))),
    )
  }
  return nearest
}

test('a body striking its head lifts its arms beside it, as a hit there does', async () => {
  const [bare, guarded] = [await struck(0), await struck(1)]
  assert.ok(bare > 0.69, `unguarded, its hands stay out (${bare.toFixed(3)} m from the head)`)
  assert.ok(guarded < bare - 0.08, `guarded, they come up (${guarded.toFixed(3)} m)`)
})

test('its animation risen 0.22 m above where it stands on its feet, it has not fallen: a fall is half its height from its soles', async () => {
  const { world, ragdoll, model, told } = await standing()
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
