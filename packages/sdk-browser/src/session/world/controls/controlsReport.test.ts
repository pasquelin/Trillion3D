// An avatar's callback that throws, in a world `createWorld` made: named on the world's
// `diagnostic.error` — a refusal it met with its code, anything else `INTERNAL`, the page's error
// its cause —, the change it was told of made all the same (`controlsThrows.test.ts`: every page
// callback the controls call).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../../host/families.ts'
import { pageWorld, quietPage } from '../drawingWorld.fixture.ts'

test('an avatar’s callback that throws is the world’s diagnostic.error, the change made', async (t) => {
  const world = pageWorld(quietPage(t))
  // The vehicle controls refused in `onPossessed`, with no vehicle: the avatar taken all the same.
  const refusing = {
    body: new Object3D(),
    onPossessed() {
      world.controls.kind = 'vehicle'
    },
  }
  world.controls.possess(refusing)
  assert.equal(world.controls.avatar, refusing)
  assert.equal(world.diagnostic.error?.code, 'NO_VEHICLE')
  const thrown = new TypeError('the page’s own')
  const other = {
    body: new Object3D(),
    onPossessed() {
      throw thrown
    },
  }
  world.controls.possess(other)
  assert.equal(world.controls.avatar, other)
  const error = world.diagnostic.error
  assert.deepEqual([error?.code, error?.details.cause], ['INTERNAL', thrown])
  // Disposed before the avatar family has come: nothing made once it has.
  world.dispose()
  await families.avatar.settled()
})
