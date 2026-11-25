// The aim within the shoulder (`ragdollAim.cpp` aimArm, withinShoulder; `ragdollReflexes.h` law
// 10): an arm with no hand points its forearm along its aim, its tip on the line from the eyes to
// the point, its elbow swung about the line from its shoulder to its wrist — a weapon its forearm
// holds, about its aim — as far as its shoulder twists its upper arm, onto the end of that twist
// the arm's own turns toward on its way there: a hold its shoulder can take, which no turn of the
// trunk under the arm sends to the other end of its twist. Realism: a person pointing holds the end
// of the forearm on the line of sight, a weapon strapped to the forearm on its target; turning the
// torso as they aim, the arm keeps the aim, the elbow on its side — never rolled over to the other
// side by the shoulder.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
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
  personJoints,
  STEP,
  tipOf,
  turnAbout,
  UP,
  wayOf,
} from './ragdollBehaviour.fixture.ts'
import { DEG, deg, frames, jointOf, n, rankOf, wrap } from './ragdollBehaviourBody.fixture.ts'
import { armed, FAR, muzzleOff, PISTOL, settledAfter } from './ragdollBehaviourAim.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { AHEAD, AIM_KEPT, TURN_LEAST } from './ragdollBehaviourShotStance.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far off the point the line from its eyes through its forearm's tip may stand once the arm
 *  is there, rad: a bare hand's (`ragdollBehaviourAim.test.ts`); a weapon's line of fire too. */
const ON_AIM = 3 * DEG
/** How far its clip turns its trunk about up, to its left, rad — half at its spine, half at its
 *  chest, each within its joint's twist —, and as far as those twists let it — 0.35 of the 0.4
 *  each takes —; the seconds it takes to, and those it holds it there. */
const TURN = 0.4
const TURN_FAR = 0.7
const TURNING = 1
const HELD = 1
/** How far the far shoulder's twist range is turned past a person's, rad: the middle of the arc
 *  past its ends half a turn from its own (−2.22 rad), between the twist its arm is posed at aimed
 *  ahead (some −2.12) and its trunk turned `TURN_FAR` (past −2.26, read at 0.4 on a trace): an
 *  end read from the posed twist alone goes over to the other as the trunk turns. */
const SHIFT = 0.62
/** How far from its eyes the point a weapon its forearm holds aims at stands, m: its line of fire,
 *  along its forearm a hand's breadth beside the way from its shoulder (`aimedWrist`), passes it
 *  within a degree. */
const ARMED_FAR = 20

/** Its right shoulder's twist range, a person's or turned further (`farShoulder`); what its right
 *  forearm holds. */
type Shoulder = 'person' | 'far'
type Holds = 'nothing' | 'pistol'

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

/** `asset` with a person's joints, its right shoulder's twist range turned `SHIFT` further. */
const farShoulder = (asset: RagdollAsset): RagdollAsset => ({
  parts: personJoints(asset).parts.map((part) => {
    if (part.role !== 'upperArm' || part.side < 0) return part
    const [twistMin, twistMax] = [part.joint.twistMin + SHIFT, part.joint.twistMax + SHIFT]
    return { ...part, joint: { ...part.joint, twistMin, twistMax } }
  }),
})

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

/** A frame's reads: how far off the point its aim stands — the angle at its eyes from the point to
 *  its forearm's tip; a pistol its forearm holds, its line of fire's (`muzzleOff`) —, its chest's
 *  turn about up from its rest front, its aiming shoulder's twist (`twistOf`). */
interface Read {
  off: number
  trunk: number
  twist: number
}

/**
 * The humanoid with a person's joints — its right shoulder's twist range turned for `'far'`
 * (`farShoulder`) — and no hands standing on its balance (`standingBody`), its right forearm
 * holding a pistol for `'pistol'` (`armed`), its right arm aiming at a point ahead of its eyes,
 * `FAR` — `ARMED_FAR` with the pistol; once the arm is there (`settledAfter` its sweep), its trunk
 * turned `turn` by its clip over `TURNING` s and held so `HELD` s: frame by frame from then, its
 * reads (`Read`); its shoulder's twist range, rad. One run a process each.
 */
const aimedTwisting = once(async (turn: number, shoulder: Shoulder, holds: Holds) => {
  const meshes: Mesh[] = []
  const asset = shoulder === 'far' ? farShoulder : personJoints
  const { world, ragdoll, model, run } = await standingBody({ asset, meshes })
  const body = { world, ragdoll, run, meshes }
  const gun = holds === 'pistol' ? armed(body, 1, PISTOL, 'lowerArm') : -1
  const [head, chest] = [rankOf(ragdoll, 'head'), rankOf(ragdoll, 'chest')]
  const [upper, lower] = [rankOf(ragdoll, 'upperArm', 1), rankOf(ragdoll, 'lowerArm', 1)]
  const point = centreOf(ragdoll, head).addScaledVector(AHEAD, gun < 0 ? FAR : ARMED_FAR)
  const shoulderAt = jointOf(ragdoll, upper)
  const there = settledAfter(
    angleOf(minus(tipOf(ragdoll, lower), shoulderAt), minus(point, shoulderAt)),
  )
  const clip = twisting(model, ragdoll, turn, run.frame + there)
  ragdoll.aim(point, 1)
  run.run(there, undefined, clip)
  const reads: Read[] = []
  const read = () => {
    const eye = centreOf(ragdoll, head)
    const sight = angleOf(minus(tipOf(ragdoll, lower), eye), minus(point, eye))
    reads.push({
      off: gun < 0 ? sight : muzzleOff(run.poses[gun], PISTOL, point),
      trunk: turnAbout(AHEAD, wayOf(ragdoll, chest, FRONT), UP),
      twist: twistOf(ragdoll, upper),
    })
  }
  run.run(frames(TURNING + HELD), read, clip)
  const { twistMin, twistMax } = ragdoll.asset.parts[upper].joint
  return { reads, range: twistMax - twistMin }
})

/** A turned run's reads past its unturned twin's: its chest's most turn, its aim's most further
 *  off the point, its shoulder's most twist from the twin's — rolled over to its range's other
 *  end, it twists past half its range from where the twin holds it —, that half, all told. */
async function pastTwin(turn: number, shoulder: Shoulder, holds: Holds) {
  const [turned, still] = [
    await aimedTwisting(turn, shoulder, holds),
    await aimedTwisting(0, shoulder, holds),
  ]
  const twin = still.reads
  const trunk = maxOf(turned.reads.map((r, f) => wrap(r.trunk - twin[f].trunk)))
  const aim = maxOf(turned.reads.map((r, f) => r.off - twin[f].off))
  const twist = maxOf(turned.reads.map((r, f) => Math.abs(wrap(r.twist - twin[f].twist))))
  const half = turned.range / 2
  const told = `(chest ${n(trunk)}, aim ${n(aim)}, shoulder ${n(twist)} rad past the twin's)`
  return { trunk, aim, twist, half, told }
}

/** Asserts `past`: its chest turned `TURN_LEAST` past the twin's at least, its aim no further off
 *  than `AIM_KEPT` past the twin's, its shoulder twisted from the twin's half its range at most. */
function keptOver({ trunk, aim, twist, half, told }: Awaited<ReturnType<typeof pastTwin>>) {
  assert.ok(
    trunk >= TURN_LEAST,
    `its clip turned its chest ${n(trunk)} rad past the twin's ${told}`,
  )
  assert.ok(aim <= AIM_KEPT, `its aim ${n(aim)} rad further off the point than the twin's ${told}`)
  assert.ok(
    twist <= half,
    `its shoulder twisted ${n(twist)} rad from the twin's, ${n(half)} at most ${told}`,
  )
}

test('aimed with no hand: the tip of its forearm on its eye line within 3°', async () => {
  const { reads } = await aimedTwisting(0, 'person', 'nothing')
  const off = maxOf(reads.map((r) => r.off))
  assert.ok(
    off <= ON_AIM,
    `its eye line through its forearm's tip ${deg(off)} off the point, ${deg(ON_AIM)} at most`,
  )
})

test('turning its trunk as it aims: the aim kept, its shoulder never twisted over', async () => {
  keptOver(await pastTwin(TURN, 'person', 'nothing'))
})

// Its trunk turned, the twist its arm is posed at passes the middle of the arc beyond the far
// shoulder's range: the end its shoulder holds is still the one it took.
test("turning its trunk as far as it twists as it aims, its posed twist past the middle beyond its shoulder's range: the aim kept, its shoulder never twisted over", async () => {
  keptOver(await pastTwin(TURN_FAR, 'far', 'nothing'))
})

test('aimed with no hand, a pistol its forearm holds: its line of fire within 3° of the point', async () => {
  const { reads } = await aimedTwisting(0, 'person', 'pistol')
  const off = maxOf(reads.map((r) => r.off))
  assert.ok(off <= ON_AIM, `its line of fire ${deg(off)} off the point, ${deg(ON_AIM)} at most`)
})

// The same turn, a pistol its forearm holds: its arm swung about the aim (`withinShoulder`), the
// end its shoulder holds is still the one it took, the line of fire on its point as the twin's.
test("turning its trunk as far as it twists as it aims a pistol its forearm holds, its posed twist past the middle beyond its shoulder's range: the line of fire kept, its shoulder never twisted over", async () => {
  keptOver(await pastTwin(TURN_FAR, 'far', 'pistol'))
})
