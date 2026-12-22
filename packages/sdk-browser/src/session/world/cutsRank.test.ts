// The order the workers take the cuts in (`widenCutOrder`, `cutRank`): by the box of every mesh
// that asked one, read as the view stands, and by the highest load priority among them (#1677).
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { widenCutOrder } from './cuts.ts'
import { cutRank } from '../../geometry/work/host.ts'
import { LOAD_PRIORITY, loadRank } from '../../geometry/streaming/viewBand.ts'

// A cut carried no place in the world: the workers took them in the order asked, a mesh behind the camera before the one ahead
// (#1677). Mutant, red: the min or the max not widened.
test('a cut is ranked by the box of every mesh that asked it, read as the view stands', () => {
  const shape = geometry.createBuffer({
    position: new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  })
  const ahead = object.mesh(shape, material.meshStandard())
  ahead.position.set(0, 0, -10)
  ahead.updateMatrixWorld()
  const behind = object.mesh(shape, material.meshStandard())
  behind.position.set(0, 0, 10)
  behind.updateMatrixWorld()
  const pose = { eye: [0.5, 0.5, 0], axis: [0, 0, -1] }
  const order = widenCutOrder({ view: () => pose }, behind)
  assert.deepEqual(Array.from(order.box!), [0, 0, 10, 1, 1, 10])
  const rank = cutRank(order)
  assert.equal(rank(0), loadRank(2), 'behind the view alone')
  widenCutOrder(order, ahead)
  assert.deepEqual(Array.from(order.box!), [0, 0, -10, 1, 1, 10])
  assert.equal(rank(0), loadRank(0), 'a mesh ahead joined it: ahead')
})

// A mesh's load priority never reached the workers' queue: a critical one waited behind every band
// (#1677). Mutant, red: `order.priority` left unwritten.
test('a cut is ranked by the highest load priority of the meshes that asked it', () => {
  const shape = geometry.createBuffer({
    position: new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  })
  const plain = object.mesh(shape, material.meshStandard())
  plain.position.set(0, 0, 10)
  plain.updateMatrixWorld()
  const order = widenCutOrder({ view: () => ({ eye: [0.5, 0.5, 0], axis: [0, 0, -1] }) }, plain)
  assert.equal(order.priority, LOAD_PRIORITY.normal)
  const player = object.mesh(shape, material.meshStandard())
  player.loadPriority = 'critical'
  player.position.set(0, 0, 10)
  player.updateMatrixWorld()
  widenCutOrder(order, player)
  assert.equal(cutRank(order)(0), loadRank(2, LOAD_PRIORITY.critical), 'behind, yet first')
})
