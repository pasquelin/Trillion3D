// On its knees after a shot (`ragdollReflexes.h` law 11, `ragdollShot.cpp` kneel): held there by
// its hips and knees against the ground, a gut shot's fold seen in its trunk, limp at the end of
// its time there, and let go of when made limp. Realism: a person shot to the knees kneels on
// whatever the feet stand on, rocks under a light push and comes back, goes over under a hard
// one; doubled over by a belly wound, kneels bent; spent, slumps with nothing held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { centreOf, FRONT, pointOf, STEP, tipOf } from './ragdollBehaviour.fixture.ts'
import { at, DEG, deg, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { CHEST_FRONT, FROM_FRONT, kneeling, trunkTilt } from './ragdollBehaviourKneel.fixture.ts'
import { after, fire, shotBody } from './ragdollBehaviourShot.fixture.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

/** Frames on its knees before it is pushed or let go. */
const KNELT = 6
/** Its pelvis's height, a share of its standing one, below which it is down off its knees — the
 *  kneel holds it at 0.35 to 0.65 —, and the seconds it is given to get there once limp. */
const DOWN = 0.35
const DOWN_BY = 2
/** Seconds it is watched after a push. */
const PUSH_WATCHED = 1

test("made limp on its knees ('fall'), it kneels no more: KNEELING clears in the next step, its pelvis under 0.35 of its height within 2 s", async () => {
  const { body, knelt, stood } = await kneeling()
  assert.ok(knelt !== undefined, 'it never knelt')
  after(body, KNELT)
  body.ragdoll.fall()
  const limp = body.run.frame
  let lowest = Infinity
  after(body, Math.round(DOWN_BY / STEP), () => {
    lowest = Math.min(lowest, body.ragdoll.parts[0].position.y / stood)
  })
  const cleared = body.run.fell.get(S.kneeling)
  assert.ok(
    cleared !== undefined && cleared - limp <= 1,
    `made limp, KNEELING cleared ${cleared === undefined ? 'never' : `${cleared - limp} frames on`}`,
  )
  assert.ok(lowest < DOWN, `its pelvis at ${n(lowest)} of its height at the lowest`)
})

/** The push that rocks it on its knees, and the shove that topples it, N·s, at its chest from in
 *  front (the second uncalibrated: a person kneeling goes over at some 60 N·s). */
const ROCK = 15
const TOPPLE = 60
/** The trunk's tilt it is back within a second after the push, and the one past which it went
 *  over, radians. */
const BACK_UP = 25 * DEG
const OVER = 60 * DEG

/** On its knees `KNELT` frames, pushed at its chest from in front by `impulse` N·s, run 1 s: frame
 *  by frame its trunk's tilt; the frames from the push to KNEELING's clearing; whether it kneels
 *  at the end. */
async function pushedKneeling(impulse: number) {
  const { body, knelt } = await kneeling()
  assert.ok(knelt !== undefined, 'it never knelt')
  after(body, KNELT)
  const { ragdoll } = body
  ragdoll.hit(centreOf(ragdoll, rankOf(ragdoll, 'chest')), { x: 0, y: 0, z: impulse })
  const pushed = body.run.frame
  const tilts: number[] = []
  after(body, Math.round(PUSH_WATCHED / STEP), () => tilts.push(trunkTilt(ragdoll)))
  const fell = body.run.fell.get(S.kneeling)
  return {
    tilts,
    cleared: fell === undefined ? undefined : fell - pushed,
    kneels: body.run.has(S.kneeling),
  }
}

test(`on its knees, a ${ROCK} N·s push at its chest rocks it and its hips bring it back: its trunk within 25° a second on, still kneeling`, async () => {
  const { tilts, kneels } = await pushedKneeling(ROCK)
  const most = maxOf(tilts),
    end = tilts[tilts.length - 1]
  assert.ok(end <= BACK_UP, `a second on its trunk ${deg(end)} off upright (${deg(most)} at most)`)
  assert.ok(kneels, `it left its knees (its trunk ${deg(most)} at most)`)
})

test(`on its knees, a ${TOPPLE} N·s shove at its chest topples it: its trunk past 60°, KNEELING cleared`, async () => {
  const { tilts, cleared } = await pushedKneeling(TOPPLE)
  const most = maxOf(tilts)
  assert.ok(most > OVER, `its trunk ${deg(most)} off upright at most`)
  assert.ok(cleared !== undefined, `still kneeling a second on (its trunk ${deg(most)} at most)`)
})

/** The wound's hand: on it within this, metres, as it kneels; off it past this once limp. */
const ON_WOUND = 0.08
const OFF_WOUND = 0.1
/** How long the shot's arms are kept up, s: past its time on its knees, its hand would stay. */
const HELD_LONG = 10
/** Seconds before its time on its knees is up that its pressing hand is read, and after that its
 *  limp hand is: before its tipping trunk ends the kneel. */
const PRESSED_BEFORE = 0.1
const LIMP_SEEN = 0.3

test('its time on its knees up, it goes limp there: the hand it pressed on the wound has left it by 0.1 m 0.3 s on', async () => {
  const { body, knelt } = await kneeling({
    reactions: { look: 1 },
    arms: 'wound',
    tuning: { shot: { holdWound: HELD_LONG } },
  })
  assert.ok(knelt !== undefined, 'it never knelt')
  const { ragdoll } = body
  const chest = rankOf(ragdoll, 'chest')
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  // The nearer forearm's tip to the wound now, metres.
  const gap = () => {
    const wound = pointOf(ragdoll, chest, CHEST_FRONT)
    return minOf(lowers.map((k) => tipOf(ragdoll, k).distanceTo(wound)))
  }
  const stay = tuned('shot.kneelTime')
  after(body, Math.round((stay - PRESSED_BEFORE) / STEP))
  const pressed = gap()
  assert.ok(pressed <= ON_WOUND, `kneeling, its nearer hand ${n(pressed)} m from the wound`)
  after(body, Math.round((PRESSED_BEFORE + LIMP_SEEN) / STEP))
  const left = gap()
  assert.ok(
    left > OFF_WOUND,
    `${LIMP_SEEN} s limp, its nearer hand ${n(left)} m from the wound (${n(pressed)} m kneeling)`,
  )
})

/** The fall's reflexes that pose the arms, off. */
const ARMS_OFF = { brace: 0, protectHead: 0, windmill: 0 }
/** Seconds it is followed falling on, at most, and how far its forearms' tips may stand from a
 *  body made limp there with its arm reflexes off, metres. */
const FALL_ON = 1.5
const LIMP_SAME = 0.05

/** How far ahead of its chest the point its right arm aims at stands, metres. */
const AIM_AHEAD = 2

/** Shot to its knees — its right arm aiming ahead from its landing when `aimed` — and its time
 *  there run out — made `'limp'` then with `ARMS_OFF`, its aim let go of, when `limp` —: whether
 *  it still knelt then, and frame by frame its forearms' tips until its pelvis is down (`DOWN`) or
 *  `FALL_ON` s. */
async function fallingOn(limp: boolean, aimed = false) {
  const { body, knelt, stood } = await kneeling()
  assert.ok(knelt !== undefined, 'it never knelt')
  const { ragdoll } = body
  const ahead = new Vector3(FRONT[0], FRONT[1], FRONT[2]).multiplyScalar(AIM_AHEAD)
  if (aimed) ragdoll.aim(centreOf(ragdoll, rankOf(ragdoll, 'chest')).add(ahead), 1)
  after(body, Math.round(tuned('shot.kneelTime') / STEP))
  const kneels = body.run.has(S.kneeling)
  if (limp) {
    ragdoll.reflexes = ARMS_OFF
    if (aimed) ragdoll.aim(null)
    ragdoll.fall()
  }
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  const tips: Vector3[][] = []
  let down = false
  after(body, Math.round(FALL_ON / STEP), () => {
    if (down) return
    tips.push(lowers.map((k) => tipOf(ragdoll, k)))
    down = ragdoll.parts[0].position.y / stood < DOWN
  })
  return { kneels, tips }
}

/** The spent body's (`fallingOn(false, aimed)`) and the limp one's (`fallingOn(true, aimed)`):
 *  whether the spent one still knelt as its time was up, the most a forearm's tip of it stood from
 *  the limp one's, frame by frame, metres, and the frames read. */
async function limpGap(aimed: boolean) {
  const [spent, limp] = [await fallingOn(false, aimed), await fallingOn(true, aimed)]
  const frames = Math.min(spent.tips.length, limp.tips.length)
  const gaps = spent.tips
    .slice(0, frames)
    .flatMap((tips, f) => tips.map((tip, s) => tip.distanceTo(limp.tips[f][s])))
  return { kneels: spent.kneels, most: maxOf(gaps), frames }
}

test("its time on its knees up, it falls on limp — no brace, guard nor windmill, no tone —: its hands go as a limp body's", async () => {
  const { kneels, most, frames } = await limpGap(false)
  assert.ok(kneels, 'it left its knees before its time there was up')
  assert.ok(
    most <= LIMP_SAME,
    `falling on, a forearm's tip ${n(most)} m from the limp body's (${frames} frames read)`,
  )
})

test('its time on its knees up, an arm the page aims falls on limp too: its hands go as those of a body let go of its aim', async () => {
  const { kneels, most, frames } = await limpGap(true)
  assert.ok(kneels, 'it left its knees before its time there was up')
  assert.ok(
    most <= LIMP_SAME,
    `falling on, a forearm's tip ${n(most)} m from the limp body's (${frames} frames read)`,
  )
})

/** The belly's front, in the spine's bone frame. */
const SPINE_FRONT = [0, 0.1, -0.11]
/** When the fold is read, s after the bullet, and the least lean then: the stoop and half the
 *  gut shot's fold (`shot.kneelStoop` + `shot.gutsBend` / 2, 30° at the defaults) on its way. */
const FOLD_READ = 0.8
const FOLD_SEEN = 20 * DEG

test('a gut shot with knees 1: kneeling, its trunk leans forward at least 20° 0.8 s after the bullet', async () => {
  const body = await shotBody()
  const { ragdoll } = body
  fire(body, rankOf(ragdoll, 'spine'), SPINE_FRONT, FROM_FRONT, { guts: 1, knees: 1 })
  after(body, Math.round(FOLD_READ / STEP))
  const tilt = trunkTilt(ragdoll)
  assert.ok(
    tilt >= FOLD_SEEN,
    `${FOLD_READ} s after the bullet its trunk ${deg(tilt)} off upright (its balance lost: ${body.run.has(S.lost)})`,
  )
})

test('its balance reflex off, standing on its holds: a shot with knees 1 drops it to its knees all the same', async () => {
  const { knelt, body, shot } = await kneeling({ reflexes: { balance: 0, getUp: 0 } })
  const lost = body.run.rose.get(S.lost)
  assert.ok(
    knelt !== undefined,
    `it never knelt (its knees gave ${at(lost === undefined ? lost : lost - shot)} after the bullet)`,
  )
})
