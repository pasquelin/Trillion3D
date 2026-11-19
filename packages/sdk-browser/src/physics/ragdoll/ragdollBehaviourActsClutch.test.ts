// A hand laid on its own body (`ragdollShot.cpp` reachWound, `ragdollArms.h` palmOn, law 8's
// CLUTCH): its palm's middle — its hand's capsule's centre — where a ball of its radius, moved out
// from the point along the surface's way out, first stands clear of the body: a hand's radius
// before its chest where nothing else holds that point — the body's front made square to the
// chest's axis, upright or lying across the body, a ball's that front itself: never its top —,
// past a neighbour trunk part that holds it, pressed into neither; on the top of a part whose axis
// runs along the body's front, never walked out past its end; its forearm and hand one link from
// the elbow. And no arm asked to bend past its elbow's limit: a palm laid nearer its shoulder than
// the arm folds moved along the surface it is laid on out to the fold — and out of a trunk that
// stands out past that surface where the fold slides it, walked out again where it lies —, a free
// goal on its line from the shoulder (`ragdollArms.h` folded, `ragdollShot.cpp` layPalm).
// Measured on the test humanoid with a person's joints — its elbows bending from straight to
// 2.4 rad — and hands as long as the fixture's, then longer than its shoulder stands from its
// chest's front, as a real body's. Lengths in metres, angles in radians; its front -z, its right
// +x. Two hands laid at once: `ragdollBehaviourActsClutchHands.test.ts`; a shot's wound on a stump,
// on a part's axis, held by a hand torn off: `ragdollBehaviourActsClutchStump.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import type {
  RagdollAsset,
  RagdollPart,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  angleOf,
  centreOf,
  lineOf,
  made,
  tipOf,
  UP,
  WAYS,
  withPerson,
} from './ragdollBehaviour.fixture.ts'
import { SETTLE } from './ragdollBehaviourBodies.fixture.ts'
import { deg, frames, jointOf, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import {
  armOf,
  assertClutched,
  assertLaid,
  chestFront,
  depthIn,
  leaving,
  LONG_HAND,
  MUZZLE,
  ON_PALM,
  onChest,
  outOf,
  palmTo,
  spanAt,
  squareOf,
  standing,
  type Standing,
  withMuzzle,
} from './ragdollBehaviourClutch.fixture.ts'
import { flatGap } from './ragdollBehaviourStand.fixture.ts'

for (const [hands, length] of [
  ['its hands the fixture’s', undefined],
  ['its hands longer than its shoulder stands from its chest', LONG_HAND],
] as const)
  test(`clutch on its chest, ${hands}: each palm where the law lays it — a hand's radius before the chest, along it out to where the arm folds when nearer its shoulder —, its elbow bent no further than that asks`, async () => {
    for (const side of [-1, 1] as const) assertClutched(await standing(length), side)
  })

/** A trunk whose front is not its chest's, as a cooked body's can be: its spine a ball `TORSO` in
 *  radius about a point `TORSO_AT` above its bone — 0.08 m above its chest's centre —, which holds
 *  its chest's front point 0.153 m from its middle; the way out from that point leaves it, grown by
 *  a hand's radius, 0.091 m on, 0.056 m past a hand's radius before the chest. Its upper arms and
 *  its head overlap it at rest, so never meet it (`DisableParentChildCollisions`); a hand laid on
 *  it lies along it, its forearm 12 mm clear of it. */
const TORSO = 0.2
const TORSO_AT = 0.43
const withTorso = (asset: RagdollAsset): RagdollAsset => ({
  parts: asset.parts.map((part) =>
    part.role === 'spine'
      ? { ...part, center: [0, TORSO_AT, 0], radius: TORSO, halfHeight: 0 }
      : part,
  ),
})

/** The clutch on its chest of the hand on `side` of the body `standing` staged, held for its row's
 *  time: how its chest's centre moved, and the moment its arm's mass moved by — Σ m·Δc over its
 *  parts, kg·m. */
function clutchMoves({ world, ragdoll, held }: Standing, side: -1 | 1) {
  const arm = armOf(ragdoll, side)
  const ranks = [rankOf(ragdoll, 'chest'), arm.upper, arm.lower, arm.hand]
  const before = ranks.map((k) => centreOf(ragdoll, k))
  ragdoll.act('clutch', { side })
  world.run(held)
  const moved = ranks.map((k, i) => centreOf(ragdoll, k).sub(before[i]))
  const moment = new Vector3()
  for (let i = 1; i < ranks.length; i++)
    moment.addScaledVector(moved[i], ragdoll.asset.parts[ranks[i]].mass)
  return { chest: moved[0], moment }
}

test('clutch on its chest, its trunk’s front a neighbour’s that holds its chest’s front: its palm laid on that neighbour, clear of it, its trunk pushed no more than where nothing holds that point', async () => {
  const side = 1
  const torso = await standing(undefined, withTorso)
  const [pressed, free] = [clutchMoves(torso, side), clutchMoves(await standing(), side)]
  const { ragdoll } = torso
  const arm = armOf(ragdoll, side)
  const front = chestFront(ragdoll)
  const point = onChest(ragdoll, 0)
  const spine = centreOf(ragdoll, rankOf(ragdoll, 'spine'))
  assertLaid(palmTo(ragdoll, side, leaving(point, front, spine, TORSO + arm.radius), front))
  // Each body keeps its centre of mass over its feet (`ragdollBalance.cpp` centreStance): its arm's
  // mass moved one way, its trunk the other, by that moment over the mass it moves — no less than
  // its trunk's, head's and other arm's, its planted legs carrying less. Laid where the law lays
  // it, its hand presses on what bears it no deeper than `ON_PALM`, and its trunk, sprung against
  // it, gives a share of that depth.
  const legs = ['thigh', 'calf', 'foot']
  const limb = [arm.upper, arm.lower, arm.hand]
  const moving = ragdoll.asset.parts
    .filter((part, k) => !legs.includes(part.role) && !limb.includes(k))
    .reduce((sum, part) => sum + part.mass, 0)
  const most = ON_PALM + flatGap(pressed.moment, free.moment) / moving
  const pushed = flatGap(pressed.chest, free.chest)
  assert.ok(
    pushed <= most,
    `its chest moved ${n(pushed)} m apart from where nothing holds its front, ${n(most)} at most`,
  )
})

/** Its hands long, the same trunk tells the palm's two walks out of the body apart. Walked out of
 *  the ball first, as the law lays it, its right palm lies 0.221 m before its chest's axis, 0.289 m
 *  from its shoulder — farther than its arm folds (0.271 m): left where it is, already clear.
 *  Folded from a hand's radius before the chest instead — inside the ball, 0.249 m from its
 *  shoulder —, it would slide 0.028 m along the chest's front, to its left and down, then walk out
 *  of the ball from there: 0.028 m from the law's place, 3.4 times `ON_PALM`. Where the law lays
 *  it, its hand lies along the ball, 2 mm in it at the most — within the slop —, its forearm 42 mm
 *  clear of it. */
test('clutch on its chest, its hands long, its trunk’s front a neighbour’s that holds its chest’s front: its palm walked out of that neighbour before its arm’s fold, never folded from inside it', async () => {
  const side = 1
  const { world, ragdoll, held } = await standing(LONG_HAND, withTorso)
  ragdoll.act('clutch', { side })
  world.run(held)
  const arm = armOf(ragdoll, side)
  const front = chestFront(ragdoll)
  const [ball, grown] = [centreOf(ragdoll, rankOf(ragdoll, 'spine')), TORSO + arm.radius]
  // Out of the ball along the chest's front: the one part of its body that holds these points.
  const out = outOf(front, ball, grown)
  const laid = onChest(ragdoll, arm.radius)
  const law = palmTo(ragdoll, side, out(laid), front, out)
  // The law's place and the one folded from inside the ball each pass palms within `ON_PALM` of
  // it: apart by more than twice that, no palm passes both.
  const apart = law.place.distanceTo(palmTo(ragdoll, side, laid, front, out).place)
  assert.ok(
    apart > 2 * ON_PALM,
    `staged: the two places ${n(apart)} m apart, more than ${n(2 * ON_PALM)}`,
  )
  assertLaid(law)
})

/** A trunk standing out under its chest where a long hand's fold slides its palm: its chest 0.08 m
 *  in radius — its right palm laid 0.115 m before its axis, 0.219 m from its shoulder, nearer than
 *  its arm folds (0.271 m): the fold slides it 0.058 m along the chest's front, across its middle
 *  and down, to x −0.056 m, 1.484 m up —; its spine a ball 0.23 m in radius about a point 0.12 m to
 *  its left, 0.1 m above its bone and 0.115 m before it, a belly on the side the palm slides to: it
 *  stands 12 mm clear of the palm where it is laid and holds it 22 mm deep where it slides, and the
 *  way out along the chest's front leaves it 0.106 m on, where the hand lies along the ball — no
 *  more than 0.2 mm in it — and its forearm 30 mm clear of it. */
const BELLY: Partial<Record<string, Partial<RagdollPart>>> = {
  chest: { radius: 0.08 },
  spine: { center: [-0.12, 0.1, -0.115], radius: 0.23, halfHeight: 0 },
}
const withBelly = (asset: RagdollAsset): RagdollAsset => ({
  parts: asset.parts.map((part) => ({ ...part, ...BELLY[part.role] })),
})

test('clutch on its chest, its hands long, a trunk standing out under it where its arm’s fold slides the palm: the palm walked out of that trunk again where the fold leaves it, where the law lays it — its hand no deeper in it than contact leaves', async () => {
  const side = 1
  const { world, ragdoll, held } = await standing(LONG_HAND, withBelly)
  ragdoll.act('clutch', { side })
  world.run(held)
  const arm = armOf(ragdoll, side)
  const front = chestFront(ragdoll)
  const spine = rankOf(ragdoll, 'spine')
  const [ball, grown] = [centreOf(ragdoll, spine), ragdoll.asset.parts[spine].radius + arm.radius]
  const laid = onChest(ragdoll, arm.radius)
  assert.ok(laid.distanceTo(ball) >= grown, 'staged: its palm laid clear of its belly')
  const out = (slid: Vector3) => {
    assert.ok(slid.distanceTo(ball) < grown, 'staged: its palm slid into its belly by the fold')
    return leaving(slid, front, ball, grown)
  }
  assertLaid(palmTo(ragdoll, side, laid, front, out))
  const deep = depthIn(ragdoll, arm.hand, spine)
  assert.ok(
    deep <= DEFAULT_PENETRATION_SLOP,
    `its hand ${n(deep, 4)} m in its belly, ${DEFAULT_PENETRATION_SLOP} at most`,
  )
})

/** How far the humanoid's chest, laid along its right, is turned about its up toward its front,
 *  rad: its axis square to the body's up, all but square to its front — two cosines near none, as
 *  a cooked body's chest, pelvis and head lying across it leave them to rounding; the front's the
 *  larger here, as rounding made it on one. */
const ACROSS = 0.05
const ACROSS_TURN = new Quaternion()
  .setFromUnitVectors(UP, new Vector3(Math.cos(ACROSS), 0, -Math.sin(ACROSS)))
  .toArray()
/** The humanoid's chest turned to lie across its body (`ACROSS`), its centre, radius and length
 *  its own — or, `ball`, its half height none: a ball, which has no axis. */
function acrossChest(ball: boolean) {
  return (asset: RagdollAsset): RagdollAsset => ({
    parts: asset.parts.map((part) =>
      part.role === 'chest'
        ? { ...part, rotation: ACROSS_TURN, halfHeight: ball ? 0 : part.halfHeight }
        : part,
    ),
  })
}

for (const [chest, ball] of [
  ['a capsule lying across the body', false],
  ['a ball', true],
] as const)
  test(`clutch on its chest, ${chest}: its palm laid a hand's radius before the chest's front — the body's front made square to its axis, that front itself for a ball —, never on its top`, async () => {
    assertClutched(await standing(undefined, acrossChest(ball)), 1)
  })

/** How near a pose the module hands back stands to the one it asked, m and rad, read on parts the
 *  animation moves — kinematic, each moved onto its aim (`ragdollAimsLetGo.test.ts`) —: single
 *  floats through the module's turns and the pose words. */
const ROUND = 1e-4
const ROUND_TURN = 1e-3

test('clutch on a part whose axis runs along the body’s front — a head lying forward, as a muzzle —: its palm laid on the part’s top, the body’s up at rest made square to that axis and turned with the part, never walked out past its end', async () => {
  const { world, ragdoll, held } = await standing(undefined, withMuzzle)
  // Its head and its right arm moved by the animation, each onto its aim: its palm where the law
  // lays it on the head as it is aimed, to the module's floats.
  for (const role of ['upperArm', 'lowerArm', 'hand'] as const) ragdoll.part(role, 1).blend = 0
  ragdoll.part('head').blend = 0
  const head = rankOf(ragdoll, 'head')
  ragdoll.act('clutch', { part: head, side: 1 })
  world.run(held)
  const { hand, radius } = armOf(ragdoll, 1)
  const top = centreOf(ragdoll, head).addScaledVector(
    squareOf(ragdoll, head, WAYS.up),
    MUZZLE.radius + radius,
  )
  const off = centreOf(ragdoll, hand).distanceTo(top)
  assert.ok(off <= ROUND, `its right palm ${n(off, 4)} m from its head's top, ${ROUND} at most`)
})

/** A point for a guard to raise its hands toward: 0.1 m before its right shoulder and 0.05 m under
 *  it (the humanoid's right shoulder stands at x 0.18 m, 1.55 m up). Its right wrist is held beside
 *  its head toward that point (`ragdollBrace.cpp` guardOf), about 0.12 m from that shoulder:
 *  nearer than its arm folds. */
const NEAR_SHOULDER = { x: 0.18, y: 1.5, z: -0.1 }

test('guarding a point nearer its shoulder than its arm folds: its wrist held no nearer than it folds — its elbow bent as far as its joint lets it, no further', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(SETTLE)
  const arm = armOf(ragdoll, 1)
  for (const role of ['upperArm', 'lowerArm'] as const) ragdoll.part(role, 1).blend = 0
  ragdoll.act('guard', { at: NEAR_SHOULDER })
  let least = Infinity
  let most = 0
  for (let k = 0; k < frames(1.5); k++) {
    world.run(1)
    least = Math.min(least, tipOf(ragdoll, arm.lower).distanceTo(jointOf(ragdoll, arm.upper)))
    most = Math.max(most, angleOf(lineOf(ragdoll, arm.upper), lineOf(ragdoll, arm.lower)))
  }
  const fold = spanAt(arm.a, arm.b, arm.limit)
  const told = `its wrist ${n(least, 4)} m at the nearest from its shoulder, its elbow ${deg(most)} at the most; its fold ${n(fold, 4)} m at its joint's ${deg(arm.limit)}`
  assert.ok(most <= arm.limit + ROUND_TURN, told)
  assert.ok(Math.abs(least - fold) <= ROUND, told)
})
