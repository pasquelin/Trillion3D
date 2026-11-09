// A node's pose is read creating no object (`localPose`): measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`scaleControlAlloc.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { localPose, POSE_VALUES } from './modelNodes.ts'

test('ten thousand poses read, from fields or from a matrix, create no object', () => {
  const fields = new Object3D()
  fields.position.set(10, 0, 0)
  fields.quaternion.set(0, 0, Math.SQRT1_2, Math.SQRT1_2)
  fields.scale.set(2, 3, 4)
  const matrix = new Object3D()
  matrix.matrix.makeTranslation(0, 7, 0)
  matrix.matrixAutoUpdate = false
  const out = new Float64Array(2 + POSE_VALUES)
  // Was: a list of the ten made at each call, and a scope for a closure over `out` made at every
  // call whichever the branch: 128 and 48 bytes a call (Node 26), for each node a skeleton or a
  // look-up reads.
  for (const [name, graph] of [
    ['fields', fields],
    ['matrix', matrix],
  ] as const) {
    const bytes = grown(() => void localPose(graph, out, 2), [localPose])
    assert.ok(bytes < SAMPLES, `${name}: ${bytes} bytes over ${SAMPLES} reads`)
  }
})
