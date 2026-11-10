import test from 'node:test'
import assert from 'node:assert/strict'
import { gap, ragdollWorld } from './ragdoll.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'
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
