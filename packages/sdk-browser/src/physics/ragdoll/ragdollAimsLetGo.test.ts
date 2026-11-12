// A part the animation moves (blend 0 in `'active'`) goes onto the animation's target and stops
// there: when the reflexes' aims that moved it end — its head's guard over, its balance let go
// of —, and when the animation takes it from its drive.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** A light blow on the face, N·s: its arms rise to guard its head for some 0.8 s. */
const BLOW = 2
/** The shoulders' and elbows' cones, radians: the humanoid's 45° ones widened toward a person's
 *  reach, so the arm a guarded forearm hangs from can follow it there. */
const WIDE = 2.6
/** How far the animation is carried aside while its balance holds it (`+x`), metres, over how
 *  many frames. */
const ASIDE = 0.3
const CARRIED = 15
/** How far from the animation's target a part the animation moves may stand once no aim moves
 *  it, metres: a kinematic part reaches its target exactly. */
const ON = 0.005
/** How far it may move over the half second after, metres: it stands still. */
const STILL = 0.005

/** Where part `k`'s far end stands now: twice its capsule's centre along it, from its joint — a
 *  forearm's, the humanoid's hand. */
const tipOf = (ragdoll: Ragdoll, k: number) =>
  new Vector3(...ragdoll.asset.parts[k].center)
    .multiplyScalar(2)
    .applyQuaternion(ragdoll.parts[k].quaternion)
    .add(ragdoll.parts[k].position)

/** Asserts that the point `at()` reads stands on `target` and stays there over half a second of
 *  `world`; `what` names it. */
function standsOn(world: World, at: () => Vector3, target: Vector3, what: string) {
  const off = at().distanceTo(target),
    held = at()
  world.run(30)
  const moved = at().distanceTo(held)
  assert.ok(off < ON, `${what} stands ${off.toFixed(4)} m off its target, at most ${ON}`)
  assert.ok(moved < STILL, `${what} moved ${moved.toFixed(4)} m in 0.5 s, at most ${STILL}`)
}

test('its head guard over, a forearm the animation moves stands back on the animation, still', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.setAsset({
    parts: ragdoll.asset.parts.map((part) =>
      part.role === 'upperArm' || part.role === 'lowerArm'
        ? { ...part, joint: { ...part.joint, normalHalfCone: WIDE, planeHalfCone: WIDE } }
        : part,
    ),
  })
  // Its balance off: the guard is the only aim there is.
  ragdoll.reflexes = { balance: 0, protectHead: 1 }
  const arm = ragdoll.part('lowerArm', -1)
  arm.blend = 0
  world.run(2)
  ragdoll.mode = 'active'
  world.run(30)
  const animated = arm.position.clone()
  const head = ragdoll.part('head')
  const face = new Vector3(...ragdoll.asset.parts[head.index].center)
    .applyQuaternion(head.quaternion)
    .add(head.position)
    .add(new Vector3(0, 0, -0.1))
  ragdoll.hit(face, { x: 0, y: 0, z: BLOW })
  let guarded = 0
  // Through the guard and two thirds of a second past its end.
  for (let f = 0; f < 120; f++) {
    world.run(1)
    guarded = Math.max(guarded, arm.position.distanceTo(animated))
  }
  assert.ok(guarded > 0.1, `the guard took the forearm up (${guarded.toFixed(3)} m)`)
  standsOn(world, () => arm.position.clone(), animated, 'the guard over, the forearm')
})

test('its balance let go of, a head the animation moves stands back on the animation, still', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const head = ragdoll.part('head')
  head.blend = 0
  world.run(2)
  // Animated, its parts stand where the animation holds them.
  const placed = head.position.clone()
  ragdoll.mode = 'active'
  world.run(30)
  // The animation goes aside; the balance holds the body, its head aimed with it, over its feet.
  world.run(CARRIED, (f) => void (model.position.x = (ASIDE * (f + 1)) / CARRIED))
  world.run(30)
  const animated = placed.clone().add(new Vector3(ASIDE, 0, 0))
  const aimed = head.position.distanceTo(animated)
  assert.ok(aimed > 0.1, `balanced, its head was aimed off the animation (${aimed.toFixed(3)} m)`)
  ragdoll.reflexes = { balance: 0 }
  world.run(40)
  standsOn(world, () => head.position.clone(), animated, 'its balance off, the head')
})

test('taken by the animation where its drive let it hang, a forearm goes onto its target and stops', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  // Its balance off: no aim moves any part.
  ragdoll.reflexes = { balance: 0 }
  const arm = ragdoll.part('lowerArm', -1)
  world.run(2)
  // Animated, its parts stand where the animation holds them.
  const animated = tipOf(ragdoll, arm.index)
  ragdoll.mode = 'active'
  // Neither muscle nor hold: the forearm hangs from its elbow.
  arm.strength = 0
  world.run(60)
  const hung = tipOf(ragdoll, arm.index).distanceTo(animated)
  assert.ok(hung > 0.05, `let go of, its hand hung ${hung.toFixed(3)} m from its animated place`)
  arm.blend = 0
  world.run(40)
  standsOn(world, () => tipOf(ragdoll, arm.index), animated, 'taken by the animation, the hand')
})
