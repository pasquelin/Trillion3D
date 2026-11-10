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

test('a table of gestures or a pivot that is not one is refused by name when set, nothing kept', () => {
  const camera = new Camera('perspective')
  const surface = fixtureSurface(400)
  const controls = worldControlsHandle(
    'orbit',
    () => camera,
    surface.element,
    () => {},
  )
  const refused = (table: unknown, why: RegExp) =>
    assert.throws(() => (controls.gestures = table as never), why)
  refused(7, /^TypeError: world\.controls: gestures must be an object of rotate, pan, dolly, fly/)
  refused({ spin: [] }, /gestures has no field spin/)
  refused({ pan: {} }, /gestures\.pan must be a list of chords/)
  refused({ pan: [7] }, /gestures\.pan\[0\] must be an object of button, alt, shift, ctrl, meta/)
  refused({ pan: [{ key: 'a' }] }, /gestures\.pan\[0\] has no field key/)
  refused(
    { dolly: [{}, { button: 'left' }] },
    /gestures\.dolly\[1\]\.button must be a whole number/,
  )
  refused({ rotate: [{ button: -1 }] }, /gestures\.rotate\[0\]\.button/)
  refused({ fly: [{ shift: 1 }] }, /gestures\.fly\[0\]\.shift must be true or false/)
  assert.equal(controls.gestures, null, 'nothing kept')
  for (const pivot of [[0, 1, 2], { x: 0, y: Number.NaN, z: 0 }, 'origin'])
    assert.throws(() => (controls.pivot = pivot as never), /world\.controls: pivot must be a point/)
  assert.equal(controls.pivot, null)
  const table = { pan: [{ button: 1, shift: true }] }
  controls.gestures = table
  controls.pivot = new Vector3(1, 2, 3)
  assert.deepEqual([controls.gestures, controls.pivot?.y], [table, 2], 'a table and a point kept')
  controls.gestures = null
  controls.pivot = null
  controls.dispose()
})
