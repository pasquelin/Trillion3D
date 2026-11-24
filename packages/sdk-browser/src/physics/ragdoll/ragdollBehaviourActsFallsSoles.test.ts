// A trained landing's legs as they come down (`ragdollReflexes.h` law 16, `ragdollRoll.cpp`
// readTake), measured as a person's on the test humanoid: dropped a height moving on, its soles
// come down under its centre of mass, so the ground's stop passes through it and its way along
// the ground turns it forward over its feet into its roll — never a lever that throws its trunk
// back off its legs. Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { STEP, turnAbout } from './ragdollBehaviour.fixture.ts'
import { n, trunkOf } from './ragdollBehaviourBody.fixture.ts'
import { solesHeight, staged } from './ragdollBehaviourStand.fixture.ts'

/** Its soles' lowest point under this over the ground, m: down. */
const DOWN = 0.02
/** How long after its soles come down its trunk's turn is read, s. */
const AFTER = 0.2
/** The fastest its trunk may turn back off its legs then, rad/s: what the ground's stop through
 *  its centre leaves, against some 14 rad/s thrown back over a lever a stance's step long. */
const BACK = 3

test('dropped a height moving on, the trained body comes down with its soles under its centre: the ground turns it forward over them, never back', async () => {
  const row = ragdollBehaviour('landRoll')
  const { world, ragdoll } = await staged(row)
  // Pitching forward, its trunk turns about its left.
  const left = new Vector3(-1, 0, 0)
  ragdoll.show('landRoll', {})
  let [touched, back, before] = [-1, 0, trunkOf(ragdoll)]
  for (let f = 0; f < row.within / STEP && (touched < 0 || f - touched <= AFTER / STEP); f++) {
    world.run(1)
    const now = trunkOf(ragdoll)
    if (touched < 0 && solesHeight(ragdoll) < DOWN) touched = f
    if (touched >= 0) back = Math.min(back, turnAbout(before, now, left) / STEP)
    before = now
  }
  assert.ok(touched >= 0, 'its soles came down')
  assert.ok(
    back > -BACK,
    `its trunk turned back off its legs at ${n(-back)} rad/s within ${AFTER} s of its touch`,
  )
})
