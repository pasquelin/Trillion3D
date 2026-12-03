// A get-up by its clip let go of in its blend — a recovery asked, a mode set — (`ragdollGetUp.ts`,
// `ragdollMade.ts`, `ragdollLod.ts`): it rises by its blend no more from the ask, its targets the
// animation's at once whether the animation moves or not, a make before its next frame given back
// to the animation, and its level of detail measured from the bodies it shows until its next drive.
// No module: what the module is told is the commands its page wrote.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_GROUNDED,
  RAGDOLL_MODE,
  RAGDOLL_POSE_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { gap } from './ragdoll.fixture.ts'
import { lyingActive, onItsBack } from './ragdollGetUp.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { ofOp, taken, type Written } from './ragdollWords.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** Its get-up clips' length, s: a tenth of a second (`lyingActive`'s), on a mixer of its own, its
 *  model animated by nothing else — played, the clip leaves its last frame and nothing moves its
 *  animation. */
const CLIP = 0.1
/** The frames its blend has gone on for when it is let go of: a fifth of a second, its clip
 *  played, its blend (half a second, its tuning's default) not yet done. */
const LET_GO_AT = 12

/** The ways its page gives a get-up in its blend back to the plain animation. */
const GIVEN_BACK = [
  ['a recovery asked', (ragdoll: Ragdoll) => ragdoll.recover(0.2)],
  ["set 'animated'", (ragdoll: Ragdoll) => void (ragdoll.mode = 'animated')],
] as const

/** What the module holds once it took `written`, in order: the mode word its last drive sends, and
 *  the pose that drive finds — the last RAGDOLL_POSE before it, which it puts its kinematic bodies
 *  on as the plain animation takes them (`ragdoll.cpp` drive). */
function heldAfter(written: readonly Written[]) {
  const drive = written.findLastIndex(({ op }) => op === OP.ragdollDrive)
  const pose = written.slice(0, drive).findLast(({ op }) => op === OP.ragdollPose)!
  return { mode: written[drive].words[2], pose: pose.floats }
}

/** How far the RAGDOLL_POSE of floats `pose` sets a part of `ragdoll` from where it shows it, at
 *  most, m. */
const offShown = (ragdoll: Ragdoll, pose: Float32Array) =>
  maxOf(
    ragdoll.parts.map(({ position }, k) =>
      gap(position.elements, pose.subarray(RAGDOLL_POSE_WORDS + k * PART_POSE_WORDS)),
    ),
  )

test("given back to the animation in its get-up's blend — a recovery asked, or set 'animated' —, its clip played and its animation still, the module puts its bodies on its animation's pose, never on its blend's (no module)", () => {
  for (const [how, giveBack] of GIVEN_BACK) {
    const { page, ragdoll, frame } = lyingActive(CLIP, onItsBack)
    page.frame()
    assert.equal(ragdoll.mode, 'animated', `${how}: it rose`)
    for (let f = 0; f < LET_GO_AT; f++) frame()
    const blend = taken(page.writer)
    const grounded = (heldAfter(blend).mode & RAGDOLL_GROUNDED) !== 0
    assert.ok(grounded, `${how}: set on its ground through its blend`)
    giveBack(ragdoll)
    frame()
    const { mode, pose } = heldAfter(blend.concat(taken(page.writer)))
    assert.equal(mode, RAGDOLL_MODE.animated, `${how}: given back to the plain animation`)
    // Given back, it shows where its animation holds it.
    const blended = offShown(ragdoll, ofOp(blend, OP.ragdollPose).at(-1)!.floats)
    assert.ok(blended > 0.1, `${how}: its blend's pose ${blended.toFixed(3)} m off its animation's`)
    const off = offShown(ragdoll, pose)
    assert.ok(off < 1e-5, `${how}: its bodies put ${off.toFixed(3)} m off its animation's pose`)
  }
})

test("given back to the animation in its get-up's blend, then made again (setAsset) before a frame: its make sets it on no ground, its one drive the plain animation's (no module)", () => {
  for (const [how, giveBack] of GIVEN_BACK) {
    const { page, ragdoll, asset, frame } = lyingActive(CLIP)
    page.frame()
    assert.equal(ragdoll.mode, 'animated', `${how}: it rose`)
    frame()
    taken(page.writer)
    giveBack(ragdoll)
    ragdoll.setAsset(asset)
    frame()
    const written = taken(page.writer)
    assert.equal(ofOp(written, OP.ragdoll).length, 1, `${how}: made again`)
    const drives = ofOp(written, OP.ragdollDrive).map(({ words }) => words[2])
    assert.deepEqual(drives, [RAGDOLL_MODE.animated], `${how}: the drives its frame wrote`)
  }
})

/** How far over its body's pelvis the eye stands, m. */
const EYE_OVER = 3

test("set 'active' in its get-up's blend, the level of detail measures it from its bodies set on their ground, never from where its animation stands (no module)", () => {
  // Made on its animation, standing: its pelvis's height over its model's origin.
  let standing = 0
  const { page, ragdoll, model, frame } = lyingActive(CLIP, (body) => {
    standing = body.parts[0].position.y - body.model.position.y
    onItsBack(body)
  })
  page.frame()
  frame()
  assert.equal(ragdoll.mode, 'animated', 'it rose')
  // Its model set over its body on the ground it lies on, unturned about up: its animation's
  // pelvis stands straight over its body's.
  const pelvis = ragdoll.parts[0].position.clone()
  const over = model.position.y + standing - pelvis.y
  assert.ok(over > 0.5, `its animation's pelvis ${over.toFixed(3)} m over its body's`)
  // The eye straight over its body's pelvis, seeing halfway down to its animation's.
  page.view.eye = [pelvis.x, pelvis.y + EYE_OVER, pelvis.z]
  page.view.reach = EYE_OVER - over / 2
  ragdoll.mode = 'active'
  frame()
  assert.ok(ragdoll.demoted, 'its bodies beyond what the eye sees, it is let go of')
})
