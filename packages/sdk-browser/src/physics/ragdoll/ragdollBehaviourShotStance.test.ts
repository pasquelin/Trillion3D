// A shot within the stance (`ragdollShot.cpp` shotStep, poseShot; `ragdollBalance.cpp` aimTrunk;
// `ragdollTargets.cpp` poseTargets): standing, the spin turns its stance about its pelvis — its
// balance on or off, a pelvis the animation moves kept to it — and lying none is lent it; the head
// keeps to the page's look until the body reacts, then to the wound, then to the shooter, from the
// page's way by the shot's look (its turn over its planted feet and back:
// `ragdollBehaviourShotStanceTwist.test.ts`). Realism: a person spun by a hit turns about their
// feet, a body lying is not; a head turned aside stays there until the bullet is felt, looks at
// the wound, then where the shot came from.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import {
  angleOf,
  centreOf,
  FRONT,
  minus,
  pointOf,
  STEP,
  tune,
  turnAbout,
  UP,
} from './ragdollBehaviour.fixture.ts'
import {
  at,
  DEG,
  deg,
  faceOf,
  n,
  rankOf,
  tuned,
  wayTo,
  wrap,
} from './ragdollBehaviourBody.fixture.ts'
import {
  after,
  ARM_FRONT,
  BULLET,
  CHEST_FRONT,
  fire,
  FROM_FRONT,
  shotBody,
} from './ragdollBehaviourShot.fixture.ts'
import {
  aimedShot,
  SPIN,
  type StanceFrame,
  TURN_LEAST,
} from './ragdollBehaviourShotStance.fixture.ts'

const REACTION = tuned('body.reaction')
const AHEAD = new Vector3(FRONT[0], FRONT[1], FRONT[2])

/** Seconds a felled body lies before it is shot, and those it is watched after; how far its pelvis
 *  may stand turned from the unspun twin's, rad: off its feet nothing lends it a turn. */
const LIE = 3
const LAIN = 1
const LYING_KEPT = 0.02

/** Felled, lying `LIE` s, then shot from in front on its left upper arm with `spin` (`SPIN`) — and
 *  `guts`, which an arm's wound folds nothing by, so both twins react —: its pelvis's turn `LAIN` s
 *  on. */
async function lyingShot(spin: number) {
  const body = await shotBody()
  tune(body.world, body.id, { shot: SPIN })
  const { ragdoll } = body
  ragdoll.fall()
  after(body, Math.round(LIE / STEP))
  fire(body, rankOf(ragdoll, 'upperArm', -1), ARM_FRONT, FROM_FRONT, { spin, guts: 1 })
  after(body, Math.round(LAIN / STEP))
  return ragdoll.parts[rankOf(ragdoll, 'pelvis')].quaternion
}

test('lying, shot off its axis: no foot lends it a turn — its pelvis turns no more than the unspun twin’s', async () => {
  const [spun, still] = [await lyingShot(1), await lyingShot(0)]
  const dot = spun.x * still.x + spun.y * still.y + spun.z * still.z + spun.w * still.w
  const turn = 2 * Math.acos(Math.min(1, Math.abs(dot)))
  assert.ok(turn <= LYING_KEPT, `its pelvis turned ${n(turn)} rad from the unspun twin's`)
})

test('its balance off, standing on its holds: the spin turns its trunk all the same', async () => {
  const off = { balanced: false }
  const [spun, still] = [(await aimedShot(1, off)).frames, (await aimedShot(0, off)).frames]
  const turn = maxOf(spun.map((frame, f) => Math.abs(wrap(frame.trunk - still[f].trunk))))
  assert.ok(turn >= TURN_LEAST, `the spin turned its chest ${n(turn)} rad past the unspun twin`)
})

/** How far a pelvis the animation moves may turn about up past the unspun twin's, rad: moved onto
 *  the animation's turn each step in both, the twins' pelvises part by the solver's rounding alone. */
const PELVIS_HELD = 0.01

test("its pelvis the animation's: the spin turns what hangs from it about it, the pelvis kept on the animation's heading", async () => {
  const held = { pelvisHeld: true }
  const [spun, still] = [(await aimedShot(1, held)).frames, (await aimedShot(0, held)).frames]
  const past = (read: (frame: StanceFrame) => number) =>
    maxOf(spun.map((frame, f) => Math.abs(wrap(read(frame) - read(still[f])))))
  const [pelvis, chest] = [past((frame) => frame.yaw), past((frame) => frame.trunk)]
  assert.ok(chest >= TURN_LEAST, `the spin turned its chest ${n(chest)} rad past the unspun twin`)
  assert.ok(
    pelvis <= PELVIS_HELD,
    `its pelvis turned ${n(pelvis)} rad past the unspun twin's (its chest ${n(chest)})`,
  )
})

/** The page's look: the way 1 rad to its right of its front, a point 3 m that way from its eyes,
 *  looked at 1.5 s before the shot. */
const ASIDE = wayTo(1, 0)
const LOOK_FAR = 3
const LOOKED = 1.5
/** How much further its face may swing off the page's point than with no shot's look, rad. */
const LOOK_KEPT = 0.05

/** Looking `LOOKED` s at the page's point, then shot in the chest from in front with `look`: the
 *  most its face's angle to that point grows before body.reaction, rad. */
async function lookedAside(look: number) {
  const body = await shotBody()
  const { ragdoll } = body
  const head = rankOf(ragdoll, 'head')
  const point = centreOf(ragdoll, head).addScaledVector(ASIDE, LOOK_FAR)
  ragdoll.lookAt(point)
  after(body, Math.round(LOOKED / STEP))
  const off = () => angleOf(faceOf(ragdoll), minus(point, centreOf(ragdoll, head)))
  const before = off()
  fire(body, rankOf(ragdoll, 'chest'), CHEST_FRONT, FROM_FRONT, { look })
  const grown: number[] = []
  after(body, Math.round(REACTION / STEP) - 1, () => grown.push(off() - before))
  return maxOf(grown)
}

test("a head the page turned aside keeps to the page's point until the body reacts to a shot's look", async () => {
  const [looking, bare] = [await lookedAside(1), await lookedAside(0)]
  assert.ok(
    looking - bare <= LOOK_KEPT,
    `before body.reaction its face swung ${n(looking)} rad off the page's point, ${n(bare)} with no shot's look`,
  )
})

/** Seconds its head takes from the wound round to the shooter — a radian at look.speed, then its
 *  holds' settling —; its look there lasts as long as at the wound, to 2·shot.lookWound past
 *  body.reaction (the shot's look). */
const SWING = 0.4
/** How far its face may turn past a bare shot's before body.reaction, rad: till then the shot's
 *  look asks nothing, and the twins run alike but for the solver's rounding. */
const LOOK_STILL = 0.02
/** Where the forearm is struck, in its bone's frame. */
const FOREARM = [0.125, 0, 0]

test('look: shot in the forearm, the head turns to the wound after body.reaction for shot.lookWound, then toward the shooter, on its feet', async () => {
  const [body, bare] = [await shotBody({ forward: true }), await shotBody({ forward: true })]
  const { ragdoll } = body
  const [arm, head, shot] = [
    rankOf(ragdoll, 'lowerArm', 1),
    rankOf(ragdoll, 'head'),
    body.run.frame,
  ]
  const from = new Vector3(0.5, 0, -0.866)
  const impulse = from.clone().multiplyScalar(-BULLET).toArray()
  fire(body, arm, FOREARM, impulse, { look: 1 })
  fire(bare, arm, FOREARM, impulse, {})
  // The bullet's push turns both heads alike: the shot's look is read past the bare shot's.
  const bareFaces: Vector3[] = []
  after(bare, Math.round(REACTION / STEP) - 1, () => bareFaces.push(faceOf(bare.ragdoll)))
  const wound = tuned('shot.lookWound')
  const toWound: number[] = [],
    toShooter: number[] = [],
    early: number[] = []
  after(body, Math.round(3 / STEP), () => {
    const face = faceOf(ragdoll)
    toWound.push(angleOf(face, minus(pointOf(ragdoll, arm, FOREARM), centreOf(ragdoll, head))))
    toShooter.push(angleOf(face, from))
    if (early.length < bareFaces.length) early.push(angleOf(face, bareFaces[early.length]))
  })
  const before = maxOf(early)
  assert.ok(
    before <= LOOK_STILL,
    `before body.reaction its face turned ${n(before)} rad past the bare shot's`,
  )
  const frame = (seconds: number) => Math.round(seconds / STEP) - 1
  const onWound = toWound[frame(REACTION + wound)]
  assert.ok(
    onWound <= 15 * DEG,
    `at ${n(REACTION + wound)} s its face ${deg(onWound)} off the wound`,
  )
  const worst = maxOf(toShooter.slice(frame(REACTION + wound + SWING), frame(REACTION + 2 * wound)))
  assert.ok(worst <= 15 * DEG, `then its face ${deg(worst)} off the shooter's way at most`)
  for (const bit of [S.stumbling, S.lost]) {
    const rose = body.run.rose.get(bit)
    assert.ok(rose === undefined, `status ${bit} rose ${at(rose && rose - shot)} after the shot`)
  }
})

/** A shot's look below full, and how far its face may stand from the way that share of the way
 *  from the page's look to the shooter's, about up, rad: its head's settling. */
const HALF = 0.5
const BLEND_NEAR = 0.15

test("a shot's look of 0.5 over the page's: its face turns from the page's way halfway to the shooter's", async () => {
  const body = await shotBody()
  const { ragdoll } = body
  const head = rankOf(ragdoll, 'head')
  ragdoll.lookAt(centreOf(ragdoll, head).addScaledVector(ASIDE, LOOK_FAR))
  after(body, Math.round(LOOKED / STEP))
  fire(body, rankOf(ragdoll, 'chest'), CHEST_FRONT, FROM_FRONT, { look: HALF })
  // To the wound for shot.lookWound, then to the shooter, straight ahead, till twice that past
  // body.reaction: read once its head has come round.
  after(body, Math.round((REACTION + tuned('shot.lookWound') + SWING) / STEP))
  const yaw = turnAbout(AHEAD, faceOf(ragdoll), UP)
  const asked = HALF * turnAbout(AHEAD, ASIDE, UP)
  assert.ok(
    Math.abs(yaw - asked) <= BLEND_NEAR,
    `its face turned ${n(yaw)} rad about up from its front, ${n(asked)} asked (the page's way ${n(2 * asked)})`,
  )
})
