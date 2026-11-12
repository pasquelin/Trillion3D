// A shot within the stance (`ragdollShot.cpp` shotStep, poseShot; `ragdollBalance.cpp` aimTrunk;
// `ragdollTargets.cpp` poseTargets): standing, the spin turns its stance about its pelvis — its
// arms and head posed within it, its planted feet where they stand, its balance on or off — and,
// once given, turns it back no faster than a body turns — lying, none is lent it —; the head keeps
// to the page's look until
// the body reacts, then to the wound, then to the shooter, from the page's way by the shot's
// look. Realism: a person spun by a hit keeps aiming at what they aimed at, their feet where they
// stood, and turns back to their way at a person's pace; a head turned aside stays there until
// the bullet is felt, looks at the wound, then where the shot came from.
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
  shoot,
  STEP,
  tipOf,
  tune,
  turnAbout,
  UP,
  wayOf,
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
  yawOf,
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
import { solesOf } from './ragdollBehaviourStand.fixture.ts'

const REACTION = tuned('body.reaction')
const AHEAD = new Vector3(FRONT[0], FRONT[1], FRONT[2])
/** How far ahead of its eyes the point it aims at stands, m, and the seconds it aims first. */
const FAR = 5
const AIMED = 1.5
/** The spin's tuning here — a turn of some 0.3 to 0.6 rad, given over 2 s —, and the seconds the
 *  shot body is followed: its turn back over by then. */
const SPIN = { spinGain: 3, spinTime: 0.5 }
const WATCHED = 3
/** The least turn the spin must give past the unspun twin for the reads to mean anything, rad. */
const TURN_LEAST = 0.15
/** From when past body.reaction its aim is read, s; how much further off the point its eye line
 *  may stand than the twin's, rad; how far a sole may turn about up past the twin's, rad; the
 *  fastest its pelvis turns, rad/s (a person turns on the spot at some 1.5); how far it may still
 *  be turned past the twin at the end, rad. */
const AIM_FROM = 0.3
const AIM_KEPT = 0.05
const SOLE_KEPT = 0.05
const TURN_MOST = 2
const TURNED_BACK = 0.05

/** Standing — on its holds alone, its balance off, when `balanced` is false; its pelvis the
 *  animation's when `pelvisHeld` —, its right arm aiming `AIMED` s at a point `FAR` ahead of its
 *  eyes, then shot from in front on its left upper arm with `spin` (`SPIN`): frame by frame for
 *  `WATCHED` s its eye line's angle to the point through its right forearm's tip, its pelvis's and
 *  its chest's yaws, its soles' yaws. */
async function aimedShot(spin: number, balanced = true, pelvisHeld = false) {
  const body = await shotBody(balanced ? {} : { reflexes: { balance: 0 } })
  tune(body.world, body.id, { shot: SPIN })
  const { ragdoll } = body
  if (pelvisHeld) ragdoll.part('pelvis').blend = 0
  const [head, chest] = [rankOf(ragdoll, 'head'), rankOf(ragdoll, 'chest')]
  const [lower, struck] = [rankOf(ragdoll, 'lowerArm', 1), rankOf(ragdoll, 'upperArm', -1)]
  const point = centreOf(ragdoll, head).addScaledVector(AHEAD, FAR)
  ragdoll.aim(point, 1)
  after(body, Math.round(AIMED / STEP))
  const hit = centreOf(ragdoll, struck).addScaledVector(AHEAD, ragdoll.asset.parts[struck].radius)
  shoot(body.world, body.id, struck, { point: hit, impulse: [0, 0, BULLET] }, { spin })
  const soles = solesOf(ragdoll)
  const frames: { eye: number; yaw: number; trunk: number; soles: number[] }[] = []
  after(body, Math.round(WATCHED / STEP), () => {
    const eye = centreOf(ragdoll, head)
    frames.push({
      eye: angleOf(minus(tipOf(ragdoll, lower), eye), minus(point, eye)),
      yaw: yawOf(ragdoll),
      trunk: turnAbout(AHEAD, wayOf(ragdoll, chest, FRONT), UP),
      soles: soles.map((k) => turnAbout(AHEAD, wayOf(ragdoll, k, FRONT), UP)),
    })
  })
  return frames
}

test('standing, spun by a shot as it aims: its arm keeps its aim, its soles stay put, and it turns back no faster than a person turns', async () => {
  const [spun, still] = [await aimedShot(1), await aimedShot(0)]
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
  const soles = spun.flatMap((frame, f) => frame.soles.map((yaw, s) => yaw - still[f].soles[s]))
  const sole = maxOf(soles.map((yaw) => Math.abs(wrap(yaw))))
  assert.ok(sole <= SOLE_KEPT, `a sole turned ${n(sole)} rad about up past the twin's ${told}`)
  const rates = turned.slice(1).map((yaw, f) => Math.abs(wrap(yaw - turned[f])) / STEP)
  const rate = maxOf(rates)
  assert.ok(rate <= TURN_MOST, `its pelvis turned at ${n(rate, 2)} rad/s at most ${told}`)
  const end = past[past.length - 1]
  assert.ok(end <= TURNED_BACK, `${WATCHED} s on, still turned ${n(end)} rad past the twin ${told}`)
})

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
  const [spun, still] = [await aimedShot(1, false), await aimedShot(0, false)]
  const turn = maxOf(spun.map((frame, f) => Math.abs(wrap(frame.trunk - still[f].trunk))))
  assert.ok(turn >= TURN_LEAST, `the spin turned its chest ${n(turn)} rad past the unspun twin`)
})

/** How far a pelvis the animation moves may turn about up past the unspun twin's, rad: moved onto
 *  the animation's turn each step in both, the twins' pelvises part by the solver's rounding alone. */
const PELVIS_HELD = 0.01

test("its pelvis the animation's: the spin turns what hangs from it about it, the pelvis kept on the animation's heading", async () => {
  const [spun, still] = [await aimedShot(1, true, true), await aimedShot(0, true, true)]
  const past = (read: (frame: (typeof spun)[number]) => number) =>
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
