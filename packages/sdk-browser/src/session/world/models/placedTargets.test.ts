import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { loadedModel } from './models.fixture.ts'
import { placeModel } from './loadedModel.ts'
import { placedTargets } from './placedTargets.ts'
import { ModelInstances } from './modelInstances.ts'

test('a loaded model is named one placement at a time, through any node that holds it', () => {
  // Two placements of one manifest: the player's Hero and a decor Hero. Their graph is shared, so
  // each is named as its graph at its own placement.
  const { loaded, source } = loadedModel([{ meshes: 0 }])
  const again = placeModel(loaded),
    actor = new Group(),
    wall = new Object3D()
  actor.add(again)
  const both = [loaded, again]
  assert.deepEqual(placedTargets(both, [actor, wall]), [
    actor,
    wall,
    { graph: source, placement: 1 },
  ])
  assert.deepEqual(placedTargets(both, [loaded]), [loaded, { graph: source, placement: 0 }])
  const plain = [wall]
  assert.equal(placedTargets(both, plain), plain, 'a list holding no model is itself')
})

test('a model’s copies are named as its graph at their run of ranks, one per copy', () => {
  const { loaded, source } = loadedModel([{ meshes: 0 }])
  const grass = new ModelInstances(loaded, 5),
    field = new Group()
  field.add(grass)
  // Compared, never inspected: a model's graph printed whole is no failure message.
  const [own, target, ...rest] = placedTargets([loaded, grass], [field])
  assert.ok(own === field && rest.length === 0)
  const { graph, ...run } = target as { graph: object; placement: number }
  assert.ok(graph === source, 'the graph its copies share')
  assert.deepEqual(run, { placement: 1, placements: 5 })
})
