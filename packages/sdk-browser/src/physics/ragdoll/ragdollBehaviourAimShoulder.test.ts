// The aim within the shoulder (`ragdollAim.cpp` aimArm, withinShoulder; `ragdollReflexes.h` law
// 10): an arm with no hand points its forearm along its aim, its tip on the line from the eyes to
// the point, its elbow swung about the line from its shoulder to its wrist as far as its shoulder
// twists its upper arm — a hold its shoulder can take, which no turn of the trunk under the arm
// sends to the other end of its twist. Realism: a person pointing holds the end of the forearm on
// the line of sight; turning the torso as they aim, the arm keeps the aim, the elbow on its side —
// never rolled over to the other side by the shoulder.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import {
  angleOf,
  centreOf,
  dot,
  FRONT,
  minus,
  once,
  STEP,
  tipOf,
  turnAbout,
  UP,
  wayOf,
} from './ragdollBehaviour.fixture.ts'
import { DEG, deg, frames, jointOf, n, rankOf, wrap } from './ragdollBehaviourBody.fixture.ts'
import { FAR, settledAfter } from './ragdollBehaviourAim.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

const AHEAD = new Vector3(FRONT[0], FRONT[1], FRONT[2])
/** How far off the point the line from its eyes through its forearm's tip may stand once the arm
 *  is there, rad: a bare hand's (`ragdollBehaviourAim.test.ts`). */
const ON_AIM = 3 * DEG
/** How far its clip turns its trunk about up, to its left, rad — half at its spine, half at its
 *  chest, each within its joint's twist —; the seconds it takes to, and those it holds it there. */
const TURN = 0.4
const TURNING = 1
const HELD = 1
/** The least turn of its chest past the unturned twin's for the reads to mean anything, rad; how
 *  much further off the point its eye line may stand than the twin's, rad
 *  (`ragdollBehaviourShotStance.test.ts`). */
const TURN_LEAST = 0.15
const AIM_KEPT = 0.05

/**
 * Part `k`'s twist on its parent as its joint reads it (`ragdollShared.h` twistOf), rad: its turn
 * on its parent from the middle of its swing cone — the part at rest turned by
 * `R(planeAxis, planeCentre) · R(n, normalCentre)`, `n = twistAxis × planeAxis` (`RagdollJoint`) —
 * split into a swing off that middle and a turn about its twist axis: that turn, within a half
 * turn either way. The T-posed humanoid's bones stand unturned at rest.
 */
function twistOf(ragdoll: Ragdoll, k: number) {
  const { joint, parent } = ragdoll.asset.parts[k]
  const axis = new Vector3().fromArray(joint.twistAxis),
    plane = new Vector3().fromArray(joint.planeAxis)
  const normal = axis.clone().cross(plane)
  const middle = new Quaternion()
    .setFromAxisAngle(plane, joint.planeCentre ?? 0)
    .multiply(new Quaternion().setFromAxisAngle(normal, joint.normalCentre ?? 0))
  const turn = middle
    .invert()
    .multiply(ragdoll.parts[parent].quaternion.clone().invert())
    .multiply(ragdoll.parts[k].quaternion)
  return wrap(2 * Math.atan2(dot(turn, axis), turn.w))
}

/** `ragdoll`'s trunk turned about up by `turn`, rad, its spine and its chest each a share of it,
 *  written on `model`'s bones as a clip writes them (`armsForward`): from the reader's frame
 *  `from` over `TURNING` s, held there after. */
function twisting(model: LoadedModel, ragdoll: Ragdoll, turn: number, from: number) {
  const bones = (['spine', 'chest'] as const).map((role) =>
    model.bone(ragdoll.asset.parts[rankOf(ragdoll, role)].bone)!,
  )
  return (frame: number) => {
    const share = saturate(((frame - from) * STEP) / TURNING)
    for (const bone of bones) bone.quaternion.setFromAxisAngle(UP, (share * turn) / bones.length)
  }
}

/** A frame's reads: the angle at its eyes from the point to its forearm's tip, its chest's turn
 *  about up from its rest front, its aiming shoulder's twist (`twistOf`). */
interface Read {
  eye: number
  trunk: number
  twist: number
}

/**
 * The humanoid with a person's joints and no hands standing on its balance (`standingBody`), its
 * right arm aiming at a point `FAR` ahead of its eyes; once the arm is there (`settledAfter` its
 * sweep), its trunk turned `turn` by its clip over `TURNING` s and held so `HELD` s: frame by
 * frame from then, its reads (`Read`); its shoulder's twist range, rad. One run a process each.
 */
const aimedTwisting = once(async (turn: number) => {
  const { ragdoll, model, run } = await standingBody()
  const [head, chest] = [rankOf(ragdoll, 'head'), rankOf(ragdoll, 'chest')]
  const [upper, lower] = [rankOf(ragdoll, 'upperArm', 1), rankOf(ragdoll, 'lowerArm', 1)]
  const point = centreOf(ragdoll, head).addScaledVector(AHEAD, FAR)
  const shoulder = jointOf(ragdoll, upper)
  const there = settledAfter(
    angleOf(minus(tipOf(ragdoll, lower), shoulder), minus(point, shoulder)),
  )
  const clip = twisting(model, ragdoll, turn, run.frame + there)
  ragdoll.aim(point, 1)
  run.run(there, undefined, clip)
  const reads: Read[] = []
  const read = () => {
    const eye = centreOf(ragdoll, head)
    reads.push({
      eye: angleOf(minus(tipOf(ragdoll, lower), eye), minus(point, eye)),
      trunk: turnAbout(AHEAD, wayOf(ragdoll, chest, FRONT), UP),
      twist: twistOf(ragdoll, upper),
    })
  }
  run.run(frames(TURNING + HELD), read, clip)
  const { twistMin, twistMax } = ragdoll.asset.parts[upper].joint
  return { reads, range: twistMax - twistMin }
})

test('aimed with no hand: the tip of its forearm on its eye line within 3°', async () => {
  const { reads } = await aimedTwisting(0)
  const off = maxOf(reads.map((r) => r.eye))
  assert.ok(
    off <= ON_AIM,
    `its eye line through its forearm's tip ${deg(off)} off the point, ${deg(ON_AIM)} at most`,
  )
})

test('turning its trunk as it aims: the aim kept, its shoulder never twisted over', async () => {
  const [turned, still] = [await aimedTwisting(TURN), await aimedTwisting(0)]
  const twin = still.reads
  const trunk = maxOf(turned.reads.map((r, f) => wrap(r.trunk - twin[f].trunk)))
  assert.ok(trunk >= TURN_LEAST, `its clip turned its chest ${n(trunk)} rad past the twin's`)
  const told = `(its chest turned ${n(trunk)} rad at most)`
  const aim = maxOf(turned.reads.map((r, f) => r.eye - twin[f].eye))
  assert.ok(
    aim <= AIM_KEPT,
    `its eye line ${n(aim)} rad further off the point than the twin's ${told}`,
  )
  // Rolled over to its range's other end: twisted past its middle from where the twin holds it.
  const half = turned.range / 2
  const twist = maxOf(turned.reads.map((r, f) => Math.abs(wrap(r.twist - twin[f].twist))))
  assert.ok(
    twist <= half,
    `its shoulder twisted ${n(twist)} rad from the twin's, ${n(half)} at most ${told}`,
  )
})
