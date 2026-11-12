// What a shot costs (`ragdollShot.cpp` shotLasts, `ragdollReflexes.cpp` reflexControl): the
// reflexes' controller runs while the shot's reactions that are on last, and the step after it
// is chosen anew — none when nothing else asks for one (`jolt_reflex_visits`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { made, personJoints, pointOf, shoot, STEP } from './ragdollBehaviour.fixture.ts'
import { rankOf } from './ragdollBehaviourBody.fixture.ts'
import { BULLET } from './ragdollBehaviourShot.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'

/** The chest's front, in its bone's frame. */
const CHEST_FRONT = [0, 0.15, -0.13]
/** Frames it stands or lies before the shot. */
const SETTLE = 20
/** The seconds after the bullet the steps are counted over: a snap alone is over by
 *  `body.reaction` + 6 `shot.snapTime` (0.45 s at the defaults), the arms' `shot.holdWound` (3 s)
 *  far after. */
const QUIET_FROM = 0.7
const QUIET_TO = 1.2

/** Every reflex 0, `'active'` or let fall limp, shot in the chest with its snap alone: the reflex
 *  steps (`jolt_reflex_visits`) run since the bullet, frame by frame, `QUIET_TO` s. */
async function snapVisits(limp: boolean) {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  ragdoll.reflexes = NO_REFLEXES
  if (limp) ragdoll.fall()
  else ragdoll.mode = 'active'
  world.run(SETTLE)
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number
  const chest = rankOf(ragdoll, 'chest')
  const point = pointOf(ragdoll, chest, CHEST_FRONT)
  const before = visits()
  shoot(world, id, chest, { point, impulse: [0, 0, BULLET] }, { snap: 1 })
  const counts: number[] = []
  for (let f = 0; f < Math.round(QUIET_TO / STEP); f++) {
    world.run(1)
    counts.push(visits() - before)
  }
  return counts
}

/** The reflex steps of `counts` up to `QUIET_FROM`, and from there to the end. */
function split(counts: readonly number[]) {
  const from = Math.round(QUIET_FROM / STEP) - 1
  return { during: counts[from], after: counts[counts.length - 1] - counts[from] }
}

for (const [mode, limp] of [
  ["'active'", false],
  ["let fall limp ('fall')", true],
] as const)
  test(`every reflex 0, ${mode}: a snap alone runs the controller while it lasts, not one step after ${QUIET_FROM} s`, async () => {
    const { during, after } = split(await snapVisits(limp))
    assert.ok(during > 0, 'the shot ran no reflex step')
    assert.equal(
      after,
      0,
      `${after} reflex steps from ${QUIET_FROM} s to ${QUIET_TO} s after the bullet (${during} before)`,
    )
  })
