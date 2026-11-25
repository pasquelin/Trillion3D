// Gone limp at the end of its time on its knees (`ragdollReflexes.h` law 11, `ragdollShot.cpp`
// kneel and endLimp, `ragdollActs.cpp` setAct and byMuscles), then asked anew by the page, read
// against its twin with no muscle (`ragdollBehaviourKneelLimp.fixture.ts`): an act of its own
// muscles takes it back at once, tipping over on its knees still; what moves none of it by its
// muscles — its parts' friction, its health, an act at no weight, a force on it — leaves it limp,
// the force pushing it all the same. Realism: a body gone limp is moved again by its own muscles
// alone; a setting of its matter stirs no corpse, and a push moves one as it moves any body.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { STEP, UP } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { DOWN_BY } from './ragdollBehaviourKneel.fixture.ts'
import { asTwins, LET_GO, spentOn, twinsApart } from './ragdollBehaviourKneelLimp.fixture.ts'
import { after, type StandingBody } from './ragdollBehaviourShot.fixture.ts'

/** Seconds past its time on its knees that it is asked to curl, on them still, tipping over limp
 *  (`shot.kneelLate`, 0.8 s at the defaults, the latest they let it fall on); and the seconds it
 *  is then left, asked again. */
const TIPPING = 0.2
const CURLED = 1

/** A body spent on its knees (`spentOn`). */
type Spent = Awaited<ReturnType<typeof spentOn>>

/** Runs `body` on `TIPPING` s past its time on its knees, on them still, then asks it to curl. */
function curlsTipping(body: StandingBody) {
  after(body, Math.round(TIPPING / STEP))
  assert.ok(body.run.has(S.kneeling), `off its knees ${TIPPING} s past its time there`)
  body.ragdoll.act('curl')
}

/** Asks `spent` and its twin `slack` to curl — again, as a page asking at each frame does, or
 *  weighed — and runs them on `CURLED` s: how far a forearm's tip of `spent` then stands from its
 *  twin's, metres. */
function curledOn(spent: Spent, slack: Spent) {
  for (const { body } of [spent, slack]) {
    body.ragdoll.act('curl')
    after(body, Math.round(CURLED / STEP))
  }
  return twinsApart(spent.body, slack.body)
}

test('gone limp tipping over on its knees, asked to curl, it curls at once', async () => {
  const [spent, slack] = [
    await spentOn(false, {}, undefined, curlsTipping),
    await spentOn(true, {}, undefined, curlsTipping),
  ]
  const curling = twinsApart(spent.body, slack.body)
  assert.ok(curling > LET_GO, `curling, a forearm's tip ${n(curling, 4)} m from its twin's`)
  const curled = curledOn(spent, slack)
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
  const curled = curledOn(spent, slack)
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
