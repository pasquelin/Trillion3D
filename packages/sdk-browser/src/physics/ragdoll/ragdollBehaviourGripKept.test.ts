// A grip asked again (`ragdollTargets.cpp` setGrab, `ragdollReach.ts`): a page naming each frame a
// point within `grab.near` of where a hand grips a body — where the body carries it, or a few
// centimetres off — keeps the grip where it closed, its pull felt over the frames as one. Realism:
// a hand holding a box does not open and close again, nor slide along it, because it is asked for
// the box once more, and a grip too weak for what it holds opens however often it is asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { HUMANOID, tipOf } from './ragdollBehaviour.fixture.ts'
import { at, frames, n, placed, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { BOX, boxOnTable, GRIP_WAIT } from './ragdollGrip.fixture.ts'

/** The box's top's middle, in its frame. */
const HANDLE = new Vector3(0, BOX.side / 2, 0)
/** How far its tip may leave where it gripped, metres; a grip's strength the box's weight, some
 *  20 N, passes, newtons. */
const TIP_KEPT = 0.02
const WEAK = 10
/** How far aside of the handle a page asks on every other frame, metres: within `grab.near` of
 *  the grip — 3 cm on this body —, far past what a page's own rounding moves a point. */
const ASIDE = 0.7 * tuned('grab.near') * HUMANOID.arm

/** The humanoid standing, balance on, its right hand gripping the box's top, then the table taken
 *  away: its ragdoll, its reader (the box its first body read), the box, and whether it gripped. */
async function hanging() {
  const { world, ragdoll, run, table, box } = await boxOnTable()
  ragdoll.grab(placed(run.poses[0], HANDLE), { object: box, hands: 1 })
  run.until(() => run.has(S.gripping), GRIP_WAIT)
  world.scene.remove(table)
  world.touch()
  return { ragdoll, run, box, gripped: run.has(S.gripping) }
}

/** The handle, and `ASIDE` along the box's x from it, frame by frame. */
const aside = (frame: number) => new Vector3(frame % 2 ? ASIDE : 0, BOX.side / 2, 0)

test('its right hand gripping a 2 kg box, the table gone, grab asked each frame 3 cm about its grip: 1 s on it still grips, its tip within 2 cm of where it gripped', async () => {
  const { ragdoll, run, box, gripped } = await hanging()
  assert.ok(gripped, 'it never gripped the box')
  const lower = rankOf(ragdoll, 'lowerArm', 1)
  // Where its tip gripped, in the box's frame.
  const { position, quaternion } = run.poses[0]
  const grip = tipOf(ragdoll, lower).sub(position).applyQuaternion(quaternion.clone().invert())
  let off = 0
  run.run(frames(1), (frame) => {
    off = Math.max(off, tipOf(ragdoll, lower).distanceTo(placed(run.poses[0], grip)))
    ragdoll.grab(placed(run.poses[0], aside(frame)), { object: box, hands: 1 })
  })
  assert.ok(!run.fell.has(S.gripping), `its grip opened at ${at(run.fell.get(S.gripping))}`)
  assert.ok(off <= TIP_KEPT, `its tip left where it gripped by ${n(off)} m`)
})

test(`its right hand gripping a 2 kg box, the table gone, grab asked each frame 3 cm about its grip at ${WEAK} N: the box's weight opens it within 0.5 s`, async () => {
  const { ragdoll, run, box, gripped } = await hanging()
  assert.ok(gripped, 'it never gripped the box')
  const strength = WEAK
  run.run(frames(0.5), (frame) => {
    ragdoll.grab(placed(run.poses[0], aside(frame)), { object: box, hands: 1, strength })
  })
  // Kept, its grip feels the box's pull over a reaction time from frame to frame.
  assert.ok(run.fell.has(S.gripping), `a grip of ${WEAK} N held the 2 kg box 0.5 s`)
})
