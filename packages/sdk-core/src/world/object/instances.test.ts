// `object.instances`: copies of a mesh are an instanced mesh over its shape and matter; copies of a
// compiled model are answered by the world that read it, and refused by name where none did.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from './index.ts'
import { geometry } from '../geometry/index.ts'
import { material } from '../material/index.ts'
import { InstancedMesh } from './instancedMesh.ts'
import { Object3D } from './object3d.ts'
import { modelInstancing } from './instances.ts'

test('copies of a mesh are one instanced mesh wearing its shape and matter, every copy drawn', () => {
  const tuft = object.mesh(geometry.box(1, 1, 1), material.meshStandard({ color: 0x33aa33 }))
  const grass = object.instances(tuft, { capacity: 6 })
  assert.ok(grass instanceof InstancedMesh)
  assert.equal(grass.geometry, tuft.geometry, 'the shape shared, never copied')
  assert.equal(grass.material, tuft.material, 'the matter too')
  assert.deepEqual([grass.instanceMatrix.count, grass.count], [6, 6])
  assert.throws(() => object.instances(tuft, { capacity: 1.5 }), { code: 'INVALID_INSTANCES' })
})

test('copies of a compiled model no world read are refused by name', () => {
  const model = Object.assign(new Object3D(), { isLoadedModel: true as const })
  const place = modelInstancing.place
  modelInstancing.place = undefined
  try {
    assert.throws(() => object.instances(model, { capacity: 2 }), { code: 'INVALID_INSTANCES' })
  } finally {
    modelInstancing.place = place
  }
  // Answered by the world that read it, once it is set.
  const made = Object.assign(new Object3D(), { isLoadedModel: true as const })
  modelInstancing.place = (source, capacity) =>
    source === model && capacity === 2 ? (made as never) : (null as never)
  try {
    assert.equal(object.instances(model, { capacity: 2 }), made)
  } finally {
    modelInstancing.place = place
  }
})
