// What the body holds is no part of the scene its reflexes cast through (`ragdollScene.h`
// NotTheRig, `ragdollWall.cpp` meetWall, `ragdollEdge.cpp`): a box jointed to its hands is no wall
// to go over, no ground and no edge; a floor jointed to a foot holds it and is not carried: it is
// ground still. Realism: a person carrying a crate before the hips who trips does not vault their
// own crate, and standing with it never teeters on it; the same crate fixed in their way is a wall
// they go over; a shackled ankle stands on the floor it is shackled to.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  FRONT,
  made,
  personJoints,
  STEP,
  tipOf,
  withHands,
} from './ragdollBehaviour.fixture.ts'
import { armsForward, at, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import { shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Upper arms 20° forward of straight down, forearms 20° below level: the hands before the hips,
 *  some 0.38 m under the shoulders and 0.42 m ahead of them. */
const LOW_UPPER = [0, -0.94, -0.342]
const LOW_LOWER = [0, -0.342, -0.94]
/** The box between the hands, held by its top's sides: 0.4 m tall and 0.2 m deep, 10 kg, its
 *  middle `BOX_HANGS` under the hands', some 0.67 to 1.07 m up. Its near face stands across the
 *  way the body falls under its pelvis's centre — where a wall's casts go — and its top under
 *  its centre of mass's, where the cast for a wall's top comes down from: those casts would meet
 *  a wall. */
const BOX_HEIGHT = 0.4
const BOX_DEPTH = 0.2
const BOX_MASS = 10
const BOX_HANGS = 0.3
/** Frames the arms take to their pose; seconds it stands holding the box; the shove, N·s, that
 *  loses its balance forward (`ragdollBalance.test.ts`), and the seconds run after it. */
const SETTLE = 60
const HOLD = 3
const PUSH = 180
const FALL = 2
/** How far ahead of where it is held the fixed box stands, m: clear of the hands, and within a
 *  wall's reach of the pelvis as that shove loses its balance at once. */
const LEAD = 0.1

/** Between the hands' middles now, and the gap between their inner faces, m. */
function betweenHands(ragdoll: Ragdoll, hands: readonly number[]) {
  const [l, r] = hands.map((k) =>
    ragdoll.parts[k].position.clone().add(tipOf(ragdoll, k)).multiplyScalar(0.5),
  )
  const radius = ragdoll.asset.parts[hands[0]].radius
  return { middle: l.clone().add(r).multiplyScalar(0.5), gap: l.distanceTo(r) - 2 * radius }
}

/**
 * The humanoid with hands standing, its arms held low before its hips, and a box: welded to both
 * hands, hung between them (`held`), else fixed in the air where the held one stands, `LEAD`
 * further on. Standing `HOLD` s, then shoved forward: its status's rises.
 */
async function withBox(held: boolean) {
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, 0, 0], {
    asset: (a) => withHands(personJoints(a)),
  })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const animate = armsForward(model, LOW_UPPER, LOW_LOWER)
  const run = reader(world, id)
  run.run(SETTLE, undefined, animate)
  const hands = [rankOf(ragdoll, 'hand', -1), rankOf(ragdoll, 'hand', 1)]
  const { middle, gap } = betweenHands(ragdoll, hands)
  middle.y -= BOX_HANGS
  if (held) {
    const box = block(world, [gap, BOX_HEIGHT, BOX_DEPTH], middle.toArray(), BOX_MASS)
    for (const k of hands) world.wanted.add(joint.fixed(ragdoll.part(k), box, { collide: false }))
  } else {
    const ahead = middle.clone().addScaledVector({ x: FRONT[0], y: FRONT[1], z: FRONT[2] }, LEAD)
    block(world, [gap, BOX_HEIGHT, BOX_DEPTH], ahead.toArray())
  }
  world.touch()
  run.run(Math.round(HOLD / STEP), undefined, animate)
  const standing = { teetered: run.rose.get(S.teetering), fell: run.rose.get(S.fallen) }
  shove(ragdoll, FRONT, PUSH)
  run.run(Math.round(FALL / STEP), undefined, animate)
  const told = `box ${n(gap)} m wide at height ${n(middle.y)}, ${n(-middle.z)} m ahead; lost ${at(run.rose.get(S.lost))}, over a wall ${at(run.rose.get(S.overWall))}, teetering ${at(run.rose.get(S.teetering))}`
  return { run, standing, told }
}

test('a box held before its hips is no ground nor edge: standing with it 3 s, it never teeters', async () => {
  const { standing, told } = await withBox(true)
  assert.equal(standing.fell, undefined, `it stood holding the box: ${told}`)
  assert.equal(standing.teetered, undefined, `no teeter on the box it holds: ${told}`)
})

test('its balance lost forward, the box it holds is no wall to go over; the same box fixed in its way is', async () => {
  const held = await withBox(true)
  assert.ok(held.run.rose.has(S.lost), `its balance went: ${held.told}`)
  assert.ok(!held.run.rose.has(S.overWall), `no way over the box it holds: ${held.told}`)
  assert.ok(!held.run.rose.has(S.teetering), `no edge on the box it holds: ${held.told}`)
  // The proof that the box stands where a wall's casts meet one: fixed there, it is one.
  const fixed = await withBox(false)
  assert.ok(
    fixed.run.rose.has(S.overWall),
    `the box fixed in its way is a wall it goes over: ${fixed.told}`,
  )
})

/** The floor's height, m: a static slab whose top is past what a sole's casts for ground reach
 *  under it (four of its radii, 0.2 m) from the ground below; seconds it stands with its left
 *  ankle jointed to the slab. Were the slab passed over as what it carries, no sole would stand on
 *  anything, and its balance would go within 0.15 s. */
const FLOOR = 0.5
const PINNED = 1.5

test('its ankle jointed to the floor it stands on, that floor is still its ground: it stands', async () => {
  const world = await ragdollWorld()
  const floor = block(world, [3, FLOOR, 3], [0, FLOOR / 2, 0])
  const { ragdoll, id } = made(world, [0, FLOOR, 0], { asset: personJoints })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(SETTLE)
  world.wanted.add(joint.fixed(ragdoll.part(rankOf(ragdoll, 'calf', -1)), floor))
  world.touch()
  run.run(Math.round(PINNED / STEP))
  const told = `lost ${at(run.rose.get(S.lost))}, fell ${at(run.rose.get(S.fallen))} after ${SETTLE} frames standing`
  assert.ok(!run.rose.has(S.lost) && !run.rose.has(S.fallen), `it stood pinned: ${told}`)
})
