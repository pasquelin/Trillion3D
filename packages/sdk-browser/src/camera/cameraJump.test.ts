// A camera put elsewhere is told from one that moves: its eye past 100 m (across its axis for an
// orthographic one), or an axis turned past 75°, from one frame entry to the next — whatever its
// scale, at any speed a camera travels.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAMERA_JUMP_METRES, cameraJumped, createCameraJump } from './cameraJump.ts'

/** A column-major world matrix: turned by `yaw` radians about +y, scaled by `scale`, its eye at `eye`. */
function world(yaw: number, eye: readonly number[], scale = 1) {
  const c = Math.cos(yaw) * scale,
    s = Math.sin(yaw) * scale
  return new Float64Array([c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, eye[0], eye[1], eye[2], 1])
}

test('an eye moved farther than the threshold in one entry is a jump, nearer it is motion', () => {
  const at = world(0, [0, 1.7, -468])
  assert.equal(cameraJumped(at, world(0, [0, 1.7, -468 - 0.67])), false, 'a car at 40 m/s')
  assert.equal(cameraJumped(at, world(0, [0, 1.7, -468 - CAMERA_JUMP_METRES + 1])), false)
  assert.equal(cameraJumped(at, world(0, [0, 1.7, -468 - CAMERA_JUMP_METRES - 1])), true)
  assert.equal(cameraJumped(at, world(0, [-80, 6, -1795])), true, 'a cut across the town')
})

test('an axis turned past 75° in one entry is a jump, a fast turn is motion, a scale is no turn', () => {
  const degrees = (d: number) => (d * Math.PI) / 180
  const at = world(0, [0, 0, 0])
  assert.equal(cameraJumped(at, world(degrees(30), [0, 0, 0])), false, 'a flick of 30°')
  assert.equal(cameraJumped(at, world(degrees(74), [0, 0, 0])), false)
  assert.equal(cameraJumped(at, world(degrees(76), [0, 0, 0])), true)
  assert.equal(cameraJumped(at, world(degrees(180), [0, 0, 0])), true, 'turned about')
  assert.equal(cameraJumped(at, world(0, [0, 0, 0], 3)), false, 'a rig scaled turns nothing')
})

test('an orthographic eye moved along its axis draws the same image: only its move across the axis counts', () => {
  const at = world(0, [0, 0, 0])
  // The camera looks down −z: its back axis is +z.
  assert.equal(cameraJumped(at, world(0, [0, 0, 500]), true), false, 'along the axis')
  assert.equal(
    cameraJumped(at, world(0, [0, 0, 500]), false),
    true,
    'the same move, in perspective',
  )
  assert.equal(cameraJumped(at, world(0, [150, 0, 500]), true), true, 'across the axis')
})

test('the first reading holds the camera and finds no jump; each reading holds the camera it read', () => {
  const jump = createCameraJump()
  const read = (eye: readonly number[], perspective = 1) =>
    jump.read({ world: world(0, eye), perspective })
  assert.equal(read([0, 0, -1000]), false, 'nothing held yet')
  assert.equal(read([0, 0, -1000]), false)
  assert.equal(read([0, 0, 0]), true)
  assert.equal(read([0, 0, 0]), false, 'the jump is told once')
  assert.equal(read([0, 0, 900], 0), false, 'an orthographic view moved along its axis')
})
