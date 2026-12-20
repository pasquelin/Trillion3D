// The physics module's gearbox keeps what is left of a shift to itself: the vehicle module reads it
// from the gearbox's saved state, an int then four floats, the shift's time left the third word
// (`vehicleDrive.cpp` GearboxState, gripTime). Read here from the physics library's sources and
// its pinned Jolt's, so that an update moving or retyping them breaks this test, not a release's
// shifts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const MODULE = new URL('../../../../physics-jolt-wasm/', import.meta.url)
/** The text of the file at `path` under the physics package. */
const read = (path: string) => readFileSync(new URL(path, MODULE), 'utf8')
const VEHICLE = 'JoltPhysics/Jolt/Physics/Vehicle/'
/** The body of the gearbox's `SaveState`. */
const SAVE = /void VehicleTransmission::SaveState\(StateRecorder &inStream\) const\s*\{([^}]*)\}/
/** A field of the gearbox's, an int or a float, and its name. */
const FIELD = /^\s*(int|float)\s+(m\w+)\s*=/gm

test('the gearbox saves its gear, its clutch’s friction, then its shift’s time left, as the vehicle module reads them', () => {
  const saved = SAVE.exec(read(`${VEHICLE}VehicleTransmission.cpp`))
  assert.ok(saved, 'the gearbox saves its state')
  const written = Array.from(saved[1].matchAll(/inStream\.Write\((\w+)\);/g), (write) => write[1])
  assert.deepEqual(written, [
    'mCurrentGear',
    'mClutchFriction',
    'mGearSwitchTimeLeft',
    'mClutchReleaseTimeLeft',
    'mGearSwitchLatencyTimeLeft',
  ])
  const fields = Array.from(read(`${VEHICLE}VehicleTransmission.h`).matchAll(FIELD))
  const types = new Map(fields.map(([, type, name]) => [name, type] as const))
  assert.deepEqual(
    written.map((name) => types.get(name)),
    ['int', 'float', 'float', 'float', 'float'],
  )
  // The module's copy of them: that many bytes, the shift's time left past the gear and the
  // friction.
  const drive = read('drivers/jolt/vehicle/vehicleDrive.cpp')
  assert.match(drive, /uint8_t bytes\[sizeof\(int\) \+ 4 \* sizeof\(float\)\]/)
  assert.match(drive, /bytes \+ sizeof\(int\) \+ sizeof\(float\), sizeof\(float\)/)
})
