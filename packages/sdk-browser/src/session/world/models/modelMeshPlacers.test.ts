// A row of a loaded model's mesh written for another placement than the one it held is looked at
// again (`ModelMeshSource.draw`, `placerChanges`): the coplanar
// layers read the order that placement was added in, even where its pose and its object are the
// same. Defect it catches: a model taking a destroyed one's row keeping that one's order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ModelMeshSource } from './modelMeshSource.ts'
import type { PageMesh } from '../../../geometry/pages/pageMesh.ts'
import type { LoadedModel } from './loadedModel.ts'
import { placerChanges } from '../../../placement/coplanar/placedSerial.ts'

test('a row written for another placement is looked at again, one written again for the same is not', () => {
  const source = new ModelMeshSource({ geometry: {}, material: {} } as unknown as PageMesh, {})
  const [a, b] = [{}, {}] as unknown as LoadedModel[]
  const changed = () => placerChanges(source.rows.placed!)(0)
  source.draw(0, undefined, a)
  assert.equal(changed(), true, 'the first placement')
  source.draw(0, undefined, a)
  assert.equal(changed(), false, 'the same placement, nothing to look at')
  source.draw(0, undefined, b)
  assert.equal(changed(), true, 'another placement on the row')
})
