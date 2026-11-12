// A limb that yields to a hit lets go of its weight as of its hold: struck, an arm the balance held
// out hangs while it yields, it does not float where the hit left it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The blow along the left arm, into its shoulder, N·s: no swing of its own, a yield of some 0.78
 *  of its upper arm and forearm (10.3 kg as the module evens them; full at 2 m/s), never a whole
 *  one — that lets go of the hold, and what it carries, altogether. */
const BLOW = 16
/** How far its hand must sink while it yields, metres. Held out by its hold alone, its weight
 *  three quarters let go of for a third of a second, it swings down some 0.05 to 0.1 m; its
 *  weight still carried, it stays level. */
const HANG = 0.03

/** Where part `k`'s far end stands now: twice its capsule's centre along it, from its joint — a
 *  forearm's, the humanoid's hand. */
const tipOf = (ragdoll: Ragdoll, k: number) =>
  new Vector3(...ragdoll.asset.parts[k].center)
    .multiplyScalar(2)
    .applyQuaternion(ragdoll.parts[k].quaternion)
    .add(ragdoll.parts[k].position)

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
  const level = tipOf(ragdoll, lower).y
  const middle = new Vector3(...ragdoll.asset.parts[upper.index].center)
    .applyQuaternion(upper.quaternion)
    .add(upper.position)
  ragdoll.hit(middle, { x: -upper.side * BLOW, y: 0, z: 0 })
  let sank = 0
  for (let f = 0; f < 30; f++) {
    world.run(1)
    sank = Math.max(sank, level - tipOf(ragdoll, lower).y)
  }
  assert.ok(sank > HANG, `struck, its hand sank ${sank.toFixed(3)} m, at least ${HANG}`)
})
