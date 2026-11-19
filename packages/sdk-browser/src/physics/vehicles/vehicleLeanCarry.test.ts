// A motorcycle carried into a fresh module mid-turn (`jolt_carry_save`, `jolt_carry_load`) leans on
// as in the module never replaced: its lean's error summed over time (`leanIntegral`), which the
// physics module's own state leaves out, is carried with the vehicle (`vehicles.cpp`
// saveVehicle). Left out, the fresh module's lean controller pushed it as from none of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gap } from '../joints/joints.fixture.ts'
import { engineIdOf } from '../simulatedIds.ts'
import { flatRig, placeVehicle, RELEASED } from './vehicles.fixture.ts'

/** A motorcycle whose lean controller sums its error, on flat stone, its commands written, none
 *  run. */
async function scene() {
  const rig = await flatRig()
  const placed = placeVehicle(rig, 'motorcycle', { leanIntegral: 2500 })
  rig.run(0)
  return { rig, ...placed, bodies: Uint32Array.of(engineIdOf(rig.bodies, placed.body)) }
}

/** The body's roll about its forward axis after the last step, radians. */
function roll({ rig, body }: Awaited<ReturnType<typeof scene>>) {
  const [x, y, z, w] = rig.turn(body)
  return Math.asin(2 * (x * y + w * z))
}

test('a motorcycle carried into a fresh module as it leans into a turn leans on as in the module never replaced', async () => {
  // From rest at full throttle for two seconds, as the motorcycle's own turns are set
  // (`vehicles.test.ts`), then into the turn at 0.4 of it. Launched at 0.4, its 84 N·m by 0.4
  // less 0.6 of its engine's braking at its launch speed, some 18 N·m through its first gear's 11
  // at its 0.31 m wheel over its 319 kg and its drivetrain's inertia, it gathered some 1.6 m/s²:
  // 3.7 m/s as it turned, where the turn asks a lean of `atan(v² / (r g))`, some 0.04 rad.
  const straight = { ...RELEASED, throttle: 1 },
    turning = { ...RELEASED, throttle: 0.4, steer: 0.4 }
  const a = await scene()
  a.rig.jolt.step(a.rig.writer.take(), 0)
  a.vehicle.drive(straight)
  a.rig.run(120)
  // A third of a second into the turn: the lean lags the one its tyres ask, its error summed.
  a.vehicle.drive(turning)
  a.rig.run(20)
  const [leaning, speed] = [roll(a), a.vehicle.speed]
  assert.ok(speed > 5 && Math.abs(leaning) > 0.05, `leaning ${leaning} rad at ${speed} m/s`)
  const words = a.rig.jolt.carryOut(a.bodies, Uint32Array.of(a.vehicle._id))
  const b = await scene()
  b.vehicle.drive(turning)
  b.rig.jolt.carryIn(words, b.bodies, Uint32Array.of(b.vehicle._id))
  b.rig.jolt.step(b.rig.writer.take(), 0)
  for (let s = 1; s <= 30; s++) {
    a.rig.run(1)
    b.rig.run(1)
    const [carried, kept] = [roll(b), roll(a)]
    assert.ok(Math.abs(carried - kept) < 2e-3, `step ${s}: leaning ${carried} rad, not ${kept}`)
    assert.ok(gap(b.rig.at(b.body), a.rig.at(a.body)) < 0.01, `step ${s}: where it rides`)
  }
})
