// The character's controls are the pawn family's: asked before it has come, `world.controls` makes
// them once it has, the world's frames waiting for it meanwhile. No fixture loads the family first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { families } from '../../host/families.ts'
import { frameFamilies } from '../../frameFamilies.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'
import { floorPhysics } from '../characterSource.fixture.ts'

test('a character asked before its family came is made once it has, the frames waiting for it', async () => {
  assert.equal(families.pawn.arrived, false)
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
  const pawns = controlsLoop(controls)
  assert.deepEqual(frameFamilies({ pawns }), ['pawn'], 'its frames wait for the family')
  controls.update(1 / 60)
  assert.equal(camera.position.y, 3, 'no controller yet: the camera stays')
  // The frames wait for the family's round (`familiesArriving`): the frame after it may come before
  // the controls hear it themselves, and makes them, stepped in that same frame.
  await families.pawn.settled()
  controls.update(1 / 60)
  // Made, with what was set meanwhile: the arm of 2 m behind the eye where the camera stood, the
  // body starting its fall.
  const [x, y, z] = camera.position.toArray()
  assert.ok(x === 0 && Math.abs(z - 2) < 1e-9 && y < 3 && y > 2.99, `at ${x}, ${y}, ${z}`)
  assert.deepEqual(frameFamilies({ pawns }), [], 'made: no frame waits for it')
  controls.dispose()
})
