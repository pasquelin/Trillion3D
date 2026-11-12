// A shot's spin and the animation taking the body back (`ragdollReflexes.cpp` resetReflexes,
// `ragdollBalance.cpp` stanceTurn): standing, a spin turns its stance and turns it back once given,
// while the shot lasts; taken back by the animation midway and let go again, it stands anew on the
// animation's heading, its shot over — no turn left from it, which no shot would ever give back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { centreOf, FRONT, shoot, STEP, tune } from './ragdollBehaviour.fixture.ts'
import { n, rankOf, wrap, yawOf } from './ragdollBehaviourBody.fixture.ts'
import { after, BULLET, shotBody } from './ragdollBehaviourShot.fixture.ts'

const AHEAD = new Vector3(FRONT[0], FRONT[1], FRONT[2])
/** The spin's tuning of `ragdollBehaviourShotStance.test.ts` — a turn of some 0.3 to 0.6 rad, given
 *  over 2 s, turned back after —; the seconds it spins before the animation takes it back, nearly
 *  all of that turn given; the frames it stays on the animation; the seconds it stands active again. */
const SPIN = { spinGain: 3, spinTime: 0.5 }
const SPUN = 1.5
const HELD = 10
const STOOD = 2
/** The least turn the spin must give past the unspun twin for the read to mean anything, rad; how
 *  far it may still stand turned past the twin once let go again, rad. */
const TURN_LEAST = 0.15
const TURNED_BACK = 0.05

/** Standing, shot from in front on its left upper arm with `spin`, `SPUN` s on taken back by the
 *  animation for `HELD` frames, then let go again for `STOOD` s: its pelvis's yaw as the animation
 *  took it, and at the end. */
async function spunThenTakenBack(spin: number) {
  const body = await shotBody()
  tune(body.world, body.id, { shot: SPIN })
  const { ragdoll } = body
  const struck = rankOf(ragdoll, 'upperArm', -1)
  const hit = centreOf(ragdoll, struck).addScaledVector(AHEAD, ragdoll.asset.parts[struck].radius)
  shoot(body.world, body.id, struck, { point: hit, impulse: [0, 0, BULLET] }, { spin })
  after(body, Math.round(SPUN / STEP))
  const turned = yawOf(ragdoll)
  ragdoll.mode = 'animated'
  after(body, HELD)
  ragdoll.mode = 'active'
  after(body, Math.round(STOOD / STEP))
  return { turned, end: yawOf(ragdoll) }
}

test("spun by a shot, taken back by its animation and let go again: it stands on the animation's heading, as its unspun twin", async () => {
  const [spun, still] = [await spunThenTakenBack(1), await spunThenTakenBack(0)]
  const turn = Math.abs(wrap(spun.turned - still.turned))
  assert.ok(turn >= TURN_LEAST, `the spin turned it ${n(turn)} rad past the unspun twin`)
  const end = Math.abs(wrap(spun.end - still.end))
  assert.ok(
    end <= TURNED_BACK,
    `${STOOD} s after it was let go again, still turned ${n(end)} rad past the twin (spun ${n(turn)} rad)`,
  )
})
