// A standing body shoved harder, caught by its steps (`ragdollReflexes.h` law 1; `ragdollStep.cpp`
// chooseLeg, bears, ownSide, stepReach, strideOf, canStep; `ragdollBalance.cpp` riseFrom):
// shoved harder, a few steps keep its balance, toward its front as toward its back, and aside its
// legs take turns; shoved past what one step catches, it steps before it falls; a stumble walks, a
// sole always on the ground, never runs; it goes on while its steps gain on its capture point,
// past `step.most`, and at `step.most` 0 it never steps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WAYS } from './ragdollBehaviour.fixture.ts'
import { at } from './ragdollBehaviourBody.fixture.ts'
import { HARD, HARDER, PUSH, SIDES, shoved } from './ragdollStumbleSteps.fixture.ts'

test('shoved hard, at 1.6 legs a second, toward its front or its back, a few steps keep its balance either way', async () => {
  // Shoved toward its front it strode its whole reach, its pelvis let down as far as its knees hold
  // while its foot swung, and fell as that foot landed: a step lands no farther from its hip than
  // its leg stands on (`stepReach`).
  for (const [name, way] of SIDES.slice(0, 2)) {
    const s = await shoved(way, HARD)
    const told = `${name}: ${s.told}`
    assert.ok(!s.lost, `its balance kept: ${told}`)
    assert.ok(s.catches >= 1 && s.catches <= 4, `a few steps: ${told}`)
  }
})

test('shoved aside hard, at 1.6 legs a second, its legs take turns: the leg left behind steps before the one that stepped first steps again, its knees holding as that first lands', async () => {
  // Its side's foot stepped out again in the frame it landed, the other leg already as far from its
  // hip as it stands on, and its knees gave way: what that leg could not bear, it steps first
  // (`chooseLeg`, `bears`), on its own side of the other foot (`ownSide`).
  for (const [name, way] of SIDES.slice(2)) {
    const s = await shoved(way, HARD)
    const trail = s.steps.map(
      (step) => `sole ${step.sole} up ${at(step.up - s.from)}, down ${at(step.down! - s.from)}`,
    )
    const told = `${name}: ${trail.join('; ')}; ${s.told}`
    const [first, second] = s.steps
    assert.ok(first && second, `two steps landed: ${told}`)
    assert.notEqual(second.sole, first.sole, `the leg left behind steps second: ${told}`)
    assert.ok(
      s.lostAt > second.down! - s.from,
      `its balance held till its second step landed: ${told}`,
    )
  }
})

test('shoved back at 2 legs a second, past what one step catches, it steps before its balance goes, if it goes: no blow its strides could catch knocks it off its feet untried', async () => {
  // Its strides read as one step's reach from its hip, it gave up at once with no step tried, where
  // 1.8 legs a second was caught in three (`canStep`, `strideOf`).
  const s = await shoved(WAYS.back, HARDER)
  assert.ok(s.lifted >= 1, `a step before any loss: ${s.told}`)
})

test('shoved back hard, at 1.6 legs a second, it walks back on its steps, a sole always on the ground: none is thrown off it, and it never runs', async () => {
  // Its pelvis let up as fast as the leg it left behind swung, the sole it stood on was thrown off
  // its plant and the body ran on, its soles in the air most of the time (`riseFrom`).
  const s = await shoved(WAYS.back, HARD)
  assert.ok(!s.lost, `its balance kept: ${s.told}`)
  assert.equal(s.aloft, 0, `no frame with both soles off the ground: ${s.aloft} were (${s.told})`)
})

test('a stumble whose steps gain on its capture point goes on past `step.most`: at one, shoved back hard, it keeps its balance in more steps', async () => {
  // `step.most` counts the steps in a row that do not gain on that point: each step of a stumble
  // that catches it finds it less far past the soles than the first did.
  const s = await shoved(WAYS.back, HARD, { step: { most: 1 } })
  assert.ok(!s.lost, `its balance kept: ${s.told}`)
  assert.ok(s.catches > 1, `more steps than \`step.most\`: ${s.told}`)
})

test('at `step.most` 0 it never steps: shoved at a leg a second, its balance goes with no foot lifted and no stumble', async () => {
  const s = await shoved(WAYS.front, PUSH, { step: { most: 0 } })
  assert.ok(s.lost, `its balance lost: ${s.told}`)
  assert.ok(!s.stumbledEver, `it never stumbled: ${s.told}`)
  assert.equal(s.lifted, 0, `no sole lifted before its balance went: ${s.told}`)
})
