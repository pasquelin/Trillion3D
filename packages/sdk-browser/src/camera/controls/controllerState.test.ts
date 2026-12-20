// A controller's live members are made once for every controller and read its own state
// (`controllerState`): read through a proxy of the controller as on it, and its state kept out of
// what a page lists of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { createCharacterCameraControls } from '../../modules/avatar/kit.fixture.ts'
import { createVehicleCameraControls } from './vehicleControls.ts'
import { fixtureSurface } from './controls.fixture.ts'

test('a controller read through a proxy answers its live members, its state listed nowhere', () => {
  const character = createCharacterCameraControls(
    new Camera('perspective'),
    fixtureSurface(400).element,
  )
  const seen = new Proxy(character, {})
  for (const member of [
    'velocity',
    'feet',
    'onGround',
    'mode',
    'crouched',
    'stride',
    'bodyYaw',
  ] as const)
    assert.equal(seen[member], character[member], member)
  assert.ok(Object.keys(character).includes('velocity'), 'listed as a member of its literal')
  assert.ok(!JSON.stringify(Object.keys(character)).includes('Symbol'))
  const vehicle = createVehicleCameraControls(
    new Camera('perspective'),
    fixtureSurface(400).element,
  )
  const driver = { drive() {} }
  new Proxy(vehicle, {}).vehicle = driver
  assert.equal(vehicle.vehicle, driver, 'set through a proxy')
  character.dispose()
  vehicle.dispose()
})
