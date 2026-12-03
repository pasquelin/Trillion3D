// On its knees after a shot (`ragdollReflexes.h` law 11, `ragdollShot.cpp` kneel): held there by
// its hips and knees against the ground, a gut shot's fold seen in its trunk, and let go of when
// made limp. Realism: a person shot to the knees kneels on whatever the feet stand on, rocks
// under a light push and comes back, goes over under a hard one; doubled over by a belly wound,
// kneels bent. Its time there run out, limp: `ragdollBehaviourKneelLimp.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { centreOf, STEP } from './ragdollBehaviour.fixture.ts'
import { at, DEG, deg, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { DOWN, DOWN_BY, kneeling, trunkTilt } from './ragdollBehaviourKneel.fixture.ts'
import { after, fire, FROM_FRONT, shotBody, SPINE_FRONT } from './ragdollBehaviourShot.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** Frames on its knees before it is pushed or let go. */
const KNELT = 6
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
