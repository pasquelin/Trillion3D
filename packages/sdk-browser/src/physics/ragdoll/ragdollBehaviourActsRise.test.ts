// The order of a rise by its own muscles (`ragdollRise.cpp`, `ragdollActs.h` law 14): on its hands
// its trunk stands some 20° up at most, and a hip that folds 115° at most — a person's — brings no
// foot down ahead of it there; from all fours a person kneels up, then steps a foot forward. Its
// trunk comes up on its knees first, then its leading foot (its right, none named) comes down ahead
// of its hip, its shin upright under its knee. What lifts it is what its limbs bear on the ground
// (`ragdollDrive.cpp` driveJoint, `muscle.give`): a joint bearing a load gives its torque within
// `give` of its target, where at its plain rate the light parts it turns gave long before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, HUMANOID, lowestOf, tipOf } from './ragdollBehaviour.fixture.ts'
import { acrossOf, frames, n, rankOf, seconds, tuned } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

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

test('knocked down onto its face, it comes up on its knees, its trunk upright, before its leading foot comes down ahead of its hip', async () => {
  const row = ragdollBehaviour('riseUnaided')
  const { world, ragdoll } = await staged(row)
  ragdoll.show('riseUnaided', {}, { kind: 'shove', toward: 'front', speed: 2.9 })
  const chest = rankOf(ragdoll, 'chest'),
    thigh = rankOf(ragdoll, 'thigh', 1),
    calf = rankOf(ragdoll, 'calf', 1)
  const upright = Math.cos(tuned('rise.upright')),
    ahead = tuned('rise.foot') * HUMANOID.leg
  let [fell, up, foot] = [-1, -1, -1]
  for (let f = 0; f < frames(row.within) && foot < 0; f++) {
    world.run(1)
    if (fell < 0 && ragdoll.is('fallen')) fell = f
    // A second after it fell it lies, as the test above reads it: what comes up from then on is its
    // rise's. Read from its fall on, its trunk was "up" at the very frame it was told fallen — still
    // the standing body's, 0.97 upright —, and a tumble that set its foot ahead of its hip, its
    // trunk level, its hips high, read as the rise's order: so it passed at a 2 cm slop.
    if (fell < 0 || f < fell + frames(1)) continue
    // Its trunk's line, its pelvis's centre to its chest's, within `rise.upright` of up.
    const trunk = centreOf(ragdoll, chest).sub(centreOf(ragdoll, 0)).normalize()
    if (up < 0 && trunk.y >= upright) up = f
    // Its right ankle `rise.foot` ahead of its hip along its pelvis's front, its shin nearer
    // upright than level under its knee.
    const [knee, ankle] = [tipOf(ragdoll, thigh), tipOf(ragdoll, calf)]
    const right = acrossOf(ragdoll),
      along = ankle.clone().sub(ragdoll.parts[thigh].position)
    const forward = along.x * right.z - along.z * right.x
    if (forward >= ahead && knee.y - ankle.y > 0.5 * knee.distanceTo(ankle)) foot = f
  }
  const told = `fallen at ${n(seconds(fell))} s, its trunk up at ${n(seconds(up))} s, its foot down ahead at ${n(seconds(foot))} s`
  assert.ok(foot > fell && fell >= 0, `its leading foot came down ahead of its hip (${told})`)
  assert.ok(up >= 0 && up <= foot, `its trunk came up on its knees first (${told})`)
})
