// The saved scene's reader is a family fetched by the first `scene.fromJSON` (`read.ts`): a page
// that reads no saved scene downloads none of it, and a read waits for it as for any other part.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { families } from '../host/families.ts'
import { sceneWithLoads } from './savedScene.fixture.ts'

test('the reader arrives with the first read; a refused scene is refused once it has, as before', async () => {
  const scene = sceneWithLoads([])
  const box = object.mesh(geometry.box(1, 2, 3))
  box.name = 'box'
  scene.add(box)
  const json = JSON.parse(JSON.stringify(scene.toJSON()))
  assert.equal(families.sceneRead.arrived, false, 'saving fetches no reader')
  const bad = scene.fromJSON({ ...json, formatVersion: 99 })
  assert.equal(families.sceneRead.arrived, false, 'the read is under way, nothing done yet')
  await assert.rejects(bad, { code: 'UNSUPPORTED_SCENE_FORMAT' })
  assert.equal(families.sceneRead.arrived, true)
  assert.equal(scene.getObjectByName('box'), box, 'the scene was left as it was')
  await scene.fromJSON(json)
  const read = scene.getObjectByName('box')
  assert.ok(read && read !== box, 'read back anew')
})
