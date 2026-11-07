import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3 } from '../../../sdk-core/src/world/math/box3.ts'
import { readVec3, Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import {
  Camera,
  DEFAULT_CAMERA_FOV,
  type CameraPose,
} from '../../../sdk-core/src/world/camera/camera.ts'
import { DEG2RAD } from '../../../math/src/constants.ts'
import { length3 } from '../../../math/src/vector/vector.ts'
import { pose } from './poseFamily.ts'

/** How far the eye of `framed` lies from its target. */
function distanceOf(framed: CameraPose) {
  const [ex, ey, ez] = readVec3(framed.position!),
    [tx, ty, tz] = readVec3(framed.target!)
  return length3(ex - tx, ey - ty, ez - tz)
}

test('a box is framed whole for a camera none was given a field, and for the field given', () => {
  // A cube of 2 m about the origin: its sphere's radius √3, whole at √3 / sin(half the field).
  const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
  assert.equal(new Camera('perspective').fov, DEFAULT_CAMERA_FOV)
  const plain = pose.fromBounds(box)
  assert.ok(Math.abs(distanceOf(plain) - Math.sqrt(3) / Math.sin(25 * DEG2RAD)) < 1e-9)
  const wide = pose.fromBounds(box, { fov: 90 })
  assert.ok(Math.abs(distanceOf(wide) - Math.sqrt(3) / Math.sin(45 * DEG2RAD)) < 1e-9)
  // A narrow picture fits the sphere across it.
  const tall = pose.fromBounds(box, { aspect: 0.5 })
  const across = Math.atan(Math.tan(25 * DEG2RAD) * 0.5)
  assert.ok(Math.abs(distanceOf(tall) - Math.sqrt(3) / Math.sin(across)) < 1e-9)
})
