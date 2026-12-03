// A rise by its own muscles on the test humanoid, which has no feet (`ragdollRise.cpp`,
// `ragdollActs.h` law 14): up on its arms, its knees under it. What lifts it is what its limbs bear
// on the ground (`ragdollDrive.cpp` driveJoint, `muscle.give`): a joint bearing a load gives its
// torque within `give` of its target, where at its plain rate the light parts it turns gave long
// before. A leg with no foot has no sole: on all fours its shin lies along the ground, and its
// balance never takes it from there (`solesDown`) — it holds on all fours till its stage lays it
// back, and never leaves the ground. Up off all fours by its balance, on feet:
// `ragdollBehaviourActsRiseBalance.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, HUMANOID, lowestOf } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, seconds, tuned } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** How hard the footless humanoid is shoved onto its face, in its legs a second: past its row's
 *  2.9, enough to lay it out on all fours, its calves' ends down. */
const HARD = 3.5

// At its plain rate its hips turned the inertia of its thighs alone: some 25 N·m a radian, under
// what lifts its pelvis over its knees; its pelvis stayed 0.13 m up.
test('knocked down onto its face, its arms push it up and its knees come under it: its pelvis comes `rise.hips` over the ground', async () => {
  const row = ragdollBehaviour('riseUnaided')
  const { world, ragdoll } = await staged(row)
  ragdoll.show('riseUnaided', {}, { kind: 'shove', toward: 'front', speed: 2.9 })
  let [fell, highest] = [-1, 0]
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    if (fell < 0 && ragdoll.is('fallen')) fell = f
    // A second after it fell it lies: what lifts it from then on is its own.
    if (fell < 0 || f < fell + frames(1)) continue
    const ground = minOf(ragdoll.parts.map((_, k) => lowestOf(ragdoll, k)))
    highest = Math.max(highest, centreOf(ragdoll, 0).y - ground)
  }
  const hips = tuned('rise.hips') * HUMANOID.leg
  assert.ok(highest >= hips, `its pelvis came ${n(highest)} m over the ground, ${n(hips)} asked`)
})

// Its head unguarded (`reflexes.protectHead` 0, set after its showing, which sets its row's) and
// shoved harder than its row shoves it (`HARD`), it comes onto all fours — from a second after its
// fall, its pelvis `rise.hips` over its lowest part and both its calves' ends within its gap
// (`body.touchGap`) of it, as its rise reads them on level ground (`through`): the pose its rise
// hands a body on soles to its balance from, where a rise that took its calves' ends for soles
// would hand it to its balance, which would throw it up off them. From the frame it is told fallen
// to the end of its row's time, over the ground it stood on — its lowest part's lowest point before
// its fall —: its pelvis never higher than it stood, what it bears on — its lowest part: a calf, a
// knee, a hand — on the ground, within its gap, at every frame, and never told standing. On all
// fours it lies back, its stage not through: its pelvis's last way down, under `rise.hips`, begins
// within `rise.give` of its coming onto them.
test('knocked down hard onto its face, its head unguarded, with no feet it never leaves the ground', async () => {
  const row = ragdollBehaviour('riseUnaided')
  const { world, ragdoll } = await staged(row)
  ragdoll.show('riseUnaided', {}, { kind: 'shove', toward: 'front', speed: HARD })
  ragdoll.reflexes = { protectHead: 0 }
  const touch = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
  const hips = tuned('rise.hips') * ragdoll.measures.leg
  const calves = [rankOf(ragdoll, 'calf', -1), rankOf(ragdoll, 'calf', 1)]
  const lowest = () => minOf(ragdoll.parts.map((_, k) => lowestOf(ragdoll, k)))
  let [fell, floor, stand, highest, aloft, aloftAt, kneels] = [-1, 0, 0, 0, 0, -1, -1]
  let stood = false
  // Its pelvis over its lowest part at each frame from its coming onto all fours.
  const pelvis: number[] = []
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    if (f === 0) {
      floor = lowest()
      stand = centreOf(ragdoll, 0).y - floor
    }
    if (fell < 0 && ragdoll.is('fallen')) fell = f
    if (fell < 0) continue
    stood ||= ragdoll.is('standing')
    highest = Math.max(highest, centreOf(ragdoll, 0).y - floor)
    const low = lowest()
    const up = centreOf(ragdoll, 0).y - low
    const down = calves.every((k) => lowestOf(ragdoll, k) - low <= touch)
    if (kneels < 0 && f >= fell + frames(1) && up >= hips && down) kneels = f
    if (kneels >= 0) pelvis.push(up)
    const off = low - floor
    if (off <= aloft) continue
    aloft = off
    aloftAt = f
  }
  // Lain back: the first frame its pelvis is under `rise.hips` again, and the frame its way down
  // there began — from it on, its pelvis at each frame no higher than at the one before.
  const under = pelvis.findIndex((h) => h < hips)
  let began = under
  while (began > 0 && pelvis[began - 1] >= pelvis[began]) began--
  const fours = kneels < 0 ? 'never' : `at ${n(seconds(kneels))} s`
  const told =
    `fallen at ${n(seconds(fell))} s; on all fours ${fours}, its pelvis on its way down ` +
    `${n(seconds(began))} s after, under ${n(hips)} m ` +
    `${n(seconds(under))} s after; its pelvis ${n(highest)} m up at most, ${n(stand)} standing; ` +
    `its lowest part ${n(aloft)} m over the ground at most, at ${n(seconds(aloftAt))} s`
  assert.ok(fell >= 0, `it fell (${told})`)
  assert.ok(kneels >= 0, `on all fours, its calves' ends down (${told})`)
  assert.ok(!stood, `never told standing (${told})`)
  assert.ok(highest <= stand, `its pelvis never higher than it stood (${told})`)
  assert.ok(aloft <= touch, `on the ground all the way, within ${n(touch)} m (${told})`)
  const give = tuned('rise.give')
  assert.ok(under >= 0 && seconds(began) <= give, `it lay back within ${give} s (${told})`)
})
