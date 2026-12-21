// A model loads with the load priority its options give (`LoadOptions.priority`): a word of the
// scale held as its mark on the model, read by its meshes; one the scale does not take refused by
// name before anything is read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from './scene.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import { loadPriorityOf } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'

/** A scene whose loader answers a bare model, counting its reads. */
function sceneOf() {
  let reads = 0
  const scene = new Scene(async () => {
    reads++
    return Object.assign(new Group(), { destroy() {} }) as unknown as LoadedModel
  })
  return { scene, reads: () => reads }
}

test('a model loads with the priority its options give, a word held as its mark', async () => {
  const { scene } = sceneOf()
  assert.equal((await scene.load('a.json', { priority: 'critical' })).loadPriority, 0)
  assert.equal((await scene.load('b.json', { priority: 200 })).loadPriority, 200)
  assert.equal((await scene.load('c.json')).loadPriority, 128)
})

test('a priority the scale does not take is refused by name before anything is read', async () => {
  const { scene, reads } = sceneOf()
  await assert.rejects(
    scene.load('a.json', { priority: 'urgent' as never }),
    /scene\.load\.priority/,
  )
  assert.equal(reads(), 0)
})

test('a model loaded with no priority, or a null one, writes none: under a parent it follows that parent (#1677)', async () => {
  const { scene } = sceneOf()
  const vehicle = new Group()
  vehicle.loadPriority = 'critical'
  for (const priority of [undefined, null]) {
    const model = await scene.load('a.json', { priority: priority as never })
    vehicle.add(model)
    assert.equal(loadPriorityOf(model), 0, `${priority}: the vehicle’s, never a 128 written`)
  }
})
