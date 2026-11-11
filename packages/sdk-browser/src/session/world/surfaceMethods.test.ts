// A world's queries made at once of its models' surfaces (`world.raycastNow`, `world.overlapNow`):
// before the surfaces' family arrived — no surface read — they answer none and fetch nothing; once
// it has, they ask it of the models the scene holds now.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { families } from '../host/families.ts'
import { surfaceMethods } from './surfaceMethods.ts'
import type { LoadedModel } from './models/loadedModel.ts'

test('the queries fetch no code and answer none before a surface was read, then ask the family', async () => {
  let asked = 0
  const models = () => (asked++, new Set<LoadedModel>())
  const { raycastNow, overlapNow } = surfaceMethods(models)
  const box = { center: { x: 0, y: 0, z: 0 }, halfExtents: { x: 1, y: 1, z: 1 } }
  assert.equal(families.modelSurface.arrived, false)
  assert.equal(raycastNow(new Ray()), null)
  assert.equal(overlapNow(box), null)
  assert.deepEqual([families.modelSurface.arrived, asked], [false, 0], 'nothing fetched, none read')
  await families.modelSurface.load()
  assert.equal(raycastNow(new Ray()), null, 'no model holds a surface')
  assert.equal(overlapNow(box), null)
  assert.equal(asked, 2, 'the models the scene holds at each query')
})
