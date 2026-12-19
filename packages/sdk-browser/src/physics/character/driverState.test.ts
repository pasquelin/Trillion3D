// The module moves a body on its feet with the floor's velocity of the step it takes
// (`character.cpp` `moveCharacter`), and writes that velocity after it (`jolt_character`): the
// body's own velocity is what it moved less that floor's velocity, never the floor's of the step
// before. Else a body standing still on a lift that sets off reads the lift's whole speed as its
// own for a step, and walks: a stride, a head bob, a body turned.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHARACTER_STATE_WORDS, GROUND } from '../../../../sdk-core/src/physics/layout.ts'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { createDriverState, readState } from './driverState.ts'

/** The lift's speed along x once it sets off, m/s. */
const LIFT = 1.5

/** A body on its feet on a still floor at the origin, then a step of the module that moved it
 *  `x` m along x on a floor going `floor` m/s along x: its own velocity read. */
function ownVelocity(x: number, floor: number) {
  const state = createDriverState(() => null)
  state.settings = { ...HUMAN_BODY }
  state.drive.grounded = true
  state.mode = 'walking'
  const module = new Float32Array(CHARACTER_STATE_WORDS)
  module.set([1, x, 0, 0, GROUND.floor, floor, 0, 0, 0, -1])
  readState(state, module, PHYSICS_STEP)
  return state.velocity[0]
}

test('a body standing still on a lift that sets off reads no velocity of its own', () => {
  const own = ownVelocity(LIFT * PHYSICS_STEP, LIFT)
  assert.ok(Math.abs(own) < 1e-4, `${own} m/s of its own`)
})

test('a body walking on a lift that sets off reads its walk alone', () => {
  const own = ownVelocity((LIFT + 1) * PHYSICS_STEP, LIFT)
  assert.ok(Math.abs(own - 1) < 1e-4, `${own} m/s of its own`)
})
