// The character's controls are the avatar family's: asked before it has come, `world.controls` makes
// them once it has, no frame waiting for it meanwhile — the camera stays where it stands. No
// fixture loads the family first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { families } from '../../host/families.ts'
import { frameFamilies } from '../../frameFamilies.ts'
import type { MeasuredWorldOptions } from '../../options.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'
import { floorPhysics } from '../characterSource.fixture.ts'

test('a character asked before its family came is made once it has, no frame waiting for it', async () => {
  assert.equal(families.avatar.arrived, false)
  const camera = new Camera('perspective')
  camera.position.set(0, 3, 0)
  const surface = fixtureSurface(400)
  const controls = worldControlsHandle(
    'character',
    () => camera,
    surface.element,
    () => {},
    floorPhysics(),
  )
  controls.armLength = 2
  // The options a session draws its frames with, the controls' loop among them.
  const session: MeasuredWorldOptions = { manifestUrl: '', avatars: controlsLoop(controls) }
  assert.deepEqual(frameFamilies(session), [], 'no frame waits for the family')
  controls.update(1 / 60)
  assert.equal(camera.position.y, 3, 'no controller yet: the camera stays')
  // Come, the next frame's step makes them, stepped in that same frame.
  await families.avatar.settled()
  controls.update(1 / 60)
  // Made, with what was set meanwhile: the arm of 2 m behind the eye where the camera stood, the
  // body starting its fall.
  const [x, y, z] = camera.position.toArray()
  assert.ok(x === 0 && Math.abs(z - 2) < 1e-9 && y < 3 && y > 2.99, `at ${x}, ${y}, ${z}`)
  assert.deepEqual([session.avatars?.waiting, frameFamilies(session)], [false, []], 'made')
  controls.dispose()
})
