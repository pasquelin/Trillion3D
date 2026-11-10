import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from '../physics/ragdoll/ragdoll.fixture.ts'
import { ragdoll } from './ragdollFamily.ts'

test('ragdoll.check names every problem of an asset, its bones against the model given', async () => {
  const world = await ragdollWorld()
  const { model, asset } = world.place()
  assert.deepEqual(await ragdoll.check(asset, model), [])
  const parts = asset.parts.map((part, k) => (k === 1 ? { ...part, bone: 99, mass: 0 } : part))
  const named = async (of?: typeof model) =>
    (await ragdoll.check({ parts }, of)).map(({ part, field }) => `${part} ${field}`)
  assert.deepEqual(await named(model), ['1 bone', '1 mass'], 'a bone the skeleton lacks')
  assert.deepEqual(await named(), ['1 mass'], 'with no model, any rank from 0')
})
