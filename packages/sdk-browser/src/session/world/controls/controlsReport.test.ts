// A pawn's callback that throws, in a world `createWorld` made: named on the world's
// `diagnostic.error` — a refusal it met with its code, anything else `INTERNAL`, the page's error
// its cause —, the change it was told of made all the same (`controlsThrows.test.ts`: every page
// callback the controls call).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../../host/families.ts'
import { canvasOf } from '../engineWorld.fixture.ts'
import { createWorld } from '../world.ts'

test('a pawn’s callback that throws is the world’s diagnostic.error, the change made', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device })
  // The vehicle controls refused in `onPossessed`, with no vehicle: the pawn taken all the same.
  const refusing = {
    body: new Object3D(),
    onPossessed() {
      world.controls.kind = 'vehicle'
    },
  }
  world.controls.possess(refusing)
  assert.equal(world.controls.pawn, refusing)
  assert.equal(world.diagnostic.error?.code, 'NO_VEHICLE')
  const thrown = new TypeError('the page’s own')
  const other = {
    body: new Object3D(),
    onPossessed() {
      throw thrown
    },
  }
  world.controls.possess(other)
  assert.equal(world.controls.pawn, other)
  const error = world.diagnostic.error
  assert.deepEqual([error?.code, error?.details.cause], ['INTERNAL', thrown])
  // Disposed before the pawn family has come: nothing made once it has.
  world.dispose()
  await families.pawn.settled()
})
