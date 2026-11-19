// A get-up's arm swept straight down under its shoulder (`ragdollLimbs.ts`, `ragdollPose.ts`
// blendTargets): laid on its back, its right arm straight, turned about its spine from one side of
// straight down to the other — half way it points straight down, its hand half its length under
// its floor, where the blend tells nothing of which way it goes —, its elbow is swung onto its own
// floor about its shoulder, which sets the hand of that straight arm on its own: the arm is turned
// whole, level round its shoulder toward its head, away from its body's centre — never folded —,
// and no joint of it leaps as the blend's arm passes upright. And no limb's end stands over the
// higher of its floor and where the plain blend draws it. On the page alone (no module).
import test from 'node:test'
import assert from 'node:assert/strict'
import { microns, mm } from './ragdollGetUpGround.fixture.ts'
import {
  armSwept,
  assertEased,
  assertLimbsOver,
  blendOf,
  drawnOf,
  endPoint,
  jointIn,
  overHigherOf,
  risen,
  TOLERANCE,
  type Drawn,
} from './ragdollGetUpLimbs.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** `armSwept` risen: its ragdoll, what it told, whether it rose, where its bodies lay, its blend —
 *  at each frame a `Drawn` —, and the frame it ended in. */
function sweptBlend() {
  const { ragdoll, told, frame, made, lay } = risen(armSwept)
  const rose = ragdoll.mode === 'animated'
  const { blend, end } = blendOf(made, frame, drawnOf)
  return { ragdoll, told, rose, lay, blend, end }
}

/** `sweptBlend` run once, read by each test. */
let swept: ReturnType<typeof sweptBlend> | undefined

/** How deep over `blend` the plain blend sends `ragdoll`'s right hand under the lower of where it
 *  lay (in `lay`) and where its clip holds it, m, and its arm's length: from its shoulder to its
 *  hand where it lay. */
function plainDepth(ragdoll: Ragdoll, lay: Float32Array, blend: readonly Drawn[]) {
  const [upper, fore] = [ragdoll.part('upperArm', 1).index, ragdoll.part('lowerArm', 1).index]
  let deepest = -Infinity
  for (const { clip, plain } of blend) {
    const floor = Math.min(endPoint(ragdoll, lay, fore).y, endPoint(ragdoll, clip, fore).y)
    deepest = Math.max(deepest, floor - endPoint(ragdoll, plain, fore).y)
  }
  return { deepest, arm: endPoint(ragdoll, lay, fore).distanceTo(jointIn(lay, upper)) }
}

/** How far apart two lengths read off its targets may stand and be one, m: the 32-bit floats they
 *  travel in round a point 2 m from the origin by a quarter of a micrometre, a length read off two
 *  points by a micrometre at most; ten micrometres. An elbow folded by a hundredth of a radian
 *  moves its hand 2.5 mm off its upper arm's line. */
const ROUNDED = 1e-5

/** `ragdoll`'s right arm in `frames`: its elbow joint; its reach, from its shoulder joint to its
 *  hand's end, m; its elbow's bend, the angle between its upper arm and its forearm, rad; and that
 *  forearm's length, m. */
function armIn(ragdoll: Ragdoll, frames: Float32Array) {
  const fore = ragdoll.part('lowerArm', 1).index
  const shoulder = jointIn(frames, ragdoll.part('upperArm', 1).index),
    elbow = jointIn(frames, fore),
    hand = endPoint(ragdoll, frames, fore)
  const upper = elbow.clone().sub(shoulder),
    lower = hand.clone().sub(elbow)
  const bend = Math.atan2(upper.clone().cross(lower).length(), upper.dot(lower))
  return { elbow, reach: hand.distanceTo(shoulder), bend, fore: lower.length() }
}

/** Asserts that on each frame of `blend` the rule moved `ragdoll`'s right arm on — its elbow off
 *  where the plain blend draws it by more than `ROUNDED` — that arm stands as the plain blend draws
 *  it, turned whole about its shoulder: its reach as long and its elbow as bent — its hand as far
 *  off its upper arm's line — within `ROUNDED`; and that the rule moved it on some frame. */
function assertTurnedWhole(ragdoll: Ragdoll, blend: readonly Drawn[]) {
  let turned = 0
  blend.forEach(({ targets, plain }, at) => {
    const [got, drawn] = [armIn(ragdoll, targets), armIn(ragdoll, plain)]
    if (got.elbow.distanceTo(drawn.elbow) <= ROUNDED) return
    turned++
    const reach = Math.abs(got.reach - drawn.reach),
      off = Math.abs(got.bend - drawn.bend) * got.fore
    assert.ok(
      reach <= ROUNDED,
      `${at} frames into its blend its right hand stood ${microns(reach)} µm nearer or farther from its shoulder than the plain blend drew it: that arm was folded`,
    )
    assert.ok(
      off <= ROUNDED,
      `${at} frames into its blend its right elbow was bent ${(got.bend - drawn.bend).toExponential(2)} rad off the plain blend's bend, its hand ${microns(off)} µm off its line: that arm was folded`,
    )
  })
  assert.ok(turned > 0, 'the rule moved its right arm on no frame of its blend')
}

// Its floors are those of one straight arm 30° under level from its shoulder, where it lay and
// where its clip holds it: its elbow swung onto its own floor about its shoulder sets its hand on
// its, and the rule turns that arm whole — its end's swing moves nothing (`assertTurnedWhole`).
// Turned level round its shoulder from across under its chest, toward its head — away from its
// body's centre, 0.36 m footward and 0.19 m in of that shoulder —, out to its right, half a turn,
// its hand 0.46 m from the upright through its shoulder: its way, 1.44 m, the longest of that arm.
// Its bound on a step, `EASED` (3) times its even share of that way. That turn is quickest where
// its elbow's own level way, shrinking as the blend's arm nears straight down, and the push cancel
// across its spine, 13° before that arm is straight down: 2.6 radians a radian of the blend's
// turn, against 1.5 over the sweep. The ease's step there, 1.47 times its even share, carries its
// hand some 2.5 times its even share of that way: under 3. A body's centre straight across its
// spine from that shoulder would leave the push nothing to take it round by: it would leap there.
test('risen from its back, its right arm straight and swung down across under its chest, by a clip that holds it out at its right as far from straight down: through its blend — that arm straight down half way, its hand half its length under its floor — no limb’s end goes under the lower of where it lay and where its clip holds it, nor its middle joint; that arm is turned whole round its shoulder, its reach and its elbow’s bend the plain blend’s, and no step carries its shoulder, its elbow or its hand past three times its even share of the longest way one takes (no module)', () => {
  const { ragdoll, told, rose, lay, blend, end } = (swept ??= sweptBlend())
  assert.ok(rose, `it rose by its clip (${told})`)
  // The hard way on purpose: the plain blend sends its hand a third of its arm's length under.
  const { deepest, arm } = plainDepth(ragdoll, lay, blend)
  assert.ok(
    deepest > arm / 3,
    `the plain blend sent its right hand ${mm(deepest)} mm under its floor, its arm ${mm(arm)} mm long: not the hard way`,
  )
  assertLimbsOver(ragdoll, lay, blend)
  assertTurnedWhole(ragdoll, blend)
  // Its upper arm's joint, its forearm's and its forearm's far tip, from where its bodies lay
  // through each frame's targets to its clip's.
  const [upper, fore] = [ragdoll.part('upperArm', 1).index, ragdoll.part('lowerArm', 1).index]
  const poses = [lay, ...blend.map(({ targets }) => targets), end.targets]
  assertEased(
    poses.map((frames) => [
      jointIn(frames, upper),
      jointIn(frames, fore),
      endPoint(ragdoll, frames, fore),
    ]),
    ['right shoulder', 'right elbow', 'right hand'],
  )
})

test('risen from its back, its right arm swung down across under its chest: through its blend no limb’s end stands over the higher of its floor — the blend, at the share its frame drew, of the heights where it lay and where its clip holds it — and where the plain blend draws it: one sent under its floor is set on it, never thrown over it (no module)', () => {
  const { ragdoll, told, rose, lay, blend } = (swept ??= sweptBlend())
  assert.ok(rose && blend.length > 1, `it rose by its clip and blended (${told})`)
  const { by, part, at } = overHigherOf(ragdoll, lay, blend)
  assert.ok(
    by <= TOLERANCE,
    `its ${part}'s end stood ${mm(by)} mm over the higher of its floor and where the plain blend drew it, ${at} frames into its blend`,
  )
})
