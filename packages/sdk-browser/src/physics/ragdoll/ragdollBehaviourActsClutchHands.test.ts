// Two hands laid on one point of its own body at once, and a hand laid there while it keeps its
// hands out of its body (`ragdollShot.cpp` reachWound, law 8's CLUTCH, law 9's AVOID): the right
// on the back of the left — the left's palm where a lone hand's lies, its arm's fold counted, the
// right's the two hands' radii further out from there —, the two hands no deeper in each other
// than contact leaves them; the right walked on out of a part of the body standing before that
// point — a head hung before its chest — where it is first asked, laid clear of it; a palm laid on
// the body clear of it by its own law, never moved off it by the avoidance. On the test humanoid
// with a person's joints and hands as long as the fixture's (`ragdollBehaviourClutch.fixture.ts`),
// or as wide. Lengths in metres; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import { n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import {
  armOf,
  assertClutched,
  assertLaid,
  chestFront,
  depthIn,
  onChest,
  outOf,
  palmTo,
  standing,
} from './ragdollBehaviourClutch.fixture.ts'

test('clutch on its chest with both hands: the right on the back of the left — the left’s palm where a lone hand’s lies, the right’s the two hands’ radii further out from it —, the two hands no deeper in each other than contact leaves them', async () => {
  const { world, ragdoll, held } = await standing()
  ragdoll.act('clutch')
  world.run(held)
  const [left, right] = [armOf(ragdoll, -1), armOf(ragdoll, 1)]
  const front = chestFront(ragdoll)
  const under = palmTo(ragdoll, -1, onChest(ragdoll, left.radius), front)
  const over = under.place.clone().addScaledVector(front, left.radius + right.radius)
  assertLaid(under)
  assertLaid(palmTo(ragdoll, 1, over, front))
  // How deep their capsules stand in each other, by their segments' nearest points: two hands
  // come from either side nearly opposite, where how near their lines come says nothing of them.
  const deep = depthIn(ragdoll, left.hand, right.hand)
  assert.ok(
    deep <= DEFAULT_PENETRATION_SLOP,
    `its hands ${n(deep, 4)} m in each other, ${DEFAULT_PENETRATION_SLOP} at most`,
  )
})

/** Hands as long as they are wide — balls a hand's radius (0.035 m) about the palm's middle
 *  (`withHands`) —: a palm laid clear of a part is the whole hand clear of it, whichever way its
 *  forearm comes in. */
const BALL_HANDS = 0.07
/** Its head made a ball R = 0.03 m in radius hung before its chest, straight out from its front's
 *  middle: about a point level with its chest's centre and 0.265 m before it — in the head's own
 *  frame, 0.15 m under its joint, the chest's bone 0.3 m long and its centre half way. The left
 *  palm, laid a hand's radius (r = 0.035) before the chest (0.13 m in radius), stands D = 0.1 m
 *  from that point, R + r ≤ D < R + 3r: its hand 0.035 m clear of the ball, where the right palm,
 *  asked the two hands' radii further out, stands 0.03 m from its centre, inside it grown by its
 *  own radius. Walked out of it along the way out, that palm lies 0.065 m before its centre,
 *  0.33 m before the chest's: 0.379 m from its right shoulder, farther than its arm folds
 *  (0.205 m), its wrist 0.356 m from it, within the 0.503 m its reach poses (`aim.farthest`, 0.95
 *  of its arm), its forearm 10 mm clear of the ball; laid where it was asked, 0.095 m from there.
 *  At rest its arms, out to its sides, and its trunk — its chest 0.105 m behind the ball — meet
 *  none of it. */
const HEAD = { center: [0, -0.15, -0.265], radius: 0.03, halfHeight: 0 }
const withHeadBefore = (asset: RagdollAsset): RagdollAsset => ({
  parts: asset.parts.map((part) => (part.role === 'head' ? { ...part, ...HEAD } : part)),
})

test('clutch on its chest with both hands, a part of its body standing out before it — its head a ball hung there — clear of the hand under, not of the one over: the hand over walked out of that part where it is first asked, laid clear of it where the law lays it; the hand under where a lone hand’s lies', async () => {
  const { world, ragdoll, held } = await standing(BALL_HANDS, withHeadBefore)
  ragdoll.act('clutch')
  world.run(held)
  const [left, right] = [armOf(ragdoll, -1), armOf(ragdoll, 1)]
  const front = chestFront(ragdoll)
  const head = rankOf(ragdoll, 'head')
  const [ball, grown] = [centreOf(ragdoll, head), HEAD.radius + right.radius]
  const under = palmTo(ragdoll, -1, onChest(ragdoll, left.radius), front)
  const asked = under.place.clone().addScaledVector(front, left.radius + right.radius)
  assert.ok(
    under.place.distanceTo(ball) >= HEAD.radius + left.radius,
    'staged: its left palm laid clear of its head',
  )
  assert.ok(asked.distanceTo(ball) < grown, 'staged: its right palm asked in its head')
  // Out of its head along the chest's front: the one part of its body that holds these points.
  const out = outOf(front, ball, grown)
  assertLaid(palmTo(ragdoll, 1, out(asked), front, out))
  const deep = depthIn(ragdoll, right.hand, head)
  assert.ok(
    deep <= DEFAULT_PENETRATION_SLOP,
    `its right hand ${n(deep, 4)} m in its head, ${DEFAULT_PENETRATION_SLOP} at most`,
  )
  assertLaid(under)
})

test('clutch on its chest while it keeps its hands out of its body: each palm where a lone hand’s lies — clear of the body by its own law, never moved off it again', async () => {
  for (const side of [-1, 1] as const) {
    const body = await standing()
    body.ragdoll.act('avoid')
    assertClutched(body, side)
  }
})
