// Gone limp at the end of its time on its knees (`ragdollReflexes.h` law 11, `ragdollShot.cpp`
// kneel and endLimp, `ragdollActs.cpp` setAct and byMuscles), then asked anew by the page, read
// against its twin with no muscle (`ragdollBehaviourKneelLimp.fixture.ts`): an act of its own
// muscles takes it back at once, tipping over on its knees still; what moves none of it by its
// muscles — its parts' friction, its health, an act at no weight, a force on it, being carried
// limp — leaves it limp, the force pushing it all the same. Realism: a body gone limp is moved
// again by its own muscles alone; a setting of its matter stirs no corpse, nor does bearing it
// limp, and a push moves one as it moves any body.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { UP } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { DOWN_BY } from './ragdollBehaviourKneel.fixture.ts'
import {
  apart,
  asTwins,
  curledOn,
  LET_GO,
  spentOn,
  twinsApart,
} from './ragdollBehaviourKneelLimp.fixture.ts'
import { after, type StandingBody } from './ragdollBehaviourShot.fixture.ts'

/** Frames past its time on its knees that it is asked to curl, on them still, tipping over limp:
 *  two — `spentOn` runs that time to the nearest frame, and it goes limp at the first step past
 *  it —, its trunk then barely begun to tip, far from `shot.kneelTilt`. */
const TIPPING = 2

/** A body spent on its knees (`spentOn`). */
type Spent = Awaited<ReturnType<typeof spentOn>>

/** Runs `body` on `TIPPING` frames past its time on its knees, on them still, then asks it to
 *  curl: taken back, its kneel is over by the next frame (`endLimp`). */
function curlsTipping(body: StandingBody) {
  after(body, TIPPING)
  assert.ok(body.run.has(S.kneeling), `off its knees ${TIPPING} frames past its time there`)
  body.ragdoll.act('curl')
  after(body, 1)
  assert.ok(!body.run.has(S.kneeling), 'asked to curl, on its knees still a frame after')
}

test('gone limp tipping over on its knees, asked to curl, it curls at once', async () => {
  const [spent, slack] = [
    await spentOn(false, {}, undefined, curlsTipping),
    await spentOn(true, {}, undefined, curlsTipping),
  ]
  const curling = twinsApart(spent.body, slack.body)
  assert.ok(curling > LET_GO, `curling, a forearm's tip ${n(curling, 4)} m from its twin's`)
  const curled = curledOn(spent.body, slack.body)
  assert.ok(curled > LET_GO, `asked again, a forearm's tip ${n(curled, 4)} m from its twin's`)
})

/** `asked(body)` as `body` is off its knees, run on till then — `DOWN_BY` s at most —: `spentOn`'s
 *  `ending`. */
function offKnees(asked?: (body: StandingBody) => void) {
  return (body: StandingBody) => {
    const off = body.run.until(() => !body.run.has(S.kneeling), DOWN_BY, body.animate)
    assert.ok(off, `on its knees still ${DOWN_BY} s past its time there`)
    asked?.(body)
  }
}

/** Asserts `spent` went as its twin `slack` with no muscle: frame by frame falling on
 *  (`asTwins`), and as it lies at the end. */
function limpAsTwins(spent: Spent, slack: Spent) {
  asTwins(spent.tips, slack.tips)
  const lain = twinsApart(spent.body, slack.body)
  assert.ok(lain <= LET_GO, `lying, a forearm's tip ${n(lain, 4)} m from its twin's`)
}

/** What moves none of it by its muscles, asked of it: its parts' friction and its health — its
 *  matter, its strength —, and a curl at no weight. */
function settings({ ragdoll }: StandingBody) {
  ragdoll.act('friction')
  ragdoll.act('health')
  ragdoll.act('curl', { weight: 0 })
}

test('gone limp, asked friction, health and a curl at no weight: limp till it weighs', async () => {
  const [spent, slack] = [
    await spentOn(false, {}, undefined, offKnees(settings)),
    await spentOn(true, {}, undefined, offKnees(settings)),
  ]
  limpAsTwins(spent, slack)
  const curled = curledOn(spent.body, slack.body)
  assert.ok(curled > LET_GO, `the curl weighed, a forearm's tip ${n(curled, 4)} m from its twin's`)
})

test('gone limp, pushed up at its chest by a force asked anew: moved, limp still', async () => {
  const pushed = offKnees(({ ragdoll }) => ragdoll.act('force', { toward: UP }))
  const [spent, slack, left] = [
    await spentOn(false, {}, undefined, pushed),
    await spentOn(true, {}, undefined, pushed),
    await spentOn(false, {}, undefined, offKnees()),
  ]
  limpAsTwins(spent, slack)
  const moved = twinsApart(spent.body, left.body)
  assert.ok(moved > LET_GO, `pushed, a forearm's tip ${n(moved, 4)} m from the body left alone`)
})

/** Carried as awake as `value` — limp at 0 (law 15) —, asked of it off its knees (`offKnees`). */
const carriedAs = (value: number) => offKnees(({ ragdoll }) => ragdoll.act('carried', { value }))

test('gone limp, carried limp: limp still, as its twin; carried awake: taken back', async () => {
  const [spent, slack, awake] = [
    await spentOn(false, {}, undefined, carriedAs(0)),
    await spentOn(true, {}, undefined, carriedAs(0)),
    await spentOn(false, {}, undefined, carriedAs(1)),
  ]
  limpAsTwins(spent, slack)
  // The same body asked the same but its wakefulness: apart only as that takes it back.
  const { most } = apart(awake.tips, spent.tips)
  assert.ok(most > LET_GO, `carried awake, a forearm's tip ${n(most, 4)} m from the limp one's`)
})
