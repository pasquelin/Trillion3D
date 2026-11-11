// The character's drive handed to the worker of a session opened in its place (`carryOf`,
// `takeCarry`): the body made there at the same feet moves on step for step as the one never
// handed over — a jump in the air keeps rising at its speed —, where a body made anew loses it.
// Run on a module stand-in: each step's move lands where it asked, on no floor.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { CHARACTER_STATE_WORDS, GROUND } from '../../../../sdk-core/src/physics/layout.ts'
import { GRAVITY_PRESETS, PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { createCharacterDriver } from './characterDriver.ts'

type Driver = ReturnType<typeof createCharacterDriver>
const JUMP = { wishX: 0, wishZ: 0, jump: true }

/** The module's state of a body at `feet`, on its floor or in the air. */
function moduleState(feet: ArrayLike<number>, floor: boolean) {
  const state = new Float32Array(CHARACTER_STATE_WORDS)
  state.set([1, feet[0], feet[1], feet[2], floor ? GROUND.floor : GROUND.air], 0)
  return state
}

/** One step of `driver` in the air from `feet`: the velocity it asks; the feet moved by it, as
 *  the module's floats hold them. */
function step(driver: Driver, feet: number[]) {
  const move = driver.command(PHYSICS_STEP, true)!
  const v = Array.from(new Float32Array(move.buffer, move.byteOffset, move.length).subarray(1, 4))
  for (let k = 0; k < 3; k++) feet[k] = Math.fround(feet[k] + v[k] * PHYSICS_STEP)
  driver.read(moduleState(feet, false), PHYSICS_STEP)
  return v
}

/** A body made at `feet`, `carried` taken on first when given. */
function made(feet: number[], carried?: ReturnType<Driver['kept']>) {
  const driver = createCharacterDriver()
  if (carried !== undefined) driver.carry(carried)
  assert.ok(driver.configure({ ...HUMAN_BODY }, GRAVITY_PRESETS.earth, feet), 'made')
  return driver
}

/** A body that jumped from its floor at the origin and rose six steps: it, and its feet. */
function jumped() {
  const feet = [0, 0, 0]
  const driver = made(feet)
  driver.read(moduleState(feet, true), 0)
  driver.press(JUMP, 1)
  for (let s = 0; s < 6; s++) step(driver, feet)
  return { driver, feet }
}

test('a character carried mid-jump to a session opened again rises on as one never carried, step for step', () => {
  const { driver, feet } = jumped()
  const kept = driver.kept()!
  assert.ok(kept.velocity[1] > 1, `rising at ${kept.velocity[1]} m/s`)
  assert.equal(kept.grounded, false)
  const carried = made([...feet], kept)
  const anew = made([...feet])
  // The page's keys, told the new worker: held, no press since its body began.
  carried.press(JUMP, 0)
  anew.press(JUMP, 0)
  const [at, carriedAt, anewAt] = [[...feet], [...feet], [...feet]]
  for (let s = 0; s < 10; s++) {
    const asked = step(driver, at)
    assert.deepEqual(step(carried, carriedAt), asked, `step ${s}`)
    if (s === 0) assert.ok(step(anew, anewAt)[1] < asked[1] - 1, 'made anew, it lost the jump')
  }
  assert.deepEqual(carriedAt, at, 'at the same place')
})

test('a driver with no body hands nothing on; a carry is taken by the first body made, not by the next', () => {
  assert.equal(createCharacterDriver().kept(), null)
  const { driver, feet } = jumped()
  const kept = driver.kept()!
  const next = made([...feet], kept)
  assert.deepEqual(next.kept()!.velocity, kept.velocity, 'taken on')
  assert.ok(next.configure(null, GRAVITY_PRESETS.earth, null), 'removed')
  assert.ok(next.configure({ ...HUMAN_BODY }, GRAVITY_PRESETS.earth, [...feet]), 'made again')
  assert.deepEqual(next.kept()!.velocity, [0, 0, 0], 'the carry spent')
})
