// The camera's formulas moved to packages/math (#1493), each against its old expression, written
// here as the oracle, on HALTON_SWEEP points plus edges.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hypot3 } from '../../../math/src/float/hypot.ts'
import { length3 } from '../../../math/src/vector/vector.ts'
import { normalizeQuaternion } from '../../../math/src/quaternion/quaternion.ts'
import { composeMatrix4 } from '../../../math/src/matrix/matrix4Compose.ts'
import {
  HALTON_SWEEP,
  assertSameFloat32,
  haltonSpan,
} from '../../../math/src/sequence/sweep.fixture.ts'
import { createEngineCamera, writeEngineCamera } from './engineCamera.ts'
import { framingFromBounds } from './framing.ts'

test('writeEngineCamera: the orthographic view point keeps its float32', () => {
  const cam = createEngineCamera(),
    q = new Float64Array(4),
    at = new Float64Array(3),
    scale = new Float64Array(3)
  const box = { left: -1, right: 1, top: 1, bottom: -1 }
  for (let i = 1; i <= HALTON_SWEEP; i++) {
    for (let k = 0; k < 4; k++) q[k] = haltonSpan(i, [2, 3, 5, 7][k], -1, 1)
    normalizeQuaternion(q)
    for (let k = 0; k < 3; k++) {
      at[k] = haltonSpan(i, [11, 13, 17][k], -1e4, 1e4)
      scale[k] = 2 ** haltonSpan(i, [19, 23, 29][k], -10, 10)
    }
    composeMatrix4(cam.world, at, q, scale)
    writeEngineCamera(cam, { fov: 50, aspect: 1, near: 0.1, far: 500, zoom: 1, orthographic: box })
    const w = cam.world,
      flat = 1 / (hypot3(w[8], w[9], w[10]) || 1)
    for (let k = 0; k < 3; k++)
      assertSameFloat32(cam.eye[k] * 0 + w[8 + k] * flat, cam.viewPoint[k], `view point ${i}.${k}`)
  }
})

test('framingFromBounds: its fixed direction has the same length', () => {
  assert.ok(Object.is(length3(0.85, 0.65, 1), hypot3(0.85, 0.65, 1)))
  // 3 / sin(27.5°): the sphere fits whole at 55°.
  const framed = framingFromBounds(3, 1.5, 55)
  assert.ok(Math.abs(framed.offset[2] - 6.497041710600601 / hypot3(0.85, 0.65, 1)) < 1e-12)
})
