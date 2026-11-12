// Bodies a joint keeps apart (`collide: false`; `joints.cpp` jointedApart, keptOff): the two pass
// through each other and nothing else, and a body jointed so to a ragdoll's part passes through
// every part of that ragdoll — Unreal's attached object, which ignores the whole body it hangs
// from. Realism: what a person holds against the chest is not pushed out of it, nor pushes the
// chest back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  centreOf,
  made,
  minus,
  personJoints,
  STEP,
  tipOf,
  withHands,
} from './ragdollBehaviour.fixture.ts'
import { AHEAD, armsForward, DOWN, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'

/** No ragdoll's id: a reader of bodies alone. */
const NO_RAGDOLL = -1
/** Two 0.3 m boxes on the ground, their centres 0.2 m apart: overlapping by 0.1 m. */
const SIDE = 0.3
const GAP = 0.2
/** A 0.1 m box dropped 0.3 m onto each, its centre this far off their middle: over that box's own
 *  part, clear of where the two overlap. */
const SMALL = 0.1
const DROP = 0.3
const OVER = 0.15
/** How far the overlapping boxes may part, and how far a dropped box may sink into the one it
 *  lands on, metres. */
const PARTED = 0.02
const SUNK = 0.02

test('two boxes jointed with collide false rest overlapping, never pushed apart; a box dropped on each lands on it', async () => {
  const world = await ragdollWorld()
  const [a, b] = ([-1, 1] as const).map((s) =>
    block(world, [SIDE, SIDE, SIDE], [(s * GAP) / 2, SIDE / 2, 0], 5),
  )
  const kept = joint.distance(a, b, {
    anchor: a.position.toArray(),
    anchorB: b.position.toArray(),
    limits: { min: 0, max: 1 },
    collide: false,
  })
  world.wanted.add(kept)
  world.touch()
  const dropped = ([-1, 1] as const).map((s) =>
    block(world, [SMALL, SMALL, SMALL], [s * OVER, SIDE + DROP, 0], 1),
  )
  const meshes: Mesh[] = [a, b, ...dropped]
  const run = reader(world, NO_RAGDOLL, meshes)
  run.run(Math.round(1 / STEP))
  const [pa, pb, pc, pd] = run.poses.map((pose) => pose.position)
  const apart = pa.distanceTo(pb)
  assert.ok(apart <= GAP + PARTED, `the jointed boxes ${n(apart)} m apart, ${GAP} at rest`)
  const top = SIDE + SMALL / 2 - SUNK
  for (const [name, p] of [
    ['first', pc],
    ['second', pd],
  ] as const)
    assert.ok(p.y >= top, `the box dropped on the ${name} at ${n(p.y)} m: through it`)
})

/** The box held: 10 kg, 0.3 m high, as wide as between the hands; `SHORT` deep, or reaching back
 *  `INTO` metres into the chest's front, both centred between the hands. */
const MASS = 10
const HEIGHT = 0.3
const SHORT = 0.2
const INTO = 0.05
/** The hands' radius (`withHands`); frames the arms take to their pose; seconds it holds. */
const HAND_RADIUS = 0.035
const SETTLE = 60
const HOLD = 2
/** How far the chest may stand from the short box's run, metres; and the hand, which the long
 *  box's own sway moves otherwise — its turn's inertia some eight times the short one's —: by half
 *  the overlap a push out of the chest would move it by. */
const SAME = 0.01
const HAND_SAME = INTO / 2

/** The humanoid with hands standing, balance on, its arms held before its chest, a 10 kg box
 *  welded to both hands with collide false — `long`, reaching back into its chest, else short —,
 *  `HOLD` s: its chest's centre, its right hand's tip in its chest's frame, and the box's depth. */
async function boxWelded(long: boolean) {
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, 0, 0], {
    asset: (a) => withHands(personJoints(a)),
  })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const animate = armsForward(model, DOWN, AHEAD)
  const run = reader(world, id)
  run.run(SETTLE, undefined, animate)
  const hands = [rankOf(ragdoll, 'hand', -1), rankOf(ragdoll, 'hand', 1)]
  const chest = rankOf(ragdoll, 'chest')
  const [l, r] = hands.map((k) =>
    ragdoll.parts[k].position.clone().add(tipOf(ragdoll, k)).multiplyScalar(0.5),
  )
  const middle = l.clone().add(r).multiplyScalar(0.5)
  // Its chest's front along its own (−z): its centre less its radius.
  const front = centreOf(ragdoll, chest).z - ragdoll.asset.parts[chest].radius
  const depth = long ? 2 * (front + INTO - middle.z) : SHORT
  const width = l.distanceTo(r) - 2 * HAND_RADIUS
  const box = block(world, [width, HEIGHT, depth], middle.toArray(), MASS)
  for (const k of hands) world.wanted.add(joint.fixed(ragdoll.part(k), box, { collide: false }))
  world.touch()
  run.run(Math.round(HOLD / STEP), undefined, animate)
  const at = ragdoll.parts[chest]
  const hand = minus(tipOf(ragdoll, hands[1]), at.position).applyQuaternion(
    at.quaternion.clone().invert(),
  )
  return { chest: centreOf(ragdoll, chest), hand, depth }
}

test('a 10 kg box welded to both hands, collide false, reaching 5 cm into the chest: it passes through it — chest within 1 cm of where a short box leaves it, hand within half the overlap', async () => {
  const long = await boxWelded(true)
  const short = await boxWelded(false)
  assert.ok(long.depth > SHORT, `the long box ${n(long.depth)} m deep`)
  const chest = long.chest.distanceTo(short.chest),
    hand = long.hand.distanceTo(short.hand)
  assert.ok(chest <= SAME, `its chest ${n(chest)} m from where the short box leaves it`)
  assert.ok(hand <= HAND_SAME, `its right hand ${n(hand)} m from where the short box leaves it`)
})
