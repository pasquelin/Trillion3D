// A density volume a page places as a node (`object.densityVolume`): the volume of the session's store
// where the node stands, moved with it, gone with it; a scene that places none asks the engine nothing.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSceneDensityVolumeStore } from '../../../sdk-core/src/scene/densityVolume/store.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { object } from '../../../sdk-core/src/world/object/index.ts'
import type { PlacedObject } from '../../../sdk-core/src/world/object/placedObjects.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import type { WorldNotices } from '../diagnostic/world/worldNotices.ts'
import type { Engine } from '../session/engine/types.ts'
import { createExplorerPlacedObjectApi } from './placedObjectApi.ts'

/** A session's placed nodes over a store of density volumes, and the frames it asked. */
function session() {
  const store = createSceneDensityVolumeStore()
  const asked = { frames: 0 }
  const api = createExplorerPlacedObjectApi({
    check() {},
    engine: { refreshFogVolumes: () => void asked.frames++ } as unknown as Engine,
    context: { sceneDensityVolumes: store } as never,
  })
  const said: unknown[] = []
  const notices = { say: (_: string, message: string) => void said.push(message) }
  const sync = (nodes: readonly PlacedObject<object>[]) => {
    for (const node of nodes) node.updateMatrixWorld(true)
    api.syncPlacedObjects(new Set(nodes), notices as unknown as WorldNotices)
  }
  return { store, asked, said, sync }
}

/** A volume in a group, as a scene holds it. */
function placed() {
  const smoke = object.densityVolume({ source: 1, graph: material.graph('volume') })
  new Group().add(smoke)
  return smoke
}

test('a volume node is a volume of the session where it stands, moved with it and gone with it', () => {
  const { store, sync } = session()
  const smoke = placed()
  smoke.position.set(0, 2, -5)
  sync([smoke])
  const [volume] = store.values
  assert.equal(volume.source, 1)
  assert.equal(volume.graph, smoke.settings.graph)
  assert.deepEqual(volume.matrix.slice(12, 15), [0, 2, -5])
  smoke.position.x = 3
  sync([smoke])
  assert.equal(store.values[0].matrix[12], 3)
  assert.equal(store.count, 1)
  sync([])
  assert.equal(store.count, 0, 'removed from the scene: none left to draw')
})

test('a volume at rest, or none, asks no frame', () => {
  const { asked, sync } = session()
  sync([])
  assert.equal(asked.frames, 0)
  const smoke = placed()
  sync([smoke])
  const { frames } = asked
  sync([smoke])
  assert.equal(asked.frames, frames)
})

test('a volume that names its model reads that model, and what is no model is refused by name', () => {
  const { store, said, sync } = session()
  const smoke = placed()
  sync([smoke])
  assert.equal(store.values[0].cache, undefined, 'the first model that cites it, by default')
  const model = Object.assign(new Group(), { record: { base: 'https://cache.test/fire/' } })
  smoke.settings.model = model
  sync([smoke])
  assert.equal(store.values[0].cache, 'https://cache.test/fire/')
  smoke.settings.model = new Group()
  sync([smoke])
  assert.equal(store.count, 0)
  assert.deepEqual(said, ['The session did not take DensityVolume: model expects a loaded model'])
})
