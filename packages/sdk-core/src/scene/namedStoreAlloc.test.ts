// The objects of a store of named scene objects read at each image make nothing
// (`createNamedStore`'s `values`): the store lists them again only when its revision moved, so a
// frame reads the one list by index — where each read made a new iterator over its map, two or
// three an image for the fog's objects and local volumes. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object
// made a read weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneFogVolumeStore } from './volume/store.ts'

test('the objects of a store read at each image allocate nothing, and follow its changes', () => {
  const store = createSceneFogVolumeStore()
  store.add({ id: 'a' })
  store.add({ id: 'b' })
  let seen = 0
  const bytes = grown(() => {
    const values = store.values
    for (let i = 0; i < values.length; i++) if (values[i]!.id) seen++
  })
  assert.ok(seen > 0, 'read by index')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} reads`)
  store.remove('a')
  store.add({ id: 'c' })
  assert.deepEqual(
    store.values.map((object) => object.id),
    ['b', 'c'],
    'listed again after a change, in the order they were added',
  )
})
