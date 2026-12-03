// The aim at an end of its shoulder's twist (`ragdollAim.cpp` aimArm, withinShoulder;
// `ragdollReflexes.h` law 10): an arm the aim holds at an end of its shoulder's twist range, its
// posed twist past that end, stands there as its joint holds it — a hair past it, or short —; its
// posed twist coming back into the range by that end, its shoulder keeps that end: no step swings
// the arm onto the other. Realism: a person aiming who turns the torso slowly as far as the
// shoulder twists and back keeps the arm on the aim, the upper arm turning at the torso's pace,
// never flicked over and back in a frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import {
  angleOf,
  centreOf,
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
import { at, frames, jointOf, n, rankOf, wrap } from './ragdollBehaviourBody.fixture.ts'
import { FAR, settledAfter, SPEED, twistOf } from './ragdollBehaviourAim.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { AHEAD } from './ragdollBehaviourShotStance.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far the near shoulder's twist range is turned below a person's, rad: its lower end at
 *  −2.144, some 0.02 rad under the twist its arm is posed at aimed ahead (some −2.12, read on a
 *  trace: `ragdollBehaviourAimShoulder.test.ts` SHIFT). */
const SHIFT = -1.05
/** How far its clip turns its trunk about up, rad — half at its spine, half at its chest —: to its
 *  left and back, then to its right and back, a sine over `PERIOD` s, 0.2 rad in its first 4 s.
 *  Its posed twist turns some 0.35 rad a radian of it (−2.26 at 0.4 to its left, on that trace):
 *  some 0.07 rad each way, out of the range by its lower end and back in, on the one side or the
 *  other, slowly — some 5e-4 rad a step at most. */
const TURN = 0.2
const PERIOD = 16
/** The most its shoulder's twist may jump in a frame past the more of its twin's jump and its
 *  trunk's turn that frame, rad: what its aim's sweep turns an arm in a frame at its fastest
 *  (`aim.speed`). An aim brings an arm up to that pace over `aim.rise`, never in a frame, and turns
 *  it no faster: an arm twisted further in a frame, its point still and its trunk turning some
 *  1e-3 rad a frame at most, is flicked, not carried. */
const SMOOTH = SPEED * STEP

/** Its right shoulder's twist range: a person's turned `SHIFT`, an end near its posed twist
 *  (`'near'`), or the whole turn, which never stops its arm (`'whole'`, its twin). */
type Shoulder = 'near' | 'whole'

/** `asset` with a person's joints, its right shoulder's twist range `shoulder`'s. */
function withShoulder(shoulder: Shoulder) {
  return (asset: RagdollAsset): RagdollAsset => ({
    parts: personJoints(asset).parts.map((part) => {
      if (part.role !== 'upperArm' || part.side < 0) return part
      const near = shoulder === 'near'
      const twistMin = near ? part.joint.twistMin + SHIFT : -Math.PI
      const twistMax = near ? part.joint.twistMax + SHIFT : Math.PI
      return { ...part, joint: { ...part.joint, twistMin, twistMax } }
    }),
  })
}

/** `ragdoll`'s trunk turned about up by `TURN` a sine over `PERIOD` s from the reader's frame
 *  `from`, none before, its spine and its chest each half of it, written on `model`'s bones as a
 *  clip writes them (`armsForward`). */
function turning(model: LoadedModel, ragdoll: Ragdoll, from: number) {
  const bones = (['spine', 'chest'] as const).map((role) =>
    model.bone(ragdoll.asset.parts[rankOf(ragdoll, role)].bone)!,
  )
  return (frame: number) => {
    const time = (frame - from) * STEP
    const share = time < 0 ? 0 : Math.sin((2 * Math.PI * time) / PERIOD)
    for (const bone of bones) bone.quaternion.setFromAxisAngle(UP, (share * TURN) / bones.length)
  }
}

/** A frame's reads: its chest's turn about up from its rest front, its aiming shoulder's twist
 *  (`twistOf`), rad. */
interface Read {
  trunk: number
  twist: number
}

/**
 * The humanoid with a person's joints, its right shoulder's twist range `shoulder`'s
 * (`withShoulder`), and no hands, standing on its balance (`standingBody`), its right arm aiming at
 * a point `FAR` ahead of its eyes; once the arm is there (`settledAfter` its sweep), its trunk
 * turned by its clip (`turning`) over `PERIOD` s: frame by frame, its reads (`Read`); its
 * shoulder's lower end, rad. One run a process each.
 */
const aimedTurning = once(async (shoulder: Shoulder) => {
  const { ragdoll, model, run } = await standingBody({ asset: withShoulder(shoulder) })
  const [upper, lower] = [rankOf(ragdoll, 'upperArm', 1), rankOf(ragdoll, 'lowerArm', 1)]
  const chest = rankOf(ragdoll, 'chest')
  const point = centreOf(ragdoll, rankOf(ragdoll, 'head')).addScaledVector(AHEAD, FAR)
  const shoulderAt = jointOf(ragdoll, upper)
  const there = settledAfter(
    angleOf(minus(tipOf(ragdoll, lower), shoulderAt), minus(point, shoulderAt)),
  )
  const clip = turning(model, ragdoll, run.frame + there)
  ragdoll.aim(point, 1)
  run.run(there, undefined, clip)
  const reads: Read[] = []
  const read = () => {
    const trunk = turnAbout(AHEAD, wayOf(ragdoll, chest, FRONT), UP)
    reads.push({ trunk, twist: twistOf(ragdoll, upper) })
  }
  run.run(frames(PERIOD), read, clip)
  return { reads, end: ragdoll.asset.parts[upper].joint.twistMin }
})

/** How far `key` of `reads` turns from frame `f - 1` to frame `f`, rad, the shorter way. */
const jump = (reads: readonly Read[], f: number, key: keyof Read) =>
  Math.abs(wrap(reads[f][key] - reads[f - 1][key]))

// Its trunk turned slowly, the twist its arm is posed at leaves the near shoulder's range by its
// lower end and comes back in by it: held at that end, a hair past it or short, its arm stays there
// till its posed twist is back in, then follows it — no frame twists it further than its twin's,
// whose shoulder never stops it, or than its trunk turns, past what an aim sweeps an arm.
test("its posed twist out by its shoulder's end and back, slowly: never flicked over", async () => {
  const [near, twin] = [await aimedTurning('near'), await aimedTurning('whole')]
  const past = (f: number) => {
    const carried = Math.max(jump(twin.reads, f, 'twist'), jump(near.reads, f, 'trunk'))
    return jump(near.reads, f, 'twist') - carried
  }
  let worst = 1
  for (let f = 2; f < near.reads.length; f++) if (past(f) > past(worst)) worst = f
  const told =
    `frame ${worst} of its turn (${at(worst)}): its shoulder's twist jumped ` +
    `${n(jump(near.reads, worst, 'twist'), 4)} rad, its twin's ` +
    `${n(jump(twin.reads, worst, 'twist'), 4)}, its trunk turned ` +
    `${n(jump(near.reads, worst, 'trunk'), 4)}: ${n(past(worst), 4)} past them, ` +
    `${n(SMOOTH, 4)} at most (its twist ${n(near.reads[worst].twist)}, its posed twist as ` +
    `its twin holds it ${n(twin.reads[worst].twist)}, its end ${n(near.end)})`
  assert.ok(past(worst) <= SMOOTH, told)
})
