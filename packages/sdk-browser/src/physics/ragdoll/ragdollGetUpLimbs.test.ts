// A get-up's limbs over the ground (`ragdollLimbs.ts`, `ragdollPose.ts` blendTargets): through the
// blend from where a body lay into its get-up clip, no limb's end nor its middle joint goes lower
// than the lower of where it lay and where its clip holds it — an arm the blend of its joints'
// turns, each on its shorter arc, sweeps down through the floor is swung round its shoulder over it
// instead, a knee it folds under its floor onto all fours swung onto it about its hip —; and the
// blend still leaves where it lay by millimetres in its first frame, carries no part farther in a
// step than its ease does, lands on its clip, and the body gets up and stands. And where its limbs
// lay goes with its model as its blend's pose does: its model let down, raised, carried level or
// turned about the upright after its blend's first frame, each part's target, read in its model's
// frame, stands where it does with its model still. The first and the last four on the page alone
// (no module), its pose put; the second on the committed module, felled by a shove.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import { STEP } from './ragdollBehaviour.fixture.ts'
import { moveModel } from './ragdollGetUp.ts'
import { turnParts } from './ragdollGetUp.fixture.ts'
import { madeOf, mm, nameOf } from './ragdollGetUpGround.fixture.ts'
import { felledOn, LONGEST } from './ragdollGetUpGroundRise.fixture.ts'
import {
  assertEased,
  assertLimbsOver,
  blendOf,
  jointIn,
  lyingClip,
  plainOf,
  risen,
  TOLERANCE,
  turnFrom,
} from './ragdollGetUpLimbs.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far a part may move in its blend's first frame, m: the ease's first step is a third of a
 *  percent of its way (`smoothstep` a thirtieth of the blend from its start), a few millimetres on
 *  the longest way here, the right forearm's; a part thrown, or the whole body put up at once,
 *  moves centimetres. And how far its last blended frame may stand off its clip, the same. */
const STEP_MOST = 0.01
/** How far its targets may stand off its clip once its blend is done: their 32-bit rounding. */
const ON_CLIP = 1e-6
/** How long it is watched once up, s. */
const STANDS = 2

/** The humanoid laid on its right side: a quarter turn about its right, which lays it on its back
 *  (`onItsBack`, `ragdollGetUp.fixture.ts`), then a quarter turn about the world's z that brings its
 *  right side down — its front toward +x, its head toward +z. */
const ON_ITS_SIDE = new Quaternion(0.5, -0.5, -0.5, 0.5)
/** A quarter turn about the world's z, back: its right arm, out at its side under it, turned behind
 *  its back along the floor. */
const BEHIND = new Quaternion(0, 0, -Math.SQRT1_2, Math.SQRT1_2)
/** How high its clip holds its pelvis over its own floor, m: its chest's radius, its chest's back on
 *  that floor. */
const HIPS = 0.13
/** The get-up clip: lying flat on its back, every bone at its rest — its arms out on the floor. */
const LYING = lyingClip('lyingOnItsBack', HIPS)

/** `ragdoll` laid on its right side, its right arm turned behind its back along the floor
 *  (`lyingActive`'s `lying`), its get-up clip `LYING` either side: on its back its clip holds that
 *  arm out at its right on the floor. Its trunk rolls a quarter turn onto its back and its shoulder
 *  turns a quarter turn the same way, each on its own arc: half way, that arm points straight down
 *  from its shoulder, its forearm's end half a metre under where it lay — its right leg, rolled with
 *  its pelvis, two centimetres under. */
function armBehind(ragdoll: Ragdoll) {
  turnParts(ragdoll.parts, ragdoll.parts[0].position.clone(), ON_ITS_SIDE)
  turnFrom(ragdoll, ragdoll.part('upperArm', 1), BEHIND)
  ragdoll.getUpClips = { faceUp: LYING, faceDown: LYING }
}

/** The part of `ragdoll` farthest between its frames in `a` and in `b`, and how far, m. */
function farthest(ragdoll: Ragdoll, a: Float32Array, b: Float32Array) {
  let most = { by: -Infinity, part: '' }
  for (let k = 0; k < ragdoll.parts.length; k++) {
    const o = k * PART_POSE_WORDS
    const by = Math.hypot(a[o] - b[o], a[o + 1] - b[o + 1], a[o + 2] - b[o + 2])
    if (by > most.by) most = { by, part: nameOf(ragdoll.parts[k]) }
  }
  return most
}

test('risen from its right side, its right arm behind its back, by a clip on its back with its arms out: through its blend no limb’s end goes under the lower of where it lay and where its clip holds it, nor its middle joint; its first frame moves no part a centimetre, no step carries one past its ease, its blend lands on its clip, and it gets up (no module)', () => {
  const { ragdoll, told, frame, made, lay } = risen(armBehind)
  assert.equal(ragdoll.mode, 'animated', `it rose by its clip (${told})`)
  const { blend, end } = blendOf(made, frame)
  assertLimbsOver(ragdoll, lay, blend)
  const first = farthest(ragdoll, lay, blend[0].targets)
  assert.ok(
    first.by <= STEP_MOST,
    `its ${first.part} moved ${mm(first.by)} mm in its blend's first frame`,
  )
  // Each part's joint, from where its bodies lay through each frame's targets to its clip's.
  const poses = [lay, ...blend.map(({ targets }) => targets), end.targets]
  assertEased(
    poses.map((frames) => ragdoll.parts.map((_, k) => jointIn(frames, k))),
    ragdoll.parts.map(nameOf),
  )
  const last = blend[blend.length - 1]
  const landing = farthest(ragdoll, last.clip, last.targets)
  assert.ok(
    landing.by <= STEP_MOST,
    `in its blend's last frame its ${landing.part} stood ${mm(landing.by)} mm off its clip`,
  )
  const off = farthest(ragdoll, end.clip, end.targets)
  assert.ok(
    off.by <= ON_CLIP,
    `its blend done, its ${off.part} stood ${mm(off.by)} mm off its clip`,
  )
  for (let f = 0; f < 120 && ragdoll.mode === 'animated'; f++) frame()
  assert.deepEqual([ragdoll.mode, told.at(-1)], ['active', 'gotUp'], `it got up (${told})`)
})

test('felled forward and risen by a clip that goes on from all fours onto its feet: through its blend no limb’s end goes under the lower of where it lay and where its clip holds it, nor its middle joint, and up, it stands', async () => {
  const { world, ragdoll, told, clips, lay } = await felledOn(false, { stands: true })
  assert.equal(ragdoll.mode, 'animated', `at rest after its fall, it rose by its clip (${told})`)
  const { blend } = blendOf(madeOf(world), () => world.run(1, clips))
  assertLimbsOver(ragdoll, lay, blend)
  for (let f = 0; f < LONGEST && ragdoll.mode === 'animated'; f++) world.run(1, clips)
  assert.ok(told.includes('gotUp'), `it got up (${told})`)
  let off = -1
  for (let f = 0; f < STANDS / STEP && off < 0; f++) {
    world.run(1, clips)
    if (!ragdoll.is('standing')) off = f
  }
  assert.equal(off, -1, `up, it was off its feet ${(off * STEP).toFixed(2)} s on (${told})`)
})

/** How far its model is let down or raised after its blend's first frame, m; how far it is carried
 *  level along x and along z each, m: a metre in all. */
const LIFT = 0.05
const CARRIED = Math.SQRT1_2
/** No turn; a quarter turn about up. */
const UNTURNED = [0, 0, 0, 1]
const QUARTER_UP = [0, Math.SQRT1_2, 0, Math.SQRT1_2]
/** How far a part's target read in its model's frame may stand from where it stands with its model
 *  still, m: their 32-bit rounding. Its body lies 2 m along z (`lyingActive`), its model carried a
 *  metre at most: each number under 4 m from the origin, rounded by half of 2⁻²² m, 0.12 µm; two
 *  runs' apart by twice that, a point by √3 times that, 0.41 µm. Its model's frame, read in 64-bit
 *  floats, adds nothing that shows. A micrometre: a floor carried 5 cm off moves a limb the rule
 *  swings by centimetres. */
const ROUNDED = 1e-6
/** How far its turn may stand from its turn with its model still, rad: a quaternion's numbers,
 *  under 1, are rounded by 2⁻²⁵ each, a turn by twice the length of the four's error, 0.12 µrad;
 *  two runs' apart by twice that. A microradian, read by `turnApart`. */
const TURNED = 1e-6

/** The angle between two turns, rad, read off the turn from the one to the other: its vector part's
 *  length against its scalar part. Near no turn an arc cosine of their product reads the 32-bit
 *  rounding of their numbers as its square root, a milliradian; this reads it as it is. */
function turnApart(a: Quaternion, b: Quaternion) {
  const r = a.clone().invert().multiply(b)
  return 2 * Math.atan2(Math.sqrt(r.x * r.x + r.y * r.y + r.z * r.z), Math.abs(r.w))
}

/** A part's target in its model's frame: its place and its turn, the model's taken off. */
interface InModel {
  p: Vector3
  q: Quaternion
}

/** Each part's target of `targets` (`PART_POSE_WORDS` a part) in `model`'s frame as it stands now:
 *  the model's place and turn taken off — metres, unscaled. */
function inModel(model: Object3D, targets: Float32Array): InModel[] {
  const { position, quaternion } = worldPoseOf(model)
  const at = new Vector3().fromArray(position),
    back = new Quaternion().fromArray(quaternion).invert()
  return Array.from({ length: targets.length / PART_POSE_WORDS }, (_, k) => ({
    p: jointIn(targets, k).sub(at).applyQuaternion(back),
    q: new Quaternion().fromArray(targets, k * PART_POSE_WORDS + 3).premultiply(back),
  }))
}

/** `armBehind` risen (no module), `move` done to its model after its blend's first frame: at each
 *  frame of its blend each part's target in its model's frame as it stood then (`inModel`), and
 *  how far the rule moved a part off the plain blend (`plainOf`). */
function carriedBlend(move: (model: Object3D) => void) {
  const { ragdoll, told, frame, made } = risen(armBehind)
  assert.equal(ragdoll.mode, 'animated', `it rose by its clip (${told})`)
  const blend: InModel[][] = [],
    ruled: number[] = []
  while (made.recovery.left > 0 && blend.length < LONGEST) {
    const targets = made.pose.targets.slice()
    blend.push(inModel(ragdoll.model, targets))
    ruled.push(farthest(ragdoll, targets, plainOf(made).plain).by)
    if (blend.length === 1) move(ragdoll.model)
    frame()
  }
  return { ragdoll, blend, ruled }
}

/** `carriedBlend` with its model left where its get-up set it: run once, read by each test. */
let still: ReturnType<typeof carriedBlend> | undefined

/** Asserts that `armBehind`, its model moved by `move` after its blend's first frame, holds at
 *  each frame of its blend each part's target, read in its model's frame, where it stands with its
 *  model still — within `ROUNDED` and `TURNED` —; and that with its model still the rule moved a
 *  part off the plain blend by more than `TOLERANCE` after that first frame: else a floor carried
 *  wrong would tell nothing. */
function assertCarried(move: (model: Object3D) => void) {
  const { ragdoll, blend: base, ruled } = (still ??= carriedBlend(() => {}))
  const after = maxOf(ruled.slice(1))
  assert.ok(
    after > TOLERANCE,
    `with its model still, the rule moved no part more than ${mm(after)} mm off the plain blend after its first frame: nothing to tell`,
  )
  const { blend } = carriedBlend(move)
  assert.equal(blend.length, base.length, 'its blend lasted as many frames with its model moved')
  let off = { by: -Infinity, part: '', at: 0 },
    turned = { by: -Infinity, part: '', at: 0 }
  for (let at = 0; at < blend.length; at++)
    for (let k = 0; k < ragdoll.parts.length; k++) {
      const part = nameOf(ragdoll.parts[k]),
        by = blend[at][k].p.distanceTo(base[at][k].p),
        turn = turnApart(blend[at][k].q, base[at][k].q)
      if (by > off.by) off = { by, part, at }
      if (turn > turned.by) turned = { by: turn, part, at }
    }
  assert.ok(
    off.by <= ROUNDED,
    `its ${off.part}'s target stood ${(off.by * 1e6).toFixed(3)} µm off where it stands with its model still, in its model's frame, ${off.at} frames into its blend`,
  )
  assert.ok(
    turned.by <= TURNED,
    `its ${turned.part}'s target was turned ${turned.by.toExponential(2)} rad off its turn with its model still, in its model's frame, ${turned.at} frames into its blend`,
  )
}

for (const [how, move] of [
  ['let down 5 cm', (model: Object3D) => moveModel(model, UNTURNED, 0, -LIFT, 0)],
  ['raised 5 cm', (model: Object3D) => moveModel(model, UNTURNED, 0, LIFT, 0)],
  ['carried 1 m level', (model: Object3D) => moveModel(model, UNTURNED, CARRIED, 0, CARRIED)],
  [
    'turned a quarter turn about the upright through its origin',
    (model: Object3D) => moveModel(model, QUARTER_UP, 0, 0, 0),
  ],
] as const)
  test(`risen from its right side, its right arm behind its back, its model ${how} after its blend’s first frame: at each frame of its blend each part’s target, read in its model’s frame, stands where it does with its model still, within a micrometre and a microradian — where its limbs lay goes with its model, as its blend’s pose does (no module)`, () => {
    assertCarried(move)
  })
