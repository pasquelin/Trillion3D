// A limb that yields to a hit lets go of its weight as of its hold: struck, an arm the balance held
// out hangs while it yields, it does not float where the hit left it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, tipOf } from './ragdollBehaviour.fixture.ts'

/** The blow along the left arm, into its shoulder, N·s: no swing of its own, a yield of some 0.78
 *  of its upper arm and forearm (10.3 kg as the module evens them; full at 2 m/s), never a whole
 *  one — that lets go of the hold, and what it carries, altogether. */
const BLOW = 16
/** How far its hand must sink while it yields, metres. Held out by its hold alone, its weight
 *  three quarters let go of for a third of a second, it swings down some 0.05 to 0.1 m; its
 *  weight still carried, it stays level. */
const HANG = 0.03

test('an arm struck and yielding hangs: what its hold lets go of weighs again', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  // Its muscles off, its holds alone pose it: what keeps an arm out is its hold and the weight it
  // carries.
  ragdoll.strength = 0
  world.run(2)
  ragdoll.mode = 'active'
  world.run(40)
  const upper = ragdoll.part('upperArm', -1),
    lower = ragdoll.part('lowerArm', -1).index
  // The forearm's tip: the humanoid's hand.
  const level = tipOf(ragdoll, lower).y
  ragdoll.hit(centreOf(ragdoll, upper.index), { x: -upper.side * BLOW, y: 0, z: 0 })
  let sank = 0
  for (let f = 0; f < 30; f++) {
    world.run(1)
    sank = Math.max(sank, level - tipOf(ragdoll, lower).y)
  }
  assert.ok(sank > HANG, `struck, its hand sank ${sank.toFixed(3)} m, at least ${HANG}`)
})
