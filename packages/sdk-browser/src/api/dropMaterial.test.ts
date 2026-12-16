import test from 'node:test'
import assert from 'node:assert/strict'
import { scene } from './materialApi.fixture.ts'
import { coded } from '../../../sdk-core/src/contracts/cache.fixture.ts'

test('assigned materials refuse drop before mutation; reassignment allows release of every variant', async () => {
  const { api, source } = await scene()
  const first = api.createMaterial(),
    second = api.createMaterial()
  api.assignMaterial('0/0', first.id)
  api.assignMaterial('1/0', first.id)
  const variants = source.children.slice(0, 2).map((mesh) => Reflect.get(mesh, 'material'))
  let released = 0
  for (const surface of new Set(variants)) surface.released.add(() => released++)
  assert.throws(() => api.dropMaterial(first.id), coded('UNSUPPORTED_SCENE_UPDATE'))
  assert.equal(released, 0)
  api.assignMaterial('0/0', second.id)
  // One mesh moved: the other still wears it, counted once per mesh, never once per assignment.
  assert.throws(() => api.dropMaterial(first.id), coded('UNSUPPORTED_SCENE_UPDATE'))
  api.assignMaterial('0/0', second.id)
  api.assignMaterial('1/0', second.id)
  api.dropMaterial(first.id)
  assert.equal(released, new Set(variants).size)
  assert.throws(() => api.material(first.id), coded('UNKNOWN_MATERIAL'))
  const third = api.createMaterial()
  assert.notEqual(third.id, second.id)
})
