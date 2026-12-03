// A decal as a host declares it: its defaults, its refusals by field, and the store that tells the
// frame when to read the decals again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../world/material/index.ts'
import { resolveDecal } from './contracts.ts'
import { createSceneDecalStore } from './store.ts'

test('a decal names its defaults: a metre box at the origin, white, opaque, black, normal, first', () => {
  const decal = resolveDecal({ id: 'a' })
  assert.deepEqual(decal.boundsMin, [-0.5, -0.5, -0.5])
  assert.deepEqual(decal.boundsMax, [0.5, 0.5, 0.5])
  assert.deepEqual(decal.color, [1, 1, 1])
  assert.equal(decal.opacity, 1)
  assert.deepEqual(decal.emissive, [0, 0, 0])
  assert.equal(decal.blend, 'normal')
  assert.equal(decal.sortOrder, 0)
  assert.deepEqual(
    resolveDecal({ id: 'b', boundsMin: [1, 1, 1], boundsMax: [0, 2, 0] }).boundsMin,
    [0, 1, 0],
  )
})

test('a decal is refused by the field it gets wrong', () => {
  const refused = (fields: object, pattern: RegExp) =>
    assert.throws(
      () => resolveDecal({ id: 'd', ...fields }),
      (error: Error & { code?: string }) => {
        assert.equal(error.code, 'INVALID_SCENE_DECAL')
        assert.match(error.message, pattern)
        return true
      },
    )
  refused({ boundsMin: [0, 0, 0], boundsMax: [1, 0, 1] }, /no extent/)
  refused({ opacity: 2 }, /opacity/)
  refused({ color: [1, 2, 0] }, /color/)
  refused({ emissive: [-1, 0, 0] }, /emissive/)
  refused({ blend: 'additive' }, /blend/)
  refused({ graph: material.graph('surface') }, /decal domain/)
  refused({ matrix: [1, 2, 3] }, /matrix/)
})

test('the store moves its revision on a change alone, and on a write to the graph', () => {
  const store = createSceneDecalStore()
  const g = material.graph('deferredDecal')
  store.add({ id: 'a', graph: g })
  const added = store.revision
  store.set('a', { graph: g })
  assert.equal(store.revision, added, 'the same decal changes nothing')
  g.set('tint', 1)
  store.set('a', { graph: g })
  assert.equal(store.revision, added + 1, 'a written graph is read again')
  assert.throws(() => store.add({ id: 'a' }), /exists/)
  assert.throws(() => store.remove('b'), /unknown decal b/)
})
