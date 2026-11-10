// Ground a height write raises under what stands on it lifts it by what it rose there
// (`terrainLift.cpp`): a cube resting on a slope, one on a quad beside the written samples, and the
// character, which follows its floor as the reference's character movement does.
// Needs the module built with `terrainLift.cpp`'s lift by the ground under the body (layout 25).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { fieldModule, fieldOf, shape } from '../physics/heightField.fixture.ts'
import { standCharacter } from '../physics/module.fixture.ts'

/** Samples 12 to 21 along x and z: the ground about the bodies these tests rest. */
const AROUND = { x: 12, z: 12, width: 10, depth: 10 }

test('ground raised 1.5 m under a cube resting on a slope lifts it: it rests on the new ground', async () => {
  // A slope of 0.3 along x, the cube dropped on it at x 16.5 where it stands at 4.95 m.
  const slope = (x: number) => 0.3 * x
  const field = fieldOf(33, slope)
  const ground = await fieldModule(field)
  ground.cube(1, [16.5, 6, 16.5])
  ground.run(240)
  /** The cube's centre over the slope's ground under it, as it slides or not. */
  const above = () => ground.at(1)[1] - slope(ground.at(1)[0])
  const rested = above()
  assert.ok(Math.abs(ground.at(1)[0] - 16.5) < 3, `it rests over the samples written`)
  shape(field, AROUND, (i) => slope(i) + 1.5)
  ground.write('heights', AROUND)
  ground.run(120)
  const lifted = above() - rested
  assert.ok(Math.abs(lifted - 1.5) < 0.05, `lifted by ${lifted}, not 1.5`)
})

test('ground raised beside the quad a cube rests on lifts it with it', async () => {
  const field = fieldOf(33, () => 0)
  const ground = await fieldModule(field)
  // Over x 8.9 to 9.9: the quad from sample 9 to 10, whose sample 10 the write raises.
  ground.cube(1, [9.4, 0.6, 16])
  ground.run(120)
  const rested = ground.at(1)[1]
  const beside = { x: 10, z: 12, width: 5, depth: 9 }
  shape(field, beside, () => 1.5)
  ground.write('heights', beside)
  ground.run(1)
  const lifted = ground.at(1)[1] - rested
  assert.ok(lifted > 1.4, `lifted by ${lifted}: the raised quad would bury it`)
})

test('ground raised under the standing character lifts it: it stands on the new ground', async () => {
  const field = fieldOf(21, () => 0)
  const ground = await fieldModule(field, [-10, 0, -10])
  const { jolt, writer } = ground
  const driver = standCharacter(jolt, writer.take(), [-4, 0, 0])
  driver.press({ wishX: 0, wishZ: 0 }, 0)
  /** Steps `seconds`, the character standing still, the field's writes sent with its moves. */
  const stand = (seconds: number) => {
    for (let t = 0; t < seconds; t += PHYSICS_STEP) {
      const own = writer.take(),
        moved = driver.command(PHYSICS_STEP, jolt.active() > 0) ?? new Uint32Array(0)
      const words = new Uint32Array(own.length + moved.length)
      words.set(own)
      words.set(moved, own.length)
      jolt.step(words, PHYSICS_STEP)
      driver.read(jolt.character(), PHYSICS_STEP)
    }
  }
  stand(0.5)
  assert.ok(Math.abs(jolt.character()[2]) < 0.05, `stands at ${jolt.character()[2]}`)
  // Samples 3 to 9 along x and 7 to 13 along z: x −7 to −1, z −3 to 3 about its feet.
  const under = { x: 3, z: 7, width: 7, depth: 7 }
  shape(field, under, () => 1.5)
  ground.write('heights', under)
  stand(0.5)
  const feet = jolt.character()[2]
  assert.ok(Math.abs(feet - 1.5) < 0.05, `stands at ${feet}, not 1.5`)
})
