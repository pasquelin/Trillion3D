// `world.controls` keeps a table of gestures and a pivot, and hands them to each pivot controller it makes: the table to
// the orbit, the trackball and the pan-zoom, the pivot to the orbit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { fixtureDrag, fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { worldControlsHandle } from './controlsHandle.ts'

test('`world.controls` hands its gestures and its pivot to the controllers it makes', () => {
  const camera = new Camera('perspective')
  camera.position.set(0, 0, 10)
  const surface = fixtureSurface(400)
  const controls = worldControlsHandle(
    'fly',
    () => camera,
    surface.element,
    () => {},
  )
  assert.deepEqual(
    [controls.gestures, controls.pivot, controls.pivotAtPointer],
    [null, null, false],
  )
  const gestures = { pan: [{ button: 0 }] }
  controls.gestures = gestures
  controls.kind = 'panZoom'
  fixtureDrag(surface, 40, 0)
  assert.ok(controls.target.x !== 0, 'the pan-zoom pans by the table')
  controls.kind = 'orbit'
  controls.target.set(0, 0, 0)
  camera.position.set(0, 0, 10)
  controls.update()
  fixtureDrag(surface, 40, 0)
  assert.ok(controls.target.x !== 0, 'and so does the orbit made after it: the left button pans')
  controls.gestures = null
  controls.pivot = new Vector3(0, 0, 4)
  const target = controls.target.clone()
  fixtureDrag(surface, 0, 50)
  assert.ok(controls.target.distanceTo(target) > 1e-6, 'a turn about the pivot moves the target')
  controls.dispose()
})
