// A falling ragdoll tells it braced (`'braced'`) only with a hand down on what is under it: falling
// on a bench narrower than its shoulders, its hands reach the height its chest strikes beside the
// bench, in the air, and brace on nothing there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** The bench along its fall (`-z`, its front), metres: its half width — its shoulders stand 0.18
 *  m aside —, its top, and its near and far ends. Its near end lies past what a body going over a
 *  low wall casts for as its balance goes (0.56 m from the pelvis). */
const HALF = 0.06
const TOP = 0.7
const NEAR = -1
const FAR = -2.4
/** The shove that fells it forward, N·s (`ragdollBrace.test.ts`). */
const HARD = 180
/** How high a hand may stand over what is under it as it is told braced, metres: a frame of its
 *  fall, and its forearm's radius when it lies along what it touches. A hand at the height of the
 *  bench's top beside it stands some 0.5 m over the ground. */
const CLEARANCE = 0.2
/** How far past the bench's edges, and below its top, a hand still counts as on it, metres: its
 *  forearm's radius and a frame of its fall — the module reads the hand a step before the page. */
const EDGE = 0.07

/** Where each forearm's far end — the humanoid's hand — stands now. */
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

/** The height of what stands under the point `p`: the bench's top over it, else the ground's. */
const groundUnder = (p: Vector3) =>
  Math.abs(p.x) <= HALF + EDGE && p.z <= NEAR + EDGE && p.z >= FAR - EDGE && p.y >= TOP - EDGE
    ? TOP
    : 0

test('braced only with a hand down: falling onto a bench, hands in the air beside it brace not', async () => {
  const world = await ragdollWorld()
  const bench = new Mesh(box(2 * HALF, TOP, NEAR - FAR), new Material('meshStandard'))
  bench.position.set(0, TOP / 2, (NEAR + FAR) / 2)
  bench.physics = 'static'
  world.scene.add(bench)
  const { ragdoll } = world.place()
  ragdoll.reflexes = { getUp: 0 }
  let braced = false
  ragdoll.on('braced', () => void (braced = true))
  world.run(2)
  ragdoll.mode = 'active'
  world.run(20)
  shove(ragdoll, [0, 0, -1], HARD)
  let told = 0,
    highest = 0
  for (let f = 0; f < 150; f++) {
    world.run(1)
    if (!braced) continue
    braced = false
    told++
    const over = minOf(hands(ragdoll).map((hand) => hand.y - groundUnder(hand)))
    highest = Math.max(highest, over)
  }
  assert.ok(
    highest < CLEARANCE,
    `braced ${told} times, a hand ${highest.toFixed(3)} m over its ground, at most ${CLEARANCE}`,
  )
})
