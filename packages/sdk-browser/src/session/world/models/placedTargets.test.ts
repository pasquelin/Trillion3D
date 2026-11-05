import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { loadedModel } from './models.fixture.ts'
import { placeModel } from './loadedModel.ts'
import { placedTargets } from './placedTargets.ts'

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
