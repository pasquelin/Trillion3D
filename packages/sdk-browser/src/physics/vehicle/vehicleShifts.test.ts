// The gearbox's three times — `switchTime`, `clutchReleaseTime`, `switchLatency` — timed on the
// committed module, each varied alone, the other two held at 0: each test fails if
// `vehicleSettings.cpp` ignores its word (its default is the physics module's own) or reads it at
// another's.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VehicleOptions } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { driveCar } from './vehicles.fixture.ts'

/** Six even gears, each turning the wheels as the one before: a shift up leaves the engine's rpm
 *  where it was, past the shift up, so the gearbox shifts again as soon as it may. Low enough
 *  that the rear wheels never spin at full throttle, which holds any shift up. */
const EVEN = { gears: [1.5, 1.5, 1.5, 1.5, 1.5, 1.5], shiftUpRPM: 1500, shiftDownRPM: 1000 }
/** The three times at 0: what each test varies one of. */
const NONE = { switchTime: 0, clutchReleaseTime: 0, switchLatency: 0 }

/** Each step's gear and speed of a car of `times` at full throttle from standstill, over
 *  `seconds`. */
async function launch(times: Partial<VehicleOptions>, seconds: number) {
  const gears: number[] = [],
    speeds: number[] = []
  await driveCar({ ...EVEN, ...NONE, ...times }, { throttle: 1 }, seconds, ({ vehicle }) => {
    gears.push(vehicle.gear)
    speeds.push(vehicle.speed)
  })
  return { speeds, at: (gear: number) => gears.indexOf(gear) }
}

test('switchTime: through a shift the engine drives nothing for that long, the car coasting', async () => {
  // The steps in second gear that gain no speed. The shift up comes some two seconds in, at
  // 10 m/s: the run lasts long enough for a second's switch and the shift after it.
  const coast = async (switchTime: number) => {
    const { speeds, at } = await launch({ switchTime }, 4)
    assert.ok(at(2) > 0 && at(3) > at(2), `second gear from step ${at(2)} to ${at(3)}`)
    const second = speeds.slice(at(2), at(3))
    return second.filter((speed, k) => k > 0 && speed <= second[k - 1]).length
  }
  const [none, second] = [await coast(0), await coast(1)]
  assert.ok(none <= 2, `with none it drives on (${none} steps)`)
  assert.ok(Math.abs(second - 60) <= 4, `a second's switch coasts 60 steps (${second})`)
})

test('clutchReleaseTime: the clutch grips over that long, a launch slower meanwhile', async () => {
  const half = async (clutchReleaseTime: number) =>
    (await launch({ clutchReleaseTime }, 0.5)).speeds.at(-1)!
  const [at, slow] = [await half(0), await half(1)]
  assert.ok(slow < 0.5 * at, `half a second in, ${slow} m/s against ${at} m/s`)
})

test('switchLatency: after a shift the gearbox waits that long, driving, before the next', async () => {
  const next = async (switchLatency: number) => {
    const { speeds, at } = await launch({ switchLatency }, 4)
    return { steps: at(3) - at(2), gained: speeds[at(3)] - speeds[at(2)] }
  }
  const [none, second] = [await next(0), await next(1)]
  assert.ok(none.steps > 0 && none.steps < 10, `with none it shifts on (${none.steps} steps)`)
  assert.ok(second.steps >= 60 && second.steps <= 75, `a second's wait (${second.steps} steps)`)
  assert.ok(second.gained > 3, `driving all along (${second.gained.toFixed(2)} m/s gained)`)
})
