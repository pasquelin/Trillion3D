// A shot's turn over the planted legs (`ragdollBalance.cpp` aimLeg, twistDown; `ragdollDrive.cpp`
// ledTarget; `ragdollReflexes.h` law 11): standing, a spin turns its stance about its pelvis over
// its planted feet; past what its hips twist, its thighs turn with the pelvis as far as its knees
// twist, its soles kept as they were planted; turned back, its legs' motors drive their joints at
// the pace its stance turns, its soles kept still. Realism: a person spun by a hit turns at the
// hips, then at the knees, over feet that keep their heading on the ground, and turns back over
// them as they stand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import {
  centreOf,
  FRONT,
  once,
  shoot,
  STEP,
  tune,
  turnAbout,
  UP,
  wayOf,
} from './ragdollBehaviour.fixture.ts'
import { n, rankOf, wrap, yawOf } from './ragdollBehaviourBody.fixture.ts'
import { after, BULLET, shotBody } from './ragdollBehaviourShot.fixture.ts'
import { solesOf } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

const AHEAD = new Vector3(FRONT[0], FRONT[1], FRONT[2])
/** The aimed shot of `ragdollBehaviourShotStance.test.ts`: its right arm aiming `AIMED` s at a
 *  point `FAR` m ahead of its eyes, then shot from in front on its left upper arm with the spin's
 *  tuning `SPIN` — a turn of some 0.5 rad, past its hips' twist, turned back once given —,
 *  followed `WATCHED` s. */
const FAR = 5
const AIMED = 1.5
const SPIN = { spinGain: 3, spinTime: 0.5 }
const WATCHED = 3
/** How far a planted sole may turn about up past the unspun twin's, rad
 *  (`ragdollBehaviourShotStance.test.ts`). */
const SOLE_KEPT = 0.05

/** The least turn its hips twist either way from none, rad: their joints' twist ranges. */
function hipsTwist(ragdoll: Ragdoll) {
  const ends = ([-1, 1] as const).map((side) => {
    const { joint } = ragdoll.asset.parts[rankOf(ragdoll, 'thigh', side)]
    return Math.min(-joint.twistMin, joint.twistMax)
  })
  return minOf(ends)
}

/** Standing, its right arm aiming, then shot with `spin` (`SPIN`): frame by frame for `WATCHED` s
 *  its pelvis's yaw and its soles' yaws about up; and its hips' twist (`hipsTwist`). One run a
 *  process each. */
const spunStance = once(async (spin: number) => {
  const body = await shotBody()
  tune(body.world, body.id, { shot: SPIN })
  const { ragdoll } = body
  ragdoll.aim(centreOf(ragdoll, rankOf(ragdoll, 'head')).addScaledVector(AHEAD, FAR), 1)
  after(body, Math.round(AIMED / STEP))
  const struck = rankOf(ragdoll, 'upperArm', -1)
  const hit = centreOf(ragdoll, struck).addScaledVector(AHEAD, ragdoll.asset.parts[struck].radius)
  shoot(body.world, body.id, struck, { point: hit, impulse: [0, 0, BULLET] }, { spin })
  const soles = solesOf(ragdoll)
  const frames: { yaw: number; soles: number[] }[] = []
  after(body, Math.round(WATCHED / STEP), () => {
    const yaws = soles.map((k) => turnAbout(AHEAD, wayOf(ragdoll, k, FRONT), UP))
    frames.push({ yaw: yawOf(ragdoll), soles: yaws })
  })
  return { frames, hips: hipsTwist(ragdoll) }
})

/** The spun twin's turn past the unspun one's, frame by frame: its most and the frame it peaks at —
 *  the last before it turns back —, its hips' twist, and how far a sole turned about up past the
 *  twin's at most over the frames `read` keeps. */
async function twins() {
  const [spun, still] = [await spunStance(1), await spunStance(0)]
  const turned = spun.frames.map((frame, f) => Math.abs(wrap(frame.yaw - still.frames[f].yaw)))
  const turn = maxOf(turned)
  const parting = (read: (f: number) => boolean) =>
    maxOf(
      spun.frames.flatMap((frame, f) =>
        read(f) ? frame.soles.map((yaw, s) => Math.abs(wrap(yaw - still.frames[f].soles[s]))) : [],
      ),
    )
  const told = `(turned ${n(turn)} rad at most, its hips twist ${n(spun.hips)})`
  return { turned, turn, peak: turned.indexOf(turn), hips: spun.hips, parting, told }
}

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
