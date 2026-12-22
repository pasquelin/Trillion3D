// A node a page builds and places by its pose makes no matrix of its own (#1677): its local and its
// world matrix are made at their first read, each then a view of its slot of the transform tree.
// A hundred thousand meshes built for a field made two matrices and two owner entries each.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from './mesh.ts'
import { Matrix4 } from '../math/matrix4.ts'

test('a mesh built and posed makes no matrix until one is read, then the same one, a view of its slot', (t) => {
  const set = WeakMap.prototype.set
  let owned = 0
  t.mock.method(
    WeakMap.prototype,
    'set',
    function (this: WeakMap<object, unknown>, key: object, value: unknown) {
      if (key instanceof Matrix4) owned++
      return set.call(this, key, value)
    },
  )
  const mesh = new Mesh()
  mesh.position.set(1, 2, 3)
  mesh.scale.y = 2
  mesh.updateMatrixWorld()
  assert.equal(owned, 0, 'no matrix made by building and posing it')
  const local = mesh.matrix,
    world = mesh.matrixWorld
  assert.equal(owned, 2, 'each made at its first read')
  assert.equal(mesh.matrix, local, 'the same one at the next read')
  assert.equal(mesh.matrixWorld, world)
  assert.deepEqual([...world.elements.slice(12, 15)], [1, 2, 3], 'a view of its slot')
  assert.equal(world.elements[5], 2)
  assert.equal(owned, 2)
})
