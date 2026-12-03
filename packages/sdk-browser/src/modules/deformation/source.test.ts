import test from 'node:test'
import assert from 'node:assert/strict'
import { deformedOf } from './source.ts'
import type { DeformedMesh } from './frame.ts'
import type { MatrixElements } from '../../session/host/matrixElements.ts'

// Behaviour: a record's palette holds a joint for every ball its primitive names, however few bones
// its skeleton or the placements sharing it hold: a joint that moves a vertex has a ball, so it is
// never past the palette — the GPU never takes the last joint's matrix for it (`deformJoint`,
// `min(j, count - 1)`) — and the reach and the posed box read its ball (`paletteReach`,
// `posedBallBox`, the joints up to the palette's).
test('a record holds a palette joint for every ball its primitive names', () => {
  const mesh = { skeleton: { bones: [{}, {}] } } as unknown as DeformedMesh
  const deformation = { joints: Array<number>(5 * 4).fill(0), targets: [] }
  const world = {} as unknown as MatrixElements
  for (const capacity of [undefined, { joints: 2, waves: 0 }]) {
    const deformed = deformedOf(mesh, { deformation }, world, capacity)!
    assert.equal(deformed.shape.joints, 5)
    assert.ok(deformed.reach.joints.length / 4 <= deformed.shape.joints)
  }
})
