// The module moves a body on its feet with the floor's velocity of the step it takes, read before
// it (`character.cpp` `moveCharacter`), and writes that velocity apart from the floor's read after
// it (`jolt_character`): the body's own velocity is what it moved less the first, never the
// second. Else a body standing still on a lift that sets off reads the lift's whole speed as its
// own for a step, and walks: a stride, a head bob, a body turned; and a body walking onto a moving
// carrier, or off one, reads its speed the wrong way.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHARACTER_STATE_AT as STATE_AT,
  CHARACTER_STATE_WORDS,
  GROUND,
} from '../../../../sdk-core/src/physics/layout.ts'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { createDriverState, readState } from './driverState.ts'

/** The lift's speed along x once it sets off, m/s. */
const LIFT = 1.5

/** A body on its feet on a still floor at the origin, then a step of the module that moved it
 *  `x` m along x with a floor going `carried` m/s along x, the floor under it after the step
 *  going `after` m/s: its own velocity read. */
function ownVelocity(x: number, carried: number, after = carried, ground: number = GROUND.floor) {
  const state = createDriverState(() => null)
  state.settings = { ...HUMAN_BODY }
  state.drive.grounded = true
  state.mode = 'walking'
  const module = new Float32Array(CHARACTER_STATE_WORDS)
  module.set([1, x, 0, 0, ground, after, 0, 0, 0, -1])
  module[STATE_AT.carried] = carried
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

test('a body walking from a still floor onto a moving carrier reads its walk alone', () => {
  const own = ownVelocity(PHYSICS_STEP, 0, LIFT)
  assert.ok(Math.abs(own - 1) < 1e-4, `${own} m/s of its own`)
})

test('a body walking off a moving carrier onto a still floor reads its walk alone', () => {
  const own = ownVelocity((LIFT + 1) * PHYSICS_STEP, LIFT, 0)
  assert.ok(Math.abs(own - 1) < 1e-4, `${own} m/s of its own`)
})

test('a body walking off a moving carrier into the air reads its velocity in the world, as the steps after', () => {
  // The step leaves the carrier: the module moved the feet with it, and nothing is under them after.
  const own = ownVelocity((LIFT + 1) * PHYSICS_STEP, LIFT, 0, GROUND.air)
  assert.ok(Math.abs(own - (LIFT + 1)) < 1e-4, `${own} m/s in the air`)
})
