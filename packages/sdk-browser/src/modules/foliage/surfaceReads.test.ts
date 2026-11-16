// The read of a model's surface (`model.surface()`): a tile that names its surface with no address
// is refused by name and nothing is fetched for it; a read whose record's last placement is
// destroyed meanwhile stops — no tree more built — and rejects by name, holding nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Model } from '../../physics/tiles/engine.ts'
import { loadedModel, meshLinks } from '../../session/world/models/models.fixture.ts'
import { families } from '../../session/host/families.ts'
import { heldSurface, modelSurface } from './modelSurface.ts'
import { served } from './surface.fixture.ts'

test('a tile that names its surface with no address is refused by name, nothing fetched for it', async (t) => {
  const fetched = served(t, { surface: { sha256: 'b'.repeat(64), bytes: 88 } })
  const record = { base: 'https://models.test/odd/' }
  const rock = Object.assign(new Object3D(), { isLoadedModel: true as const, record }) as Model
  await assert.rejects(modelSurface(rock), { code: 'MODEL_SURFACE' })
  assert.deepEqual(fetched, ['physics.json'])
})

test('a read whose record’s last placement is destroyed stops, rejected by name, holding nothing', async (t) => {
  // Each tile's file comes a few turns after it is asked: the model is destroyed meanwhile.
  served(t, { delay: 5 })
  await families.modelSurface.load()
  const { loaded } = loadedModel(meshLinks(1))
  const reading = loaded.surface()
  await new Promise((done) => setTimeout(done, 1))
  loaded.destroy()
  await assert.rejects(reading, { code: 'MODEL_SURFACE' })
  assert.equal(heldSurface(loaded), undefined)
})
