// A light names its light function material by an id (`lightFunctionMaterial.ts`), and the ids are
// the page's: they hold no material alive — a closed world's, never disposed, is let go with the
// lights that wore it, and its id names none after.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../runtime/collect.fixture.ts'
import { material } from './index.ts'
import { lightFunctionIdOf, lightFunctionMaterialOf } from './lightFunctionMaterial.ts'

test('a light function material nothing holds is let go, its id naming none', async () => {
  const first = (() => {
    const made = material.lightFunction()
    const id = lightFunctionIdOf(made)
    assert.equal(lightFunctionMaterialOf(id), made, 'named by its id while held')
    return { id, made: new WeakRef(made) }
  })()
  assert.ok(await collectUntil(() => !first.made.deref()), 'its material let go')
  assert.equal(lightFunctionMaterialOf(first.id), undefined)
})
