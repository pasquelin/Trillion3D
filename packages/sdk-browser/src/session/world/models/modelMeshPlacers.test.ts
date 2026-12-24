// A row of a loaded model's mesh written for another placement than the one it held is marked for a
// new look (`ModelMeshSource.draw`, `../../../placement/coplanar/placedSerial.ts`): the coplanar
// layers read the order that placement was added in, even where its pose and its object are the
// same. Defect it catches: a model taking a destroyed one's row keeping that one's order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ModelMeshSource } from './modelMeshSource.ts'
import { placerMarks } from '../../../placement/coplanar/placedSerial.ts'
import type { PageMesh } from '../../../geometry/pages/pageMesh.ts'
import type { LoadedModel } from './loadedModel.ts'

test('a row written for another placement is marked for a new look, one written again for the same is not', () => {
  const source = new ModelMeshSource({ geometry: {}, material: {} } as unknown as PageMesh, {})
  const [a, b] = [{}, {}] as unknown as LoadedModel[]
  source.draw(0, undefined, a)
  assert.equal(placerMarks(source.rows)?.delete(0) ?? false, true, 'the first placement')
  source.draw(0, undefined, a)
  assert.equal(
    placerMarks(source.rows)?.delete(0) ?? false,
    false,
    'the same placement, nothing to look at',
  )
  source.draw(0, undefined, b)
  assert.equal(placerMarks(source.rows)?.delete(0) ?? false, true, 'another placement on the row')
})
