// A snap's twitch on a falling body whose arms its brace poses (`ragdollShot.cpp` poseSnap,
// `ragdollArms.h` wristFrom): the brace poses a loose arm afresh each step from the animation's pose
// of it on its chest, and the twitch comes on top of that pose. Realism: a struck arm jerks and
// comes back — its muscles bring it back to its own twist —; it never winds up, turn upon turn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { at, n, rankOf, tuned, twitchOf } from './ragdollBehaviourBody.fixture.ts'
import { after, BULLET, fire, shotBody } from './ragdollBehaviourShot.fixture.ts'

/** The right upper arm's front, in its bone's frame, and a bullet from in front. */
const ARM_FRONT = [0.14, 0, -0.05]
const FROM_FRONT = [0, 0, BULLET]
/** Its fall's reflexes: the brace alone poses its arms. */
const BRACED = { brace: 1, protectHead: 0, windmill: 0 }
const SNAP_ANGLE = tuned('shot.snapAngle', 0.2)
/** Frames followed: 0.6 s, twice the snap's span (`SNAP_OVER` 6 × shot.snapTime 0.05 s). */
const WATCHED = 36
/** The most the struck arm's turn on its chest may part from the bare shot's, in shot.snapAngle:
 *  the twitch peaks at one and a motor's critically damped spring follows its target with little
 *  overshoot, the twins' braces reaching from chests the snap turned apart — while a twitch kept in
 *  the pose and added to again each step sums its pulses, 0.2·x·e^(1−x) over the snap's 18 steps,
 *  to some eight. */
const TWITCH_MOST = 2

test("snap, falling with its arms braced: the struck arm twitches and comes back, never winding up — its turn on its chest within twice shot.snapAngle of the bare shot's", async () => {
  const [shot, bare] = [
    await shotBody({ aloft: true, reflexes: BRACED }),
    await shotBody({ aloft: true, reflexes: BRACED }),
  ]
  const arm = rankOf(shot.ragdoll, 'upperArm', 1)
  fire(shot, arm, ARM_FRONT, FROM_FRONT, { snap: 1 })
  fire(bare, arm, ARM_FRONT, FROM_FRONT, {})
  const turns: number[] = []
  for (let f = 0; f < WATCHED; f++) {
    after(shot, 1)
    after(bare, 1)
    turns.push(twitchOf(shot.ragdoll, bare.ragdoll, arm).length())
  }
  const most = maxOf(turns)
  assert.ok(
    most <= TWITCH_MOST * SNAP_ANGLE,
    `its turn on its chest parted from the bare shot's by ${n(most)} rad at ${at(turns.indexOf(most) + 1)}, ${n(TWITCH_MOST * SNAP_ANGLE)} at most`,
  )
})
