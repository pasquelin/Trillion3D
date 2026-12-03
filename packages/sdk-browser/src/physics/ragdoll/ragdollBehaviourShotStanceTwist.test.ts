// A shot's turn over the planted legs (`ragdollShot.cpp` shotStep; `ragdollBalance.cpp` aimLeg,
// twistDown, withinKnee; `ragdollDrive.cpp` ledTarget; `ragdollReflexes.h` law 11): standing, a
// spin turns its stance about its pelvis over its planted feet, its arm kept on its aim; past what
// its hips twist, its thighs turn with the pelvis as far as its knees twist — a knee free to twist
// all the way round as far as it is turned —, its soles kept as they were planted; turned back no
// faster than a person turns, its legs' motors drive their joints at the pace its stance turns,
// its soles kept still. Realism: a person spun by a hit keeps aiming at what they aimed at, turns
// at the hips, then at the knees, over feet that keep their heading on the ground, and turns back
// over them to their way at a person's pace.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { once, personJoints, STEP } from './ragdollBehaviour.fixture.ts'
import { n, rankOf, tuned, wrap } from './ragdollBehaviourBody.fixture.ts'
import {
  AIM_KEPT,
  aimedShot,
  type Stance,
  type StanceFrame,
  TURN_LEAST,
  WATCHED,
} from './ragdollBehaviourShotStance.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

const REACTION = tuned('body.reaction')
/** From when past body.reaction its aim is read, s; how far a sole may turn about up past the
 *  twin's, rad; the fastest its pelvis turns, rad/s (a person turns on the spot at some 1.5); how
 *  far it may still be turned past the twin at the end, rad. */
const AIM_FROM = 0.3
const SOLE_KEPT = 0.05
const TURN_MOST = 2
const TURNED_BACK = 0.05

/** `asset` with a person's joints (`personJoints`), its knees free to twist all the way round —
 *  as a page's asset may hold them (`RAGDOLL_PART_BOUNDS`). */
const freeKnees = (asset: RagdollAsset): RagdollAsset => ({
  parts: personJoints(asset).parts.map((part) =>
    part.role === 'calf'
      ? { ...part, joint: { ...part.joint, twistMin: -Math.PI, twistMax: Math.PI } }
      : part,
  ),
})
/** On knees free to twist (`freeKnees`), aiming nothing, its arms out: the spin at its most, so
 *  that it turns past what its hips twist either way. */
const FREE = { asset: freeKnees, aims: false, tuning: { shot: { spinGain: 4, spinTime: 0.5 } } }

/** The runs here by name, each spun and not (`aimedShot`): the aimed shot, struck on its left upper
 *  arm; on knees free to twist (`FREE`), struck on its left upper arm or on its right. */
const RUNS: Record<'aimed' | 'left' | 'right', Stance> = {
  aimed: {},
  left: { ...FREE, struck: -1 },
  right: { ...FREE, struck: 1 },
}
/** One run a process each. */
const shot = once((spin: number, run: keyof typeof RUNS) => aimedShot(spin, RUNS[run]))

/** The least turn its hips twist either way from none, rad: their joints' twist ranges. */
function hipsTwist(ragdoll: Ragdoll) {
  const ends = ([-1, 1] as const).map((side) => {
    const { joint } = ragdoll.asset.parts[rankOf(ragdoll, 'thigh', side)]
    return Math.min(-joint.twistMin, joint.twistMax)
  })
  return minOf(ends)
}

/** The most the turns `of` a frame of `spun` read about up stand from its twin `still`'s, rad, over
 *  the frames `kept` keeps. */
function parted(
  spun: StanceFrame[],
  still: StanceFrame[],
  of: (frame: StanceFrame) => number[],
  kept: (f: number) => boolean = () => true,
) {
  const apart = (frame: StanceFrame, f: number) => {
    const twin = of(still[f])
    return of(frame).map((yaw, s) => Math.abs(wrap(yaw - twin[s])))
  }
  return maxOf(spun.flatMap((frame, f) => (kept(f) ? apart(frame, f) : [])))
}

/** The aimed run's spun twin's turn past the unspun one's, frame by frame: its most and the frame
 *  it peaks at — the last before it turns back —, its hips' twist, and how far a sole turned about
 *  up past the twin's at most over the frames `read` keeps. */
async function twins() {
  const [spun, still] = [await shot(1, 'aimed'), await shot(0, 'aimed')]
  const turned = spun.frames.map((frame, f) => Math.abs(wrap(frame.yaw - still.frames[f].yaw)))
  const turn = maxOf(turned)
  const parting = (read: (f: number) => boolean) =>
    parted(spun.frames, still.frames, (frame) => frame.soles, read)
  const hips = hipsTwist(spun.ragdoll)
  const told = `(turned ${n(turn)} rad at most, its hips twist ${n(hips)})`
  return { turned, turn, peak: turned.indexOf(turn), hips, parting, told }
}

test('standing, spun by a shot as it aims: its arm keeps its aim, its soles stay put, and it turns back no faster than a person turns', async () => {
  const [spun, still] = [(await shot(1, 'aimed')).frames, (await shot(0, 'aimed')).frames]
  // Its turn past the unspun twin: what the spin gives, the bullet's own push on both taken out.
  const turned = spun.map((frame, f) => wrap(frame.yaw - still[f].yaw))
  const past = turned.map(Math.abs)
  const turn = maxOf(past)
  assert.ok(turn >= TURN_LEAST, `the spin turned it ${n(turn)} rad past the unspun twin at most`)
  const told = `(turned ${n(turn)} rad at most)`
  const from = Math.round((REACTION + AIM_FROM) / STEP)
  const aim = maxOf(spun.slice(from).map((frame, f) => frame.eye - still[from + f].eye))
  assert.ok(
    aim <= AIM_KEPT,
    `its eye line ${n(aim)} rad further off the point than the twin's ${told}`,
  )
  const sole = parted(spun, still, (frame) => frame.soles)
  assert.ok(sole <= SOLE_KEPT, `a sole turned ${n(sole)} rad about up past the twin's ${told}`)
  const rates = turned.slice(1).map((yaw, f) => Math.abs(wrap(yaw - turned[f])) / STEP)
  const rate = maxOf(rates)
  assert.ok(rate <= TURN_MOST, `its pelvis turned at ${n(rate, 2)} rad/s at most ${told}`)
  const end = past[past.length - 1]
  assert.ok(end <= TURNED_BACK, `${WATCHED} s on, still turned ${n(end)} rad past the twin ${told}`)
})

test('standing, spun past what its hips twist: its planted soles keep their heading while it stands turned', async () => {
  const { turned, turn, peak, hips, parting, told } = await twins()
  assert.ok(turn > hips, `the spin turned it no further past the twin than its hips twist ${told}`)
  // Read while its pelvis stands turned past the twin's further than its hips twist, up to the
  // frame its turn peaks at: before it turns back.
  const sole = parting((f) => turned[f] > hips && f <= peak)
  assert.ok(sole <= SOLE_KEPT, `a sole turned ${n(sole)} rad about up past the twin's ${told}`)
})

test('standing, turned back from a spin past what its hips twist: its planted soles keep their heading as it turns back', async () => {
  const { turned, turn, peak, hips, parting, told } = await twins()
  assert.ok(turn > hips, `the spin turned it no further past the twin than its hips twist ${told}`)
  const end = turned[turned.length - 1]
  assert.ok(end < hips, `${WATCHED} s on, still turned ${n(end)} rad past the twin ${told}`)
  // Read from the frame after its turn peaks, as it turns back, to the end.
  const sole = parting((f) => f > peak)
  assert.ok(sole <= SOLE_KEPT, `turning back, a sole turned ${n(sole)} rad past the twin's ${told}`)
})

// Its knees free to twist, the turn its thighs take bounded by no end of their range: struck on
// either arm, each knee is turned once the way its twist rises and once the way it falls. Each
// read is its most over the frames: its thighs' most turn past the twin's against its pelvis's.
for (const run of ['left', 'right'] as const)
  test(`standing on knees free to twist, shot on its ${run} arm past what its hips twist: its planted soles keep their heading, its thighs' most turn past the twin's within its pelvis's`, async () => {
    const [spun, still] = [await shot(1, run), await shot(0, run)]
    const apart = (of: (frame: StanceFrame) => number[]) => parted(spun.frames, still.frames, of)
    const [turn, hips] = [apart((frame) => [frame.yaw]), hipsTwist(spun.ragdoll)]
    const told = `(turned ${n(turn)} rad at most, its hips twist ${n(hips)})`
    assert.ok(turn > hips, `the spin turned it no further past the twin than its hips ${told}`)
    const sole = apart((frame) => frame.soles)
    assert.ok(sole <= SOLE_KEPT, `a sole turned ${n(sole)} rad about up past the twin's ${told}`)
    const thigh = apart((frame) => frame.thighs)
    assert.ok(thigh <= turn, `a thigh turned ${n(thigh)} rad about up past the twin's ${told}`)
  })
